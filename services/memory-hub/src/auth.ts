import { createHash, randomBytes, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";

export interface AuthOptions {
  /** Exact reverse-proxy socket addresses, never arbitrary forwarded addresses. */
  trustedProxyAddresses?: readonly string[];
  https?: { key: string | Buffer; cert: string | Buffer };
}
export class AuthError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
export const secretPattern = /^[A-Za-z0-9_-]{43}$/;
export const secretDigest = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");
export const newSecret = () => randomBytes(32).toString("base64url");

function normalizedAddress(address: string) {
  return address.startsWith("::ffff:") ? address.slice(7) : address;
}
function transportGuard(options: AuthOptions) {
  const addresses = options.trustedProxyAddresses ?? [];
  if (addresses.some((address) => !isIP(address)))
    throw new Error("Invalid trusted proxy address");
  const trusted = new Set(addresses.map(normalizedAddress));
  return (request: FastifyRequest) => {
    if ((request.raw.socket as { encrypted?: boolean }).encrypted === true)
      return;
    const address = normalizedAddress(request.raw.socket.remoteAddress ?? "");
    const forwarded = request.headers["x-forwarded-proto"];
    if (trusted.has(address) && forwarded === "https") return;
    throw new AuthError(403, "TLS required");
  };
}

/** Bounded in-process limiter for a single Hub. Forwarded client IPs are untrusted. */
function limiter(perAddress: number, total: number) {
  let resetAt = Date.now() + 60_000;
  let count = 0;
  const counts = new Map<string, number>();
  return (request: FastifyRequest) => {
    const now = Date.now();
    if (now >= resetAt) {
      counts.clear();
      count = 0;
      resetAt = now + 60_000;
    }
    const address = request.raw.socket.remoteAddress ?? "unknown";
    const seen = counts.get(address) ?? 0;
    if (count >= total || seen >= perAddress)
      throw new AuthError(429, "Rate limit exceeded");
    count++;
    counts.set(address, seen + 1);
  };
}

/** Stable PB-023 boundary: derive device identity here, never from a sync payload. */
export function createAuthenticator(pool: Pool, options: AuthOptions = {}) {
  const secure = transportGuard(options);
  const limit = limiter(120, 1000);
  return async (request: FastifyRequest): Promise<{ deviceId: string }> => {
    secure(request);
    limit(request);
    const authorization = request.headers.authorization;
    if (
      typeof authorization !== "string" ||
      !/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization)
    )
      throw new AuthError(401, "Invalid credentials");
    const { rows } = await pool.query<{ device_id: string }>(
      `SELECT d.device_id FROM hub.device_credentials c
       JOIN hub.devices d ON d.device_id = c.device_id
       WHERE c.token_digest = $1 AND d.revoked_at IS NULL AND c.expires_at > clock_timestamp()`,
      [secretDigest(authorization.slice(7))],
    );
    if (rows.length !== 1) throw new AuthError(401, "Invalid credentials");
    return { deviceId: rows[0]!.device_id };
  };
}

export async function redeemPairingCode(
  pool: Pool,
  code: string,
  displayName: string,
) {
  if (
    !secretPattern.test(code) ||
    !displayName.trim() ||
    displayName.length > 128 ||
    Array.from(displayName).some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    )
  )
    throw new AuthError(400, "Invalid request");
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    // The row lock and consumption are in the same transaction as device creation.
    const consumed = await client.query(
      `UPDATE hub.pairing_codes SET consumed_at = clock_timestamp()
       WHERE code_digest = $1 AND consumed_at IS NULL AND expires_at > clock_timestamp()
       RETURNING code_digest`,
      [secretDigest(code)],
    );
    if (consumed.rowCount !== 1)
      throw new AuthError(401, "Invalid pairing code");
    const deviceId = randomUUID();
    const token = newSecret();
    await client.query(
      "INSERT INTO hub.devices(device_id, display_name) VALUES ($1, $2)",
      [deviceId, displayName],
    );
    const credential = await client.query<{ expires_at: Date }>(
      "INSERT INTO hub.device_credentials(device_id, token_digest) VALUES ($1, $2) RETURNING expires_at",
      [deviceId, secretDigest(token)],
    );
    const tokenExpiresAt = credential.rows[0]!.expires_at.toISOString();
    await client.query("COMMIT");
    return { deviceId, token, tokenExpiresAt };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

export function registerAuthentication(
  app: FastifyInstance,
  pool: Pool,
  options: AuthOptions = {},
) {
  const secure = transportGuard(options);
  const limit = limiter(10, 100);
  const authenticate = createAuthenticator(pool, options);
  app.post<{ Body: { code: string; displayName: string } }>(
    "/v1/pair",
    {
      bodyLimit: 1024,
      onRequest: async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        secure(request);
        limit(request);
      },
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          required: ["code", "displayName"],
          properties: {
            code: { type: "string", pattern: "^[A-Za-z0-9_-]{43}$" },
            displayName: {
              type: "string",
              minLength: 1,
              maxLength: 128,
              pattern: "^[^\\u0000-\\u001f\\u007f]+$",
            },
          },
        },
      },
    },
    async (request, reply) => {
      if (!request.body.displayName.trim())
        throw new AuthError(400, "Invalid request");
      return reply
        .code(201)
        .send(
          await redeemPairingCode(
            pool,
            request.body.code,
            request.body.displayName,
          ),
        );
    },
  );
  app.get("/v1/device", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return authenticate(request);
  });
  return authenticate;
}
