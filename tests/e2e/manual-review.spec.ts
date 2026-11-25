import { panelButton, openWorkspace } from "../sidepanel-navigation";
import { test, expect, chromium } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Memory } from "@paperbridge/contracts";
const demoMemory: Memory = {
  schemaVersion: 1,
  id: "manual-review-fixture",
  revision: 1,
  markdown: "# Synthetic test",
  deleted: false,
  updatedAt: "2026-11-19T00:00:00Z",
  facts: (["school", "name"] as const).map((key) => ({
    id: `test-${key}`,
    key,
    value: key === "school" ? "Example University" : "Alex Example",
    subject: "example",
    confirmed: true,
    conflict: false,
    sensitive: false,
    context: "general",
    validUntil: "",
    source: {
      id: "synthetic-source",
      label: "Synthetic enrollment certificate",
      revision: 1,
      available: true,
    },
  })),
};

test("manual duplicate review requires confirmation, restores originals, and rejects stale inputs", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "pb-manual-review-"));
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
    const school = demoMemory.facts.find((f) => f.key === "school")!;
    const name = demoMemory.facts.find((f) => f.key === "name")!;
    const fixture = {
      ...demoMemory,
      facts: [
        school,
        { ...school, id: "duplicate-school" },
        { ...school, id: "different-purpose", context: "other application" },
        name,
        { ...name, id: "duplicate-name" },
      ],
    };
    await panel.evaluate(async (note) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("paperbridge");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("notes", "readwrite");
        tx.objectStore("notes").put(note);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, fixture);
    await panel.reload();
    await openWorkspace(panel, "Saved info");
    await panel.getByText("Manage saved info", { exact: true }).click();
    const review = panel.getByRole("region", { name: "Manual memory review" });
    await panelButton(panel, "Review exact duplicates").click();
    await review
      .getByRole("button", { name: "Scan for exact duplicates" })
      .click();
    await expect(review).toContainText("1 match to review.");
    await expect(review).toContainText("Synthetic enrollment certificate");
    await expect(
      review.getByRole("button", { name: "Apply selected cleanup" }),
    ).toBeDisabled();
    await review.getByRole("checkbox").check();
    await review
      .getByRole("button", { name: "Apply selected cleanup" })
      .click();
    await expect(review).toContainText("Duplicate entries removed");
    const readNote = () =>
      panel.evaluate(async (id) => {
        const db = await new Promise<IDBDatabase>((resolve) => {
          const open = indexedDB.open("paperbridge");
          open.onsuccess = () => resolve(open.result);
        });
        const note = await new Promise<{
          revision: number;
          facts: typeof fixture.facts;
        }>((resolve) => {
          const r = db.transaction("notes").objectStore("notes").get(id);
          r.onsuccess = () => resolve(r.result);
        });
        db.close();
        return note;
      }, fixture.id);
    expect((await readNote()).facts.map((f) => f.id)).toEqual([
      school.id,
      "different-purpose",
      name.id,
      "duplicate-name",
    ]);
    await review.getByRole("button", { name: "Undo last cleanup" }).click();
    await expect(review).toContainText("Cleanup undone");
    expect((await readNote()).facts).toEqual(fixture.facts);
    await review
      .getByRole("button", { name: "Scan for exact duplicates" })
      .click();
    await review.getByRole("checkbox").check();
    await panel.evaluate(async (id) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open("paperbridge");
        open.onsuccess = () => resolve(open.result);
      });
      await new Promise<void>((resolve) => {
        const tx = db.transaction("notes", "readwrite"),
          store = tx.objectStore("notes"),
          get = store.get(id);
        get.onsuccess = () => {
          const note = get.result;
          note.revision++;
          note.facts[0].value = "Later manual correction";
          store.put(note);
        };
        tx.oncomplete = () => resolve();
      });
      db.close();
    }, fixture.id);
    await review
      .getByRole("button", { name: "Apply selected cleanup" })
      .click();
    await expect(review).toContainText("no longer current");
    expect((await readNote()).facts[0].value).toBe("Later manual correction");
    expect((await readNote()).facts).toHaveLength(5);
    await panel.screenshot({ path: "tmp/manual-review.png", fullPage: true });
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
