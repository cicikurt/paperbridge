# PB-026 调查依据

调查日期：2026-11-19。源码基线 `0c7ae4ad1518d54d6b16e3920ce33934f1136a82`。网络资料只用于确认底层事务与删除行为；PB-026 的产品流程与接口是本项目的设计选择。

## 1. GitHub 与前提实测

| 来源 | 本轮核对结果 |
| --- | --- |
| [PB-026 Issue #26](https://github.com/cicikurt/paperbridge/issues/26) | OPEN，无评论；依赖 #21／#23／#24。交付包含带版本冲突决定、单项删除、显式恢复和跨设备清空规则。要求不保留无法删除的私人值审计，不能保证擦除离线副本。 |
| [Hub PR #69](https://github.com/cicikurt/paperbridge/pull/69) | 已合并。实际 sync.ts 复用了状态行锁、原子回执和快照 pull，墓碑上普通写入被拒绝。 |
| [Chrome PR #72](https://github.com/cicikurt/paperbridge/pull/72) | 已合并。实际有版本映射／冻结队列／候选隔离／fencing，UI 只有展示，没有解决动作。 |
| [Android PR #74](https://github.com/cicikurt/paperbridge/pull/74) | 2026-11-19 已合并。实际 Room v2 与前台手动同步可作为本期起点，不能再以 PB-025 未实施为前提。 |
| [PB-023 正式验收](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/team-doc/PB-023/VALIDATION-2026-11-18.md) | 记录真实 PostgreSQL／HTTPS 的同步与代际拒绝；清库是测试中受控操作，管理产品入口仍留给 PB-026。 |
| [PB-024 验收](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/team-doc/PB-024/VALIDATION-2026-11-18.md) | 记录实际 Chrome 原生侧栏、主机权限、TLS、撤权、Win10 LAN 和本机删除保护。 |
| [PB-025 首轮验收](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/team-doc/PB-025/VALIDATION-2026-11-18.md)、[补充验收](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/team-doc/PB-025/VALIDATION-2026-11-19.md) | 记录 API 35 Room、真实 Chrome＋Hub、双向删除、旧版本拒绝、冲突保留、丢回执、代际阻断和清库晚到响应。另有 OnePlus LAN 与备份拒绝证据；这些不代表本期解决／恢复／管理清库已验收。 |

本轮先用 GitHub 连接器读取仓库，返回 404；随后以本机已有 Git 凭证只读获取 Issue／PR。认证内容没有进入文档或测试资料。远程默认分支确认为 main，fetch 后核对三个合并提交均在当前 HEAD 中。

## 2. 官方资料与本项目推论

### PostgreSQL 17：行锁与事务快照

来源：[Explicit Locking](https://www.postgresql.org/docs/17/explicit-locking.html)、[Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html)。

官方资料说明，冲突行锁通常持续到事务结束；READ COMMITTED 的锁定查询会等待正在修改该行的事务。事务快照和锁的取得顺序影响可见状态；保持一致锁顺序可减少死锁。

本项目据此继续让所有 push、restore 和管理清库先锁 singleton hub_state，取得锁后比较代际与版本。写事务沿用 READ COMMITTED，不在已有快照之外臆造最新状态；pull／单条镜像读取使用短只读一致快照。读事务不跨越用户确认等待，网络请求也不包进本机数据库事务。

### Room：取消必须使本机事务回滚

来源：[RoomDatabaseKt.withTransaction](https://developer.android.com/reference/androidx/room/RoomDatabaseKt)。

官方说明，事务块抛出异常或协程被取消时不会标记成功。本项目应让镜像、投影、版本映射、解决状态与队列确认一起提交，保留取消语义。网络／Keystore 操作放在数据库事务之外；进程退出或取消不意味着服务端尚未提交，因此仍需冻结幂等重试。

核对代码使用 Room 2.8.5；本期没有升级依赖的需求。

### Dexie：事务内不能等待网络

来源：[Dexie.transaction](https://dexie.org/docs/Dexie/Dexie.transaction())。

官方说明 IndexedDB 在事务空闲时可能自动提交，等待不相关的异步操作会使事务失效。确认顺序应为「短事务保存决定→网络→短事务 CAS 落盘」。不能把 fetch 放进 syncTransaction 等待 Hub 返回，也不以延长事务来实现跨设备锁。

核对根依赖 Dexie 4.4.7；本期复用现有 syncTransaction 和 lease，不引入新的客户端数据库。

### PostgreSQL 与 SQLite：逻辑删除的边界

来源：[PostgreSQL Routine Vacuuming](https://www.postgresql.org/docs/17/routine-vacuuming.html)、[SQLite secure_delete](https://www.sqlite.org/pragma.html#pragma_secure_delete)。

PostgreSQL 的 UPDATE／DELETE 会产生待回收旧行版本，VACUUM 的空间回收并不等于所有副本的安全擦除。SQLite 的 secure_delete 也有模式和虚表影子表等限制。因此本期承诺的是活动数据表、同步接口和客户端使用路径不再保留／复活私人值，不宣称磁盘、WAL、备份、导出或离线设备均被远程抹除。

## 3. 已自行收敛的设计问题

| 问题 | 推荐决定及依据 |
| --- | --- |
| 是否在普通 push 上加 force？ | 不加。它会削弱墓碑防复活；独立 restore 路由复用当前严格载荷和事务，更容易验证旧客户端仍安全。 |
| 解决是否需要全新通用协议？ | 本机／合并／继续删除用原 push CAS；采用 Hub 用新鲜读取和本机 CAS。只增加确有当前调用场景的读取与 restore。 |
| 清库是否交给普通设备 token？ | 不交。现有管理边界明确在 Hub 本机 CLI，运行角色没有删除权限。客户端承担确认旧副本与新代际接入，不扩大凭证能力。 |
| 清库是否重置游标计数器？ | 清旧事件并推进 epoch，last_change_seq 保持单调。客户端清零的是本地 cursor；空页返回当前 highWatermark。 |
| 是否保留可找回的历史正文？ | 不保留。墓碑空值，回执／事件／冲突元数据无旧正文；恢复使用用户重新审阅的内容。 |
| 新代际后是否自动上传旧笔记？ | 不自动上传。停止、隔离、用户确认清旧同步副本，再拉新库基线。未关联当前 Hub 的纯本机资料仍需逐条批准。 |
| 是否能保证清库后任何响应都不再带旧值？ | 只能在服务端代际屏障与客户端已获知代际／执行清理后的 fencing 时点保证。清库前取得的只读快照可能稍后到达；离线设备不能凭空获知清空。 |
| 是否需要现在重跑 PB-025 全部设备验收？ | 不需要。当前任务是技术调查；后续按新增冲突／恢复／清库路径补验，复用与改动无关的前提证据。 |

这些选择都可由现有代码、Issue 范围和已定产品边界推导，当前没有必须阻塞文档的外部密钥／注册或未决问题。若后续要求手机直接管理 Hub 全局清空，需要另行明确权限和确认流程，再用 grill-me 讨论；不得在本期实现中顺手开放远程管理权限。
