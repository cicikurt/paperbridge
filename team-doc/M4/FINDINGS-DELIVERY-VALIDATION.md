# #78 / #81 delivery validation — 2026-11-19

Source commit: `fe8fcda63592e0a43c702009f4907c93ce7ddcce`; PR #82.

- Full unit run: 37 files / 537 tests passed. After the last additional limit regression, the complete affected session suite passed 12 tests. GitHub Web CI passed on the final source commit.
- Packaged Chromium browser suite: 22 passed, including date/source scan, hide/show, stale-input rejection, unchanged IndexedDB and no external requests.
- Typecheck, lint and module boundaries passed (139 modules / 316 dependencies).
- Rolldown retained evidence: 18 exact crates / 33 complete notice files verified; two verifier tests passed. Canvas follow-up retains 17 hash-pinned evidence files and bundles five applicable nested/component notices.
- Clean offline build used 491 cached dependencies, zero downloads. Independent offline package browser test passed (1 test).
- Original package and separately extracted ZIP each passed all 53 manifest file checks. No `.node`, `.dll`, `.exe`, `.so` or `.dylib` files shipped.
- Clean dependency inventory: 491 packages; 63 lack root license files, zero lack any collected evidence. Three review limitations remain: historical tr46 notice provenance and two incomplete native dependency reviews. Zero evidence gaps does not mean full license clearance.

ZIP: `tmp/releases/paperbridge-offline-fe8fcda.zip`

Size: 5,039,704 bytes. SHA256: `6c16dfd248383f77cb2437b52b62e5bc73ce72de8b3e34c47bfc030058915779`.

## Human acceptance (pending)

1. Extract the ZIP; in Chrome extensions enable Developer mode and load its `extension` folder.
2. In Memory, add two synthetic school/major facts with the same recorded source and an old explicit expiry date.
3. Open **Review dates and sources**, choose **Scan dates and sources**, then **Hide this finding** and **Show this finding**. Confirm the wording is understandable and facts remain unchanged.
4. Edit the source facts and rescan; confirm the old findings cannot still be used.

These steps are deferred to the user and do not block closing the independently automated scopes #78/#81. They do not substitute for true-model, Hub/device or overall release acceptance in parent issues.
