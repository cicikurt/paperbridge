import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { request } from "node:https";
import path from "node:path";
import { connect } from "node:tls";
import { URL } from "node:url";
import process from "node:process";
import { chromium, expect } from "@playwright/test";

const input = [];
for await (const chunk of process.stdin) input.push(chunk);
const fixture = JSON.parse(Buffer.concat(input).toString("utf8"));
const ca = await readFile(fixture.ca);
const port = Number(new URL(fixture.origin).port);
const leafPin = await new Promise((resolve, reject) => {
  const socket = connect(
    { host: "127.0.0.1", port, servername: "localhost", ca },
    () => {
      const spki = socket
        .getPeerX509Certificate()
        .publicKey.export({ format: "der", type: "spki" });
      socket.end();
      resolve(createHash("sha256").update(spki).digest("base64"));
    },
  );
  socket.once("error", reject);
});
const synthetic = JSON.parse(
  await readFile("packages/test-fixtures/sync.json", "utf8"),
).operation.memory;
const noteId = "pb026-browser-note";
const epoch = 2;
const notePath = `/v1/sync/note?vaultEpoch=${epoch}&noteId=${noteId}`;
const folder = await mkdtemp(path.join(fixture.work, "browser-"));

async function peer(url, operation) {
  return await new Promise((resolve, reject) => {
    const req = request(
      new URL(url, fixture.origin),
      {
        ca,
        method: operation ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${fixture.peer.token}`,
          ...(operation ? { "Content-Type": "application/json" } : {}),
        },
      },
      (res) => {
        const response = [];
        res.on("data", (part) => response.push(part));
        res.on("end", () => {
          try {
            assert.equal(res.statusCode, 200, `Peer ${url} failed`);
            resolve(JSON.parse(Buffer.concat(response).toString("utf8")));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(operation ? JSON.stringify(operation) : undefined);
  });
}

async function editFromPeer(baseRevision, value, deleted = false) {
  const facts = deleted ? [] : [{ ...synthetic.facts[0], value }];
  const markdown = deleted
    ? ""
    : "# Memory\n\n```json\n" + JSON.stringify(facts) + "\n```\n";
  return await peer("/v1/sync/push", {
    schemaVersion: 1,
    opId: randomUUID(),
    deviceId: fixture.peer.deviceId,
    vaultEpoch: epoch,
    noteId,
    baseRevision,
    memory: {
      ...synthetic,
      id: noteId,
      revision: baseRevision + 1,
      deleted,
      facts,
      markdown,
    },
  });
}

let context;
try {
  const extension = path.join(folder, "extension");
  const product = fixture.protectedStorage ? "chrome-mv3-pb042" : "chrome-mv3";
  await cp(`apps/extension/.output/${product}`, extension, { recursive: true });
  const manifestPath = path.join(extension, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(manifest.host_permissions, undefined);
  manifest.host_permissions = ["https://localhost/*"];
  await writeFile(manifestPath, JSON.stringify(manifest));
  context = await chromium.launchPersistentContext(
    path.join(folder, "profile"),
    {
      executablePath: fixture.executable,
      headless: true,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        `--ignore-certificate-errors-spki-list=${leafPin}`,
      ],
    },
  );
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const panel = await context.newPage();
  await panel.goto(new URL("/sidepanel.html", worker.url()).href);
  const button = (name) => panel.getByRole("button", { name, exact: true });
  if (fixture.protectedStorage) {
    const passphrase = `Synthetic acceptance ${randomUUID()}`;
    await panel.getByLabel("Passphrase", { exact: true }).fill(passphrase);
    await panel.getByLabel("Repeat passphrase", { exact: true }).fill(passphrase);
    await button("Set up protection").click();
    await button("I saved the code").click();
  }
  const settings = () => button("Settings").click();
  const memory = () => button("Memory").click();
  async function holdNextResponse(endpoint) {
    await worker.evaluate((selected) => {
      const normal = globalThis.fetch;
      let reached, release;
      const received = new Promise((resolve) => {
        reached = resolve;
      });
      const waiting = new Promise((resolve) => {
        release = resolve;
      });
      globalThis.pb026Response = { received, release };
      globalThis.fetch = async (input, init) => {
        const result = await normal(input, init);
        if (new URL(result.url).pathname !== selected) return result;
        globalThis.fetch = normal;
        const bytes = await result.arrayBuffer();
        reached(result.status);
        await waiting;
        return new globalThis.Response(bytes, {
          status: result.status,
          headers: result.headers,
        });
      };
    }, endpoint);
  }
  async function clearAndRelease(privateValue) {
    assert.equal(
      await worker.evaluate(() => globalThis.pb026Response.received),
      200,
    );
    await settings();
    await button("Clear all local memory").click();
    await expect(button("Enable Hub sync")).toBeVisible();
    await panel.evaluate(() => {
      globalThis.pb026Finished = new Promise((resolve) => {
        const finished = (event) => {
          if (
            event.channel !== "paperbridge-sync-update" ||
            event.memoryChanged
          )
            return;
          globalThis.chrome.runtime.onMessage.removeListener(finished);
          resolve();
        };
        globalThis.chrome.runtime.onMessage.addListener(finished);
      });
    });
    await worker.evaluate(() => {
      globalThis.pb026Response.release();
    });
    await panel.evaluate(() => globalThis.pb026Finished);
    await memory();
    await expect(panel.getByText(privateValue, { exact: true })).toHaveCount(0);
    await settings();
    await expect(
      panel.getByText("0 queued · 0 conflicts", { exact: true }),
    ).toBeVisible();
    await enable();
    await memory();
  }
  const consent = panel.getByLabel(/Download this Hub’s memory library/);
  async function enable() {
    await consent.check();
    await button("Enable Hub sync").click();
    await expect(button("Sync now")).toBeVisible();
  }
  async function articleWith(value) {
    const result = panel
      .locator("article")
      .filter({ has: panel.getByText(value, { exact: true }) });
    await expect(result).toHaveCount(1);
    return result;
  }
  async function review(container) {
    const details = container.locator("details").filter({
      has: panel.locator("summary", { hasText: "Sync needs review" }),
    });
    await expect(details).toHaveCount(1);
    const summary = details.locator("summary");
    if ((await details.getAttribute("open")) === null) await summary.click();
    await details
      .getByRole("button", { name: "Review current Hub version" })
      .click();
    await expect(
      details
        .getByRole("button", {
          name: /Adopt Hub version|Confirm restoration on Hub/i,
        })
        .first(),
    ).toBeVisible();
    return details;
  }
  async function conflict(current, localValue, remoteValue, deleted = false) {
    await settings();
    await button("Pause sync").click();
    await expect(button("Enable Hub sync")).toBeVisible();
    await memory();
    const article = await articleWith(current.memory.facts[0].value);
    const editor = article.getByLabel(`Edit ${current.memory.facts[0].key}`, {
      exact: true,
    });
    await editor.fill(localValue);
    await editor.press("Tab");
    await articleWith(localValue);
    await editFromPeer(current.memory.revision, remoteValue, deleted);
    await settings();
    await enable();
    await memory();
    return await review(await articleWith(localValue));
  }

  await editFromPeer(0, "PB026 peer v1");
  await settings();
  await panel.getByLabel("Hub HTTPS address").fill(fixture.origin);
  await panel.getByLabel("Device name").fill("PB026 isolated Chrome");
  await panel.getByLabel("One-time pairing code").fill(fixture.code);
  await button("Authorize host and pair").click();
  await expect(button("Enable Hub sync")).toBeVisible();
  await enable();
  await memory();
  await articleWith("PB026 peer v1");
  if (fixture.android) {
    await articleWith(fixture.protectedStorage ? "PB042 from protected Android" : "PB026 Android restored");
    await expect(panel.getByText("PB042 Android local only", { exact: true })).toHaveCount(0);
    process.stdout.write(
      "Chrome downloaded the Android-restored memory from the same HTTPS Hub\n",
    );
  }

  let details = await conflict(
    await peer(notePath),
    "PB026 local draft",
    "PB026 peer v2",
  );
  await editFromPeer(2, "PB026 peer v3");
  await details
    .getByRole("button", { name: "Adopt Hub version", exact: true })
    .click();
  await expect(details.getByText(/One version changed/)).toBeVisible();
  await details
    .getByRole("button", { name: "Review current Hub version" })
    .click();
  await expect(details.getByText(/Hub revision 3 ·/)).toBeVisible();
  await details
    .getByRole("button", { name: "Adopt Hub version", exact: true })
    .click();
  await articleWith("PB026 peer v3");
  assert.equal((await peer(notePath)).memory.revision, 3);

  details = await conflict(
    await peer(notePath),
    "PB026 publish local",
    "PB026 peer v4",
  );
  await details
    .getByRole("button", { name: "Publish local version shown above" })
    .click();
  await expect
    .poll(async () => (await peer(notePath)).memory.facts[0].value)
    .toBe("PB026 publish local");

  details = await conflict(
    await peer(notePath),
    "PB026 restore local",
    "",
    true,
  );
  await holdNextResponse("/v1/sync/restore");
  await details
    .getByRole("button", { name: "Confirm restoration on Hub" })
    .click();
  await clearAndRelease("PB026 restore local");
  await expect.poll(async () => (await peer(notePath)).memory.revision).toBe(7);
  assert.equal(
    (await peer(notePath)).memory.facts[0].value,
    "PB026 restore local",
  );
  await articleWith("PB026 restore local");
  details = await conflict(
    await peer(notePath),
    "PB026 merge local",
    "PB026 merge peer",
  );
  await details.getByLabel("Edit reviewed facts before sending").check();
  await details.getByLabel("Merged status").fill("PB026 reviewed merge");
  await details.getByRole("button", { name: "Publish reviewed merge" }).click();
  await expect
    .poll(async () => (await peer(notePath)).memory.facts[0].value)
    .toBe("PB026 reviewed merge");

  await settings();
  await button("Pause sync").click();
  await expect(button("Enable Hub sync")).toBeVisible();
  await memory();
  const localDelete = await articleWith("PB026 reviewed merge");
  await localDelete.getByRole("button", { name: "Forget this note" }).click();
  await expect(localDelete).toHaveCount(0);
  await editFromPeer(9, "PB026 peer while locally deleted");
  await settings();
  await enable();
  await memory();
  const orphanReview = panel.locator("details").filter({
    has: panel.locator("summary", { hasText: "Sync needs review" }),
  });
  await expect(orphanReview).toHaveCount(1);
  await orphanReview.locator("summary").click();
  await expect(
    orphanReview.getByText("PB026 peer while locally deleted", {
      exact: false,
    }),
  ).toHaveCount(0);
  await orphanReview
    .getByRole("button", { name: "Review current Hub version" })
    .click();
  await orphanReview
    .getByRole("button", { name: "Continue deletion on Hub" })
    .click();
  await expect
    .poll(async () => (await peer(notePath)).memory.deleted)
    .toBe(true);
  assert.deepEqual((await peer(notePath)).memory.facts, []);
  const cleanTombstone = panel.locator("details").filter({
    has: panel.locator("summary", { hasText: "Review deleted memory" }),
  });
  await cleanTombstone.locator("summary").click();
  await cleanTombstone
    .getByRole("button", { name: "Review current Hub version" })
    .click();
  await cleanTombstone.getByLabel("Replacement value").fill("PB026 re-entered");
  await cleanTombstone
    .getByRole("button", { name: "Confirm and restore new content on Hub" })
    .click();
  await expect
    .poll(async () => (await peer(notePath)).memory.facts[0]?.value)
    .toBe("PB026 re-entered");
  details = await conflict(
    await peer(notePath),
    "PB026 unsent after re-entry",
    "PB026 fresh Hub comparison",
  );
  await holdNextResponse("/v1/sync/note");
  await details
    .getByRole("button", { name: "Refresh comparison", exact: true })
    .click();
  await clearAndRelease("PB026 unsent after re-entry");
  await articleWith("PB026 fresh Hub comparison");
  process.stdout.write(
    "Production Chrome worker and HTTPS Hub: fresh comparison, stale confirmation, adopt, publish, merge, delete, restore\n",
  );
  process.stdout.write(
    "Chrome discarded real note and restore responses delivered after local clear\n",
  );

  await panel
    .getByLabel("Value", { exact: true })
    .fill("PB026 local-only note");
  await button("Confirm and remember").click();
  await articleWith("PB026 local-only note");

  const cleared = execFileSync(
    "docker",
    [
      ...fixture.compose,
      "clear-vault",
      "--expected-epoch",
      "2",
      "--confirm-clear-vault",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  assert.equal(JSON.parse(cleared).vaultEpoch, 3);
  await settings();
  await button("Sync now").click();
  await expect(
    button("Accept new generation and clear old copies"),
  ).toBeVisible();
  await panel
    .getByLabel("Confirm removal of the old synchronized copies")
    .check();
  await button("Accept new generation and clear old copies").click();
  await expect(button("Enable Hub sync")).toBeVisible();
  await memory();
  await expect(panel.getByText("00123", { exact: true })).toHaveCount(0);
  await articleWith("PB026 local-only note");
  process.stdout.write(
    "Production Chrome worker: real clear notification, explicit local cleanup, receive remains disabled\n",
  );
  if (fixture.protectedStorage && fixture.android) {
    await settings();
    await enable();
    await memory();
    const marker = "PB042 from protected Chrome";
    await panel.getByLabel("Value", { exact: true }).fill(marker);
    await button("Confirm and remember").click();
    const approved = await articleWith(marker);
    await approved.getByText("Review for Hub sync", { exact: true }).click();
    await approved.getByRole("button", { name: "Approve this memory for Hub sync" }).click();
    await expect.poll(async () => {
      const result = await peer("/v1/sync/pull?vaultEpoch=3&after=0&limit=50");
      return result.changes.flatMap((row) => row.memory.facts.map((fact) => fact.value));
    }).toEqual([marker]);
    process.stdout.write("Protected Chrome publishes only the explicitly approved new memory\n");
  }
} finally {
  await context?.close();
  assert.equal(
    path.dirname(await realpath(folder)),
    await realpath(fixture.work),
  );
  await rm(folder, { recursive: true, force: true });
}
