## Context

前置条件：P0 提供 `App.Files` 抽象、zip 备份和 spec 迁移；P1 提供 `role` 角色、SQL 下推的列表查询（每页只请求一次，适合走网络）和统一的保存路径。

现有代码事实：

- `scripts/serve.js` 是零依赖的静态文件服务，只监听 `127.0.0.1`，并且已经发送 COOP/COEP 头；scaffold 把它复制到每个生成应用的根目录。
- 上层模块直接写 SQL 字符串调用 `App.DB.all/get/run/exec/tx`，在 `tx(fn)` 的回调里会穿插读操作（例如先读旧记录，再写入）。
- `schema.js` 的 `migrate()` 和 `seed()` 都在前端执行，并会设置 `PRAGMA user_version`。
- 密码校验在 `auth.js` 中用 Web Crypto PBKDF2 完成。
- 本机 Node 22.22 上实测：`node:sqlite` 无需 flag 即可使用（启动时打印 ExperimentalWarning），`readOnly: true` 能拦截写入，但没有 `setAuthorizer`。

## Goals / Non-Goals

**Goals:**

- 3–10 人在同一局域网内同时使用一个应用，数据一致、不静默覆盖他人修改。
- 服务端零 npm 依赖、无需 C++ 编译。
- 浏览器单机版的写入耗时不再随库大小线性增长。
- 用户能在 AI 客户端里用自然语言查询应用数据，且查询全程只读。

**Non-Goals:**

- 不做公网部署、HTTPS、HttpOnly Cookie 会话（文档建议前置反向代理）。
- 不做实时推送（WebSocket）；其他人的修改在刷新或翻页后可见。
- 不做离线编辑后同步。
- Electron 版不切换存储引擎，也不做 Electron 连接局域网服务端。
- MCP Server 不提供任何写入工具。

## Decisions

### D1. 保留“前端发 SQL”的架构，服务端做语句级把关

上层全部是 SQL 字符串，改成业务级 REST 接口等于重写所有模块。因此 HttpAdapter 把 SQL 和参数原样转发，服务端负责安全：

- 解析首个关键字，拒绝 `ATTACH/DETACH/VACUUM`、`load_extension(`，用 `prepare` 后检查是否有剩余语句以拒绝多语句。
- PRAGMA 白名单：读取 `user_version/table_info/index_list`；`user_version` 赋值只允许管理员；`foreign_keys` 由服务端固定开启，客户端的设置被忽略。
- `/api/query` 只接受 `stmt.readonly === true` 的语句（node:sqlite 的 `StatementSync` 提供 `columns()`；如果当前版本没有 `readonly` 属性，就按首关键字 `SELECT/WITH/PRAGMA` 加只读连接执行两道保险）。
- 管理员检查：语句的写入目标表（`INSERT INTO/UPDATE/DELETE FROM` 后的表名，用正则提取）属于 `sys_user/sys_menu/sys_object_meta/sys_setting` 时，要求管理员角色。普通用户修改自己的密码走专门的 `/api/password` 接口。
- 普通用户的查询结果中移除 `pwd_hash`、`pwd_salt` 列。

这套把关在可信局域网中够用，但并不严密：普通用户仍能读取全部业务数据，也能写 `sys_object_data` 的任意行。风险和缓解措施见下文。另一个方案是在服务端运行完整的业务层（把 `crud-engine` 的保存逻辑放到 Node 端执行），安全性更好，但会让本阶段的工作量翻倍，因此放弃，留作以后的改进。

### D2. 写连接 + 只读连接 + 全局写锁实现交互式事务

`tx(fn)` 的回调中有穿插读，无法打包成一次请求，所以服务端支持交互式事务：

- 写连接 `writer` 唯一；`/api/tx/begin` 获取一个基于 Promise 队列的互斥锁，执行 `BEGIN IMMEDIATE`，返回随机 `tx_id`。
- 带 `tx_id` 的请求在 `writer` 上执行；不带 `tx_id` 的读请求走只读连接 `reader`（WAL 模式下读取已提交的快照）；不带 `tx_id` 的单条写请求也要排队拿锁，执行后立即释放。
- 看门狗：事务 15 秒内没有新请求就回滚并释放锁；排队等锁超过 10 秒返回 503，前端提示“系统繁忙，请重试”。

`DatabaseSync` 是同步 API，会阻塞事件循环。单条语句在小微数据量下是毫秒级，可以接受；导入 1 万行这类大批量操作在事务内逐条发送，期间其他写入排队等待。

### D3. 登录和会话放到服务端

`server/auth.js` 用 `crypto.pbkdf2` 复用前端的迭代次数、盐和哈希格式（实现时从 `auth.js` 抽出常量并在两端共用）。Token 为 `crypto.randomBytes(32)` 的 hex 串，保存在内存 Map 中，记录 `user_id`、`role`、最后活动时间；服务重启后所有人需重新登录。登录失败按 IP 计数。`auth.js` 在 `App.DB.kind === 'http'` 时走接口登录，Token 存在 `sessionStorage`。

### D4. 首次初始化和 schema 迁移仍由前端执行

`schema.migrate()`、`seed()` 和 P0 的 spec 迁移继续在前端执行，经 HttpAdapter 下发。这样可以避免在 Node 端再实现一遍。`GET /api/info` 返回 `isNew`（是否没有任何表）。`seed` 只在首个管理员 `/api/setup` 之后、由该管理员的浏览器执行。spec 迁移前的备份改为调用 `POST /api/backup/pre-migrate`，由服务端用 `VACUUM INTO`（服务端内部调用，不经过客户端 SQL 通道）写到 `data/backups/`。

### D5. 乐观锁加在 `sys_object_data.version`

迁移 v4：`ALTER TABLE sys_object_data ADD COLUMN version INTEGER NOT NULL DEFAULT 1`。`updateRecord` 改为 `UPDATE ... SET data_json=?, version=version+1, updated_at=... WHERE id=? AND version=?`；`changes === 0` 时再查一次记录是否存在，以区分“已修改”和“已删除”，然后抛出带 `code: 'CONFLICT'` 的错误，让表单保留输入。表单打开时把 `version` 存在表单状态里。单机模式同样执行，几乎没有开销，两种模式的行为保持一致。

### D6. 浏览器用 sqlite-wasm SAHPool，在 Worker 中运行

把 `@sqlite.org/sqlite-wasm` 的发行文件（`sqlite3.js`、`sqlite3.wasm`）放到 `lib/sqlite-wasm/`。新建 `js/db-worker.js`：`installOpfsSAHPoolVfs({ name: 'local-app' })` 后打开 `/local_app.db`，主线程通过 `postMessage` 以 `{id, op, sql, params}` 调用。`App.DB.tx` 在 Worker 中执行 `BEGIN/COMMIT`，回调在主线程运行，每条语句是一条消息。

选择 SAHPool 而不是官方的 `opfs` VFS：后者依赖 SharedArrayBuffer 和 COOP/COEP，而且并发写性能较差；SAHPool 不需要 SharedArrayBuffer，性能最好，代价是不支持多标签页同时打开（见风险）。

SAHPool 中的文件对其他代码不可见，只能通过 `poolUtil.importDb/exportFile` 读写，迁入旧数据和导出备份都依赖这两个 API。Electron 的 `file://` 环境下 OPFS 的可用性不稳定，所以 Electron 保持 sql.js + 原子写文件。

驱动选择顺序：Electron → sql.js 文件；`/api/info` 返回 lan → HttpAdapter；SAHPool 可用 → sqlite-wasm；否则 → sql.js（OPFS/IndexedDB）。

### D7. 多标签页保护用 Web Locks

Worker 启动前在主线程调用 `navigator.locks.request('local-app-db', { ifAvailable: true }, ...)`，拿不到锁时显示“应用已在其他标签页打开”，不回退到 sql.js，避免两个引擎读写两份数据造成分叉。

### D8. MCP Server 手写 stdio JSON-RPC，结构化查询和只读 SQL 并存

不引入 `@modelcontextprotocol/sdk`，以保持“复制目录即可运行”。`mcp-server.js` 按行读取 stdin 上的 JSON-RPC 2.0 消息，实现 `initialize`（声明 `tools` 能力）、`notifications/initialized`、`tools/list`、`tools/call`，预计 250 行左右，比方案中估计的 80 行多，主要是结构化查询的 SQL 生成。`query_records` 复用 P1 `js/query.js` 和 `js/dashboard.js` 的 SQL 构建函数（UMD，Node 可直接 require）。

只读保证有两层：`readOnly: true` 打开数据库；`sql_query` 只接受首关键字为 `SELECT`/`WITH` 的单条语句。`pwd_hash/pwd_salt` 在结果序列化时按列名移除。node:sqlite 没有 authorizer，无法从引擎层禁止读取 `sys_user`，所以采用按列名过滤。

浏览器单机版的数据在 OPFS/SAHPool 中，Node 读不到，只能先导出备份再指定 `--db`。这个限制写入工具错误信息和 README。

### D9. scaffold 的产物变化

`serve.js` 拆分为入口 + `server/` 目录（`api.js`、`auth.js`、`store.js`）；不带 `--lan` 时不加载 `server/`，Node 低版本下单机模式照常可用。scaffold 额外复制 `mcp-server.js`，写出 `mcp.example.json`，并在 README 中加入“局域网多人使用”和“用 AI 查数据”两节。`data/` 目录在重新生成时与数据库文件一样被保留。

## Risks / Trade-offs

- [普通用户可经 SQL 通道读取全部数据、改写任意业务记录] → 定位为可信局域网；服务端把写语句（含用户、IP）记入操作日志；文档明确限制；在后续变更中考虑把业务保存逻辑移到服务端执行。
- [`node:sqlite` 仍是实验特性，接口可能变化] → 只使用 `DatabaseSync`、`prepare`、`all/get/run`、`exec` 这类基础 API；`tests/lan.test.js` 在 CI 中跑 Node 22 和最新 LTS；启动时屏蔽 ExperimentalWarning 输出。
- [同步 API 阻塞事件循环，大事务期间其他人卡顿] → 写锁超时与 503 提示；文档建议大批量导入安排在非高峰时段。
- [SAHPool 不支持多标签页] → Web Locks 检测并提示；需要多窗口时建议使用局域网模式或 Electron 版。
- [浏览器清理站点数据会删除 SAHPool 数据] → 与现有 OPFS 方案风险相同；系统设置保持“定期导出备份”提示，并申请 `navigator.storage.persist()`。
- [sqlite-wasm 发行文件约 1 MB，增大应用体积] → 只在浏览器版使用，Electron 版不复制。
- [旧数据迁入失败导致数据看似丢失] → 迁入失败时继续用 sql.js 和旧数据；旧文件只改名不删除。

## Migration Plan

1. 先完成 P0、P1。
2. 迁移 v4 增加 `version` 列，单机和局域网都适用。
3. 浏览器单机用户升级后首次打开：自动迁入 SAHPool，旧文件保留为 `.migrated`。
4. 从单机切换到局域网：在单机版导出 zip 备份 → 在服务端电脑运行 `node serve.js --lan` → 管理员登录后在系统设置中导入该备份（服务端还原数据库和附件）。
5. 回滚：局域网模式不带 `--lan` 重新启动即回到单机静态服务（数据仍在 `data/`，可用备份导入单机版）；SAHPool 出问题时，可把 `.migrated` 文件改回原名并强制使用 sql.js（系统设置中提供“使用兼容模式”开关）。

## Open Questions

- 局域网模式下服务端是否需要自动定时备份（例如每天一次 `VACUUM INTO`）。暂不做，可加 `--backup-daily` 参数。
- 是否需要支持 Electron 版作为局域网服务端（店主电脑装桌面版，同时供店员访问）。这会把 Electron 主进程变成服务端，本阶段不做。
- MCP 的 `sql_query` 是否默认开启。当前默认开启；如果用户担心模型生成低效 SQL，可加 `--no-sql` 只保留结构化查询。
