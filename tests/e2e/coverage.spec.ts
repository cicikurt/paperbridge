import { test, expect, chromium, type Page } from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

type OracleField = {
  id: string;
  label: string;
  valueProperty: "value" | "textContent";
  initialValue: string;
  expectedValue: string;
  supported: boolean;
  expectedOutcome: "fill" | "untouched";
};

async function taskCounts(panel: Page) {
  return panel.evaluate(async () => {
    const runtime = (
      globalThis as unknown as {
        chrome: {
          runtime: {
            sendMessage(message: unknown): Promise<{
              value: { task: { proposals: unknown[]; missing: string[] } };
            }>;
          };
        };
      }
    ).chrome.runtime;
    return (
      await runtime.sendMessage({ channel: "paperbridge-ui", action: "state" })
    ).value.task;
  });
}

test("independent form reports actual coverage, accuracy, cold/warm timing and conditional undo", async () => {
  const oracle = JSON.parse(
    await readFile("tests/fixtures/coverage-oracle.json", "utf8"),
  ) as {
    fixture: string;
    fields: OracleField[];
    measurement: {
      eligibleFillDenominator: number;
      expectedUntouchedDenominator: number;
      supportedControlDenominator: number;
    };
    conditionalUndo: { editFieldId: string; manualValue: string };
  };
  const targets = oracle.fields.filter(
    (field) => field.expectedOutcome === "fill",
  );
  const protectedFields = oracle.fields.filter(
    (field) => field.expectedOutcome === "untouched",
  );
  expect(targets.length).toBe(oracle.measurement.eligibleFillDenominator);
  expect(protectedFields.length).toBe(
    oracle.measurement.expectedUntouchedDenominator,
  );
  expect(oracle.fields.filter((field) => field.supported).length).toBe(
    oracle.measurement.supportedControlDenominator,
  );
  const folder = await mkdtemp(path.join(tmpdir(), "paperbridge-coverage-"));
  const extension = path.join(folder, "extension");
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  const manifest = JSON.parse(
    await readFile(path.join(extension, "manifest.json"), "utf8"),
  );
  expect(manifest.host_permissions).toBeUndefined();
  // Disposable test copy only. Actual toolbar activeTab consent remains a separate gate.
  manifest.host_permissions = ["http://127.0.0.1/*"];
  await writeFile(
    path.join(extension, "manifest.json"),
    JSON.stringify(manifest),
  );
  const context = await chromium.launchPersistentContext(
    path.join(folder, "profile"),
    {
      channel: "chromium",
      headless: true,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    },
  );
  try {
    const errors: string[] = [];
    const external: string[] = [];
    context.on("request", (request) => {
      if (
        /^https?:/.test(request.url()) &&
        !request.url().startsWith("http://127.0.0.1:5173/")
      )
        external.push(new URL(request.url()).origin);
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const form = await context.newPage();
    const panel = await context.newPage();
    panel.on("pageerror", (error) => errors.push(error.message));
    form.on("pageerror", (error) => errors.push(error.message));
    await panel.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
    await panel.getByRole("button", { name: "Memory", exact: true }).click();
    await panel
      .getByText("Synthetic demonstration data", { exact: true })
      .click();
    await panel
      .getByRole("button", { name: "Load synthetic demo facts" })
      .click();
    await expect(panel.getByRole("status")).toContainText(
      "Synthetic demo facts saved",
    );
    await panel.getByRole("button", { name: "Task", exact: true }).click();
    const runs: unknown[] = [];
    for (const phase of [
      "cold-profile-first-task",
      "warm-same-profile-repeat",
    ] as const) {
      await form.goto(`http://127.0.0.1:5173${oracle.fixture}`);
      for (const field of oracle.fields) {
        const actual =
          field.valueProperty === "value"
            ? await form.locator(`#${field.id}`).inputValue()
            : (await form.locator(`#${field.id}`).textContent())?.trim();
        expect(actual, `${field.id}: baseline`).toBe(field.initialValue);
      }
      await form.bringToFront();
      const scanStart = performance.now();
      await panel
        .getByRole("button", { name: "Scan current page", exact: true })
        .click();
      await expect(panel.getByRole("status")).toContainText(
        "Inspected 8 fields",
      );
      const scanMs = performance.now() - scanStart;
      const state = await taskCounts(panel);
      const attempted = state.proposals.length;
      expect(attempted).toBeGreaterThan(0);
      await expect(
        panel.getByText("Custom controls are not supported."),
      ).toBeVisible();
      await panel.getByRole("checkbox", { name: /I authorize these values/ }).check();
      const fillStart = performance.now();
      await panel
        .getByRole("button", { name: "Fill approved fields", exact: true })
        .click();
      await expect(panel.getByRole("status")).toContainText(
        `${attempted} fields filled and read back`,
      );
      const fillMs = performance.now() - fillStart;
      const outcomes = [];
      for (const field of oracle.fields) {
        const actual =
          field.valueProperty === "value"
            ? await form.locator(`#${field.id}`).inputValue()
            : (await form.locator(`#${field.id}`).textContent())?.trim();
        const changed = actual !== field.initialValue;
        const correct =
          field.expectedOutcome === "fill" && actual === field.expectedValue;
        if (field.expectedOutcome === "untouched")
          expect(actual, `${field.id}: protected`).toBe(field.initialValue);
        else if (changed)
          expect(actual, `${field.id}: changed to a wrong value`).toBe(
            field.expectedValue,
          );
        outcomes.push({
          id: field.id,
          label: field.label,
          changed,
          correct,
          actual,
        });
      }
      const correctlyFilled = outcomes.filter((field) => field.correct).length;
      expect(outcomes.filter((field) => field.changed).length).toBe(attempted);
      expect(correctlyFilled).toBe(attempted);
      // This former holdout is now regression data (#42); retain all misses in the denominator.
      const missed = targets
        .filter(
          (target) =>
            !outcomes.find((field) => field.id === target.id)?.correct,
        )
        .map((field) => field.label);
      await form
        .locator(`#${oracle.conditionalUndo.editFieldId}`)
        .fill(oracle.conditionalUndo.manualValue);
      const undoStart = performance.now();
      await panel
        .getByRole("button", { name: "Undo last fill", exact: true })
        .click();
      await expect(panel.getByRole("status")).toContainText(
        `Restored ${attempted - 1}; skipped 1`,
      );
      const undoMs = performance.now() - undoStart;
      await expect(
        form.locator(`#${oracle.conditionalUndo.editFieldId}`),
      ).toHaveValue(oracle.conditionalUndo.manualValue);
      for (const target of targets.filter(
        (field) => field.id !== oracle.conditionalUndo.editFieldId,
      )) {
        await expect(form.locator(`#${target.id}`)).toHaveValue(
          target.initialValue,
        );
      }
      runs.push({
        phase,
        scanMs: Math.round(scanMs),
        approvedFillReadbackMs: Math.round(fillMs),
        undoMs: Math.round(undoMs),
        correctlyFilled,
        attempted,
        eligibleWithFacts: targets.length,
        supportedNativeControls: oracle.measurement.supportedControlDenominator,
        writableBlankNativeControls: oracle.fields.filter(
          (field) => field.supported && !field.initialValue,
        ).length,
        precision: `${correctlyFilled}/${attempted}`,
        coverageWithAvailableFacts: `${correctlyFilled}/${targets.length}`,
        protectedUnchanged: `${protectedFields.length}/${protectedFields.length}`,
        missedLabels: missed,
        deliberateManualEdits: 1,
        undoRestored: attempted - 1,
        undoSkippedToPreserveUser: 1,
        outcomes,
      });
    }
    await mkdir("tmp", { recursive: true });
    await writeFile(
      "tmp/coverage-report.json",
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          browser: context.browser()?.version(),
          mode: "deterministic-only; no model download or inference",
          fixture: oracle.fixture,
          timingScope:
            "Automated UI scan-to-preview and approval-to-readback; excludes onboarding, human review time and model cold start. Cold means first task in a fresh profile after fixture seeding; warm repeats in the same profile.",
          samples: 1,
          runs,
        },
        null,
        2,
      ),
    );
    await panel.setViewportSize({ width: 390, height: 844 });
    await panel.screenshot({ path: "tmp/coverage-panel.png", fullPage: true });
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
