import { panelButton, openWorkspace } from "../sidepanel-navigation";
import { test, expect, chromium } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Memory } from "@paperbridge/contracts";

test("date/source findings are read-only, reversible display and stale-safe in the packaged extension", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "pb-findings-"));
  const extension = path.resolve("apps/extension/.output/chrome-mv3");
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    viewport: { width: 420, height: 900 },
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  try {
    const requests: string[] = [],
      errors: string[] = [];
    context.on("request", (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url());
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const panel = await context.newPage();
    panel.on("pageerror", (e) => errors.push(e.message));
    await panel.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
    await openWorkspace(panel, "Saved info");
    await panel.getByText("Manage saved info", { exact: true }).click();
    const note: Memory = {
      schemaVersion: 1,
      id: "date-source-fixture",
      revision: 1,
      markdown: "# Synthetic",
      deleted: false,
      updatedAt: "2026-11-19T00:00:00Z",
      facts: (["school", "major"] as const).map((key) => ({
        id: key,
        key,
        value: `Synthetic ${key}`,
        subject: "example",
        confirmed: true,
        conflict: false,
        sensitive: false,
        context: "same purpose",
        validUntil: "2020-01-01",
        source: {
          id: "same-source",
          revision: 1,
          label: "Synthetic expired certificate",
          available: true,
        },
      })),
    };
    await panel.evaluate(async (note) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open("paperbridge");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("notes", "readwrite");
        tx.objectStore("notes").put(note);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, note);
    await panel.reload();
    await openWorkspace(panel, "Saved info");
    await panel.getByText("Manage saved info", { exact: true }).click();
    const allData = () =>
      panel.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve) => {
          const r = indexedDB.open("paperbridge");
          r.onsuccess = () => resolve(r.result);
        });
        const entries = await Promise.all(
          [...db.objectStoreNames].map(
            (name) =>
              new Promise((resolve) => {
                const r = db.transaction(name).objectStore(name).getAll();
                r.onsuccess = () => resolve([name, r.result]);
              }),
          ),
        );
        db.close();
        return entries;
      });
    const before = await allData();
    const review = panel.getByRole("region", {
      name: "Date and source review",
    });
    await panelButton(panel, "Review dates and sources").click();
    await review
      .getByRole("button", { name: "Scan dates and sources" })
      .click();
    await expect(review).toContainText("3 findings.");
    await expect(
      review.getByRole("heading", { name: "Past recorded expiry date" }),
    ).toHaveCount(2);
    await expect(
      review.getByRole("heading", { name: "Shared source reference" }),
    ).toHaveCount(1);
    await review
      .getByRole("button", { name: "Hide this finding" })
      .first()
      .click();
    await expect(review).toContainText(
      "Finding hidden.",
    );
    expect(await allData()).toEqual(before);
    await review.getByRole("button", { name: "Show this finding" }).click();
    await expect(
      review.getByRole("button", { name: "Show this finding" }),
    ).toHaveCount(0);
    expect(await allData()).toEqual(before);
    await panel.screenshot({ path: "tmp/manual-findings.png", fullPage: true });
    // Simulate a concurrent writer without a UI refresh; the backend must still reject.
    await panel.evaluate(async (id) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const r = indexedDB.open("paperbridge");
        r.onsuccess = () => resolve(r.result);
      });
      await new Promise<void>((resolve) => {
        const tx = db.transaction("notes", "readwrite"),
          store = tx.objectStore("notes"),
          r = store.get(id);
        r.onsuccess = () => {
          const n = r.result;
          n.revision++;
          n.facts[0].value = "Concurrent user correction";
          store.put(n);
        };
        tx.oncomplete = () => resolve();
      });
      db.close();
    }, note.id);
    const edited = await allData();
    await review
      .getByRole("button", { name: "Hide this finding" })
      .first()
      .click();
    await expect(review).toContainText("no longer current");
    await expect(
      review.getByRole("heading", { name: "Past recorded expiry date" }),
    ).toHaveCount(0);
    expect(await allData()).toEqual(edited);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
