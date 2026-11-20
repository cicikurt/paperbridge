# Policy regression evidence

The 2026-11-20 [Chrome acceptance record](../PB-031/VALIDATION.md#pb-005pb-012pb-030-的-chrome-端侧实测) covers real Firebase on-device matching and cancellation during generation. It records the consent state, the page values and the observation window after stopping.

These tests exercise policy boundaries; they do not demonstrate successful Firebase on-device model inference. Model availability, SDK response, browser API and DOM unit mocks are explicitly different from the packaged Chromium runs.

## Added adversarial coverage

| Boundary            | Executable evidence                 | What it proves                                                                                                                                                                                                                                                                         |
| ------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime sender      | `tests/runtime-adversarial.test.ts` | Actual background listener rejects other extensions, website URLs, the public lookup page, query-modified panel URLs, missing identity and wrong channels before invoking the mocked controller.                                                                                       |
| Concurrent requests | Same unit file                      | A pending handler blocks the next operation; rejection permits the queue to continue and returns only a fixed error, not private exception contents. This does not promise interruption of an already-running operation.                                                               |
| Stale DOM grants    | `tests/dom-adversarial.test.ts`     | Identical-looking replacement nodes cannot reuse preview IDs. Hiding a parent after preview prevents a value event. Replacement during readback is not reported as success.                                                                                                            |
| Conditional undo    | Same unit file                      | Changing field meaning without firing input events prevents undo from overwriting the current value. Existing `tests/dom.test.ts` also covers later user edits, even when the value returns to the assistant-written value.                                                            |
| PDF instructions    | `tests/pdf-adversarial.test.ts`     | Real generated PDF bytes containing instructions, prototype names and HTML produce only explicitly labeled candidates. Text remains inert and parsing makes no fetch. A malicious value is not a trustworthy fact: confirmation and subject/source policy remain required.             |
| Packaged browser    | `tests/e2e/adversarial.spec.ts`     | Production extension copy with a disposable localhost grant: public-page forged erase is rejected; webpage postMessage cannot authorize; hidden fields remain empty; replaced grants fail; new consent permits fill; changed field meaning prevents undo; no submit or remote request. |

## Existing complementary regressions

`tests/controller-adversarial.test.ts` additionally captures a model input snapshot, then cancels, pauses, updates a source or replaces a field before submitting the old mappings. All four cases reject the late plan without changing the current task or applying a value. Browser transport is mocked; the controller and memory store are real.

- `tests/core.test.ts`: source availability, conflict/invented mappings, source/note revision, page identity, expected value and authorization epochs.
- `tests/task-continuation.test.ts` and `tests/task-continuation-policy.test.ts`: source changes, same-origin/tab continuation, grant invalidation, temporary data lifecycle and history redaction.
- `tests/local-ai.test.ts`: availability and generation deadlines, ignored late results, incorrect inference source and unknown mapped IDs. SDK/model responses in these tests are mocked.
- `tests/e2e/extension.spec.ts`: independent native and React forms, user edits, source editing invalidates plans, task-only storage and controlled input rejection.
- `tests/grounding-security.test.ts`, `tests/public-query.test.ts` and public dependency tests: public-result rendering, strict reviewed query catalog and public/private import separation.

## Execution record and limits

The four new adversarial unit files passed all 22 cases on 2026-11-17. The new packaged-browser scenario also passed in actual isolated Chromium. Late model outputs in controller tests and SDK unit responses remain mocked, not actual inference. Full-suite results are recorded after integration.

The browser fixture grants only localhost access in a disposable extension copy, not in the production manifest. Webpage adversarial text is tested as inert input through the deterministic path, not as a successful attack-resistance evaluation of a real language model. A website can observe an explicitly approved value once it is filled; later readback failure or undo cannot retract that disclosure.
