# Selected Rolldown 1.2.19 crate notices

This evidence covers **18 selected normal direct registry dependencies**, with **33 complete root license/notice files** (154,480 source-text bytes). It is an incremental supplement, **not complete native-binary license clearance**.

The pinned Rolldown commit is `b9c75ddc8bd50f2c1a4c7be0b548bdab5cba85ab`. Its `crates/rolldown/Cargo.toml` identifies these names under `[dependencies]`, rather than `[dev-dependencies]`. The exact versions and archive checksums come from the already retained `../rolldown-Cargo.lock.txt`. The new manifest copy and each original text file have hashes and URLs recorded in `evidence-index.json`.

`collect.py` downloads only these selected `.crate` archives from official `static.crates.io`, compares the **entire compressed archive SHA256** with Cargo.lock before reading any contents, and retains all top-level LICENSE/LICENCE/COPYING/NOTICE/COPYRIGHT files unchanged. It never installs, builds or executes crate code and never extracts archive paths to disk. Downloads, member counts, unpacked-size metadata and notice lengths are bounded; unsafe paths, nonregular notice entries and mismatched checksums fail. Dual-license alternatives are both preserved. Archive signature authenticity is not independently verified.

Re-fetch (network access, at most 18 archives of 5 MB each; observed total is much smaller):

```powershell
python vendor/license-supplements/native-audit/rolldown-crates/collect.py
```

Verify the retained evidence offline:

```powershell
python vendor/license-supplements/native-audit/rolldown-crates/verify.py
```

Remaining work includes the other direct crates, all transitive/build dependencies, nested third-party notices and source headers, platform/feature configuration, and correspondence to the shipped native binary. The locked graph includes more than this selected subset; no assumption is made that every lock entry is linked or that every selected optional dependency was enabled in the published binary. No runtime dependency versions were changed.

The flat `../../rolldown-1.2.19-DIRECT-CRATE-NOTICES.txt` is a collector-friendly aggregate of these complete texts with explicit package/version, archive checksum and member-path headings. Original text bytes remain separately available here. The aggregate does not replace or weaken the existing native review limitation.
