import { test } from "node:test";
import assert from "node:assert/strict";
import { newOnboardingLibrary, needsOnboarding, finishOnboarding } from "./onboarding.ts";
import { emptyLibrary } from "./library-domain.ts";

test("fresh library offers optional onboarding; old unmarked library does not", () => {
  assert.equal(needsOnboarding(newOnboardingLibrary()), true);
  assert.equal(needsOnboarding(emptyLibrary()), false);
});
test("skip persists across serialized reload without people, facts or permissions", () => {
  const state = finishOnboarding(newOnboardingLibrary(), { kind: "skip" });
  assert.equal(needsOnboarding(JSON.parse(JSON.stringify(state))), false);
  assert.deepEqual(state.people, []); assert.deepEqual(state.entries, []);
  assert.deepEqual(state.sync, { onboarding: { version: 1, status: "skipped" } });
});
test("optional blank name and explicit ownership create only a local person", () => {
  for (const relation of ["self", "other", "unknown"] as const) {
    const state = finishOnboarding(newOnboardingLibrary(), { kind: "person", name: "  ", relation }, "person-fixture");
    assert.equal(state.people[0].relation, relation);
    assert.ok(state.people[0].name.length > 0);
    assert.deepEqual(state.entries, []);
    assert.equal(needsOnboarding(state), false);
    assert.equal("librarySync" in state.sync, false);
  }
});
test("invalid/default ownership fails without changing input", () => {
  const state = newOnboardingLibrary(), before = JSON.stringify(state);
  assert.throws(() => finishOnboarding(state, { kind: "person", name: "Example", relation: "" as "self" }));
  assert.equal(JSON.stringify(state), before);
});
test("completed or old onboarding is not repeated or silently rewritten", () => {
  const completed = finishOnboarding(newOnboardingLibrary(), { kind: "person", name: "Example", relation: "unknown" });
  assert.throws(() => finishOnboarding(completed, { kind: "skip" }));
  assert.throws(() => finishOnboarding(emptyLibrary(), { kind: "skip" }));
});
test("other encrypted sync fields survive completion", () => {
  const state = newOnboardingLibrary(); state.sync.fixture = { keep: true };
  assert.deepEqual(finishOnboarding(state, { kind: "skip" }).sync.fixture, { keep: true });
});
