import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import https from "node:https";
import http from "node:http";
import test from "node:test";
import { createHub } from "../dist/app.js";
import { newSecret, secretDigest } from "../dist/auth.js";

function get(port, options = {}, transport = https) {
  return new Promise((resolve, reject) => {
    const request = transport.get(
      {
        hostname: "127.0.0.1",
        port,
        path: "/v1/device",
        agent: false,
        ...(transport === https
          ? { servername: "localhost", rejectUnauthorized: true }
          : {}),
        ...options,
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (data) => {
          body += data;
        });
        response.on("end", () =>
          resolve({ status: response.statusCode, body }),
        );
      },
    );
    request.setTimeout(3000, () =>
      request.destroy(new Error("request timeout")),
    );
    request.on("error", reject);
  });
}

test("actual TLS rejects unknown CA, wrong identity and expired certificate; auth still rejects bad/revoked tokens", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "paperbridge-tls-"));
  const openssl =
    process.env.OPENSSL ??
    (process.platform === "win32" &&
    existsSync("C:/Program Files/Git/usr/bin/openssl.exe")
      ? "C:/Program Files/Git/usr/bin/openssl.exe"
      : "openssl");
  const keyPath = path.join(folder, "key.pem");
  const certPath = path.join(folder, "cert.pem");
  const expiredPath = path.join(folder, "expired.pem");
  const csrPath = path.join(folder, "request.csr");
  const apps = [];
  try {
    execFileSync(
      openssl,
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=DNS:localhost",
      ],
      { stdio: "ignore" },
    );
    execFileSync(
      openssl,
      [
        "req",
        "-new",
        "-key",
        keyPath,
        "-out",
        csrPath,
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=DNS:localhost",
      ],
      { stdio: "ignore" },
    );
    await Promise.all([
      writeFile(path.join(folder, "index.txt"), ""),
      writeFile(path.join(folder, "serial"), "01\n"),
      writeFile(
        path.join(folder, "ca.cnf"),
        "[ca]\ndefault_ca=local\n[local]\ndatabase=index.txt\nnew_certs_dir=.\nserial=serial\nprivate_key=key.pem\ncertificate=cert.pem\ndefault_md=sha256\npolicy=policy\ncopy_extensions=copy\n[policy]\ncommonName=supplied\n",
      ),
    ]);
    execFileSync(
      openssl,
      [
        "ca",
        "-batch",
        "-selfsign",
        "-notext",
        "-config",
        "ca.cnf",
        "-in",
        csrPath,
        "-out",
        expiredPath,
        "-startdate",
        "20000101000000Z",
        "-enddate",
        "20000102000000Z",
      ],
      { cwd: folder, stdio: "ignore" },
    );
    const [key, cert, expired] = await Promise.all([
      readFile(keyPath),
      readFile(certPath),
      readFile(expiredPath),
    ]);
    const token = newSecret();
    let revoked = false;
    let authenticatedQueries = 0;
    // DB is deliberately mocked: this test proves real TLS/HTTP and middleware, not PostgreSQL durability.
    function pool() {
      const result = new EventEmitter();
      result.query = async (_sql, values) => {
        authenticatedQueries++;
        return {
          rows:
            !revoked && values[0] === secretDigest(token)
              ? [{ device_id: "synthetic-device" }]
              : [],
        };
      };
      result.end = async () => {};
      return result;
    }
    const app = createHub(pool(), [], { https: { key, cert } });
    apps.push(app);
    let reachedHttp = 0;
    app.addHook("onRequest", async () => {
      reachedHttp++;
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const port = app.server.address().port;
    await assert.rejects(get(port), (error) =>
      ["DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN"].includes(
        error.code,
      ),
    );
    await assert.rejects(
      get(port, { ca: cert, servername: "wrong.example.invalid" }),
      { code: "ERR_TLS_CERT_ALTNAME_INVALID" },
    );
    assert.equal(reachedHttp, 0);
    assert.equal(authenticatedQueries, 0);
    assert.equal((await get(port, { ca: cert })).status, 401);
    assert.equal(
      (
        await get(port, {
          ca: cert,
          headers: { authorization: `Bearer ${newSecret()}` },
        })
      ).status,
      401,
    );
    const valid = await get(port, {
      ca: cert,
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(valid.status, 200);
    assert.deepEqual(JSON.parse(valid.body), { deviceId: "synthetic-device" });
    assert.ok(!valid.body.includes(token));
    revoked = true;
    assert.equal(
      (
        await get(port, {
          ca: cert,
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
      401,
    );
    const expiredApp = createHub(pool(), [], { https: { key, cert: expired } });
    apps.push(expiredApp);
    await expiredApp.listen({ host: "127.0.0.1", port: 0 });
    await assert.rejects(
      get(expiredApp.server.address().port, { ca: expired }),
      { code: "CERT_HAS_EXPIRED" },
    );
    const plain = createHub(pool(), []);
    apps.push(plain);
    await plain.listen({ host: "127.0.0.1", port: 0 });
    const untrusted = await get(
      plain.server.address().port,
      {
        headers: {
          "x-forwarded-proto": "https",
          authorization: `Bearer ${token}`,
        },
      },
      http,
    );
    assert.equal(untrusted.status, 403);
  } finally {
    for (const app of apps) await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});
