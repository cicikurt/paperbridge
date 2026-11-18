# PaperBridge 任务认领表

> 此文件保留最初 PB 草案。当前认领、真实 Issue 编号和状态以 [GitHub 总览 #1](https://github.com/cicikurt/paperbridge/issues/1) 为准。2026-11-16 的 M1 实现及验收状态见 [执行记录](team-doc/M1/STATUS.md)。下方“未创建/未分配”是历史初始状态。

全部未分配、未实现；PB 编号是文档编号，尚未创建 GitHub Issues。每张卡片有交付物和验收条件。

先按 [开发计划](PLAN.md) 选择模块，再认领具体任务。C 为 Chrome 主线，D 为 Android/Hub 增量，X 为后续。沿用附件的 P0/P1/P2 便于追踪；P0 仅表示该路线内的重要任务，不代表比赛首版必须完成全部 36 项。

开始顺序：PB-001、003、005、006、007；PB-002 依赖 001，PB-004 随骨架接入。Hub 路线同时验证 PB-008。实现可对 mock 并行，合入验收仍需满足卡片依赖。

状态：Proposed → Ready → In Progress → Review → Done；受阻记录 Blocked 和具体原因。认领时填 Owner 与另一位 Reviewer，不按成员姓名预分配。

| 编号 | 任务 | 优先级 / 路线 | 依赖 | Owner |
|---|---|---|---|---|
| [PB-001](issues/PB-001.md) | Initialize monorepo and developer setup | P0 / C | 无；可开始 | 待认领 |
| [PB-002](issues/PB-002.md) | Define shared contracts and policy vocabulary | P0 / C | PB-001 | 待认领 |
| [PB-003](issues/PB-003.md) | Build synthetic fixtures and demo forms | P0 / C | PB-001 | 待认领 |
| [PB-004](issues/PB-004.md) | Add CI, issue templates and dependency checks | P0 / C | PB-001, PB-002, PB-003 | 待认领 |
| [PB-005](issues/PB-005.md) | Spike Firebase on-device inference in extension | P0 / C | PB-001 | 待认领 |
| [PB-006](issues/PB-006.md) | Spike Firebase on-device inference on Android | P0 / D | PB-001 | 待认领 |
| [PB-007](issues/PB-007.md) | Spike public cloud lookup and App Check | P0 / C | PB-001 | 免费档已验收，Grounding 待验证 |
| [PB-008](issues/PB-008.md) | Spike secure LAN transport and device trust | P0 / D | PB-001 | 已验收 |
| [PB-009](issues/PB-009.md) | Build extension shell and task-first onboarding | P0 / C | PB-001, PB-002, PB-005 | 待认领 |
| [PB-010](issues/PB-010.md) | Implement transactional Chrome memory store | P0 / C | PB-002 | 待认领 |
| [PB-011](issues/PB-011.md) | Extract normalized form fields | P0 / C | PB-002, PB-003, PB-009 | 待认领 |
| [PB-012](issues/PB-012.md) | Plan field mappings with bounded local inference | P0 / C | PB-002, PB-005, PB-010, PB-011 | 待认领 |
| [PB-013](issues/PB-013.md) | Implement task state machine and execution gate | P0 / C | PB-002, PB-012 | 待认领 |
| [PB-014](issues/PB-014.md) | Apply, verify and undo field edits safely | P0 / C | PB-011, PB-013 | 待认领 |
| [PB-015](issues/PB-015.md) | Import local documents into sourced memory | P0 / C | PB-005, PB-010, PB-016 | 待认领 |
| [PB-016](issues/PB-016.md) | Add memory review, retrieval and lifecycle controls | P0 / C | PB-002, PB-010 | 待认领 |
| [PB-017](issues/PB-017.md) | Continue multi-step tasks and report honest readiness | P0 / C | PB-013, PB-014, PB-016 | 待认领 |
| [PB-018](issues/PB-018.md) | Build native Android task shell and local adapter | P0 / D | PB-002, PB-006 | 已完成（模拟器验收） |
| [PB-019](issues/PB-019.md) | Import Android image and extract sourced facts | P0 / D | PB-018, PB-020 | 待认领 |
| [PB-020](issues/PB-020.md) | Implement Android memory repository and controls | P0 / D | PB-002, PB-018 | 待认领 |
| [PB-021](issues/PB-021.md) | Create Hub schema, migrations and local runtime | P0 / D | PB-001, PB-002, PB-008 | 本机验收完成，待复核 |
| [PB-022](issues/PB-022.md) | Add device pairing, authentication and TLS | P0 / D | PB-008, PB-021 | 待认领 |
| [PB-023](issues/PB-023.md) | Implement revisioned idempotent sync API | P0 / D | PB-002, PB-021, PB-022 | 待认领 |
| [PB-024](issues/PB-024.md) | Connect Chrome outbox to Memory Hub | P0 / D | PB-010, PB-016, PB-023 | 待认领 |
| [PB-025](issues/PB-025.md) | Connect Android sync and exclude private backups | P0 / D | PB-020, PB-022, PB-023 | 待认领 |
| [PB-026](issues/PB-026.md) | Resolve conflicts and propagate deletion across devices | P0 / D | PB-023, PB-024, PB-025 | 待认领 |
| [PB-027](issues/PB-027.md) | Implement restricted public-query broker | P0 / C | PB-002, PB-007, PB-013 | 待认领 |
| [PB-028](issues/PB-028.md) | Render compliant grounded results and cloud failures | P0 / C | PB-007, PB-027 | 待认领 |
| [PB-029](issues/PB-029.md) | Separate reusable form rules from search display | P0 / C | PB-002, PB-016, PB-027 | 待认领 |
| [PB-030](issues/PB-030.md) | Run policy, concurrency and adversarial regressions | P0 / C | PB-012, PB-013, PB-014, PB-015, PB-027, PB-028 | 待认领 |
| [PB-031](issues/PB-031.md) | Test task usability and accessibility | P0 / C | PB-009, PB-014, PB-016, PB-017, PB-028 | 待认领 |
| [PB-032](issues/PB-032.md) | Verify the Android-to-Chrome end-to-end journey | P0 / D | PB-017, PB-019, PB-026, PB-028, PB-029 | 待认领 |
| [PB-033](issues/PB-033.md) | Package reproducible builds and judge setup | P0 / C | PB-004, PB-017, PB-028, PB-030, PB-031, PB-035, PB-036 | rhit-huangw5：离线包已测，完整验收待补 |
| [PB-034](issues/PB-034.md) | Prepare demo video and competition submission | P0 / C | PB-033 | 待认领 |
| [PB-035](issues/PB-035.md) | Audit privacy exits and release configuration | P0 / C | PB-007, PB-010, PB-015, PB-016, PB-028 | 待认领 |
| [PB-036](issues/PB-036.md) | Measure coverage and validate independent forms | P0 / C | PB-003, PB-012, PB-014, PB-015, PB-017 | 待认领 |
| [PB-037](issues/PB-037.md) | Support standard fillable PDFs on Chrome | P1 / X | PB-015, PB-016, PB-030 | 已完成（受支持 AcroForm 范围，见卡片） |
| [PB-038](issues/PB-038.md) | Validate native PDF support on Android | P1 / X | PB-019, PB-020, PB-032 | 待认领 |
| [PB-039](issues/PB-039.md) | Add manual Dreaming with reversible proposals | P1 / X | PB-016, PB-026, PB-030 | 待认领 |
| [PB-040](issues/PB-040.md) | Expand tested sites, languages and background jobs | P2 / X | PB-030, PB-031, PB-036, PB-039 | rhit-huangw5：有限标签适配，后台待后续 |
| [PB-041](issues/PB-041.md) | Improve pairing and evaluate authorized remote sync | P2 / X | PB-022, PB-026, PB-031, PB-042 | 待认领 |
| [PB-042](issues/PB-042.md) | Gate real-data beta with encryption and recovery | P2 / X | PB-016, PB-030, PB-035 | 待认领 |
