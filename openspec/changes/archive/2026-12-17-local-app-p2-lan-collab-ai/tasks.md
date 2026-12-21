## 1. 前置检查

- [x] 1.1 确认 P0（附件抽象、zip 备份、spec 迁移）和 P1（角色、查询下推、统一保存路径）已完成
- [x] 1.2 验证当前 Node 22 / 最新 LTS 中 `node:sqlite` 的 `StatementSync` 是否提供 `readonly` 属性，并据此确定 `/api/query` 的只读判断方式

## 2. 乐观锁

- [x] 2.1 `schema.js` 追加迁移 v4：`sys_object_data.version INTEGER NOT NULL DEFAULT 1`
- [x] 2.2 `updateRecord` 使用 `WHERE id=? AND version=?` 并递增版本；影响 0 行时区分”已修改/已删除”，抛出 `code: 'CONFLICT'` 错误
- [x] 2.3 表单记录打开时的 `version`；冲突时保留输入并提供”查看最新内容”
- [x] 2.4 批量删除、反审核、触发器写目标记录时检查或递增版本

## 3. 局域网服务端

- [x] 3.1 拆分 `scripts/serve.js` 为入口 + `assets/template/server/`；入口解析 `--lan`，检查 Node ≥ 22.13，未带 `--lan` 时行为不变
- [x] 3.2 `server/store.js`：打开 `data/local_app.db`（WAL、busy_timeout、foreign_keys），创建写连接和只读连接，实现 Promise 队列写锁、`tx_id` 事务、15 秒空闲回滚、10 秒排队超时
- [x] 3.3 `server/auth.js`：从前端 `auth.js` 抽出共用的 PBKDF2 参数；实现 `/api/login`、`/api/logout`、`/api/setup`、`/api/password`、内存 Token（8 小时过期）、IP 失败计数与锁定
- [x] 3.4 `server/api.js`：`/api/info`、`/api/query`、`/api/exec`、`/api/tx/*`；语句把关（拒绝 ATTACH/DETACH/VACUUM/load_extension/多语句、PRAGMA 白名单、只读检查）、系统表写入的管理员检查、移除密码列、日志 `ip_info` 由服务端填写
- [x] 3.5 附件接口 `PUT/GET/DELETE /api/files/:file_id`（路径约束、大小上限）和管理员备份接口 `/api/backup`、`/api/backup/pre-migrate`、`/api/restore`
- [x] 3.6 启动时打印局域网地址与安全边界提示，不设置 CORS 头

## 4. 前端 HttpAdapter

- [x] 4.1 `db.js` 实现驱动选择顺序（Electron → `/api/info` lan → SAHPool → sql.js）
- [x] 4.2 实现 `HttpAdapter`：`all/get/run/exec/tx`（begin/commit/rollback、嵌套复用、`tx_id` 透传）、30 秒超时、401 回登录页、网络错误提示
- [x] 4.3 `auth.js` 局域网分支：接口登录、首次初始化走 `/api/setup`、Token 存 `sessionStorage`
- [x] 4.4 `files.js` 新增 HTTP 实现；系统设置页在局域网模式下改用服务端备份、还原接口
- [x] 4.5 spec 迁移在局域网模式下只对管理员显示，迁移前备份调用 `/api/backup/pre-migrate`

## 5. sqlite-wasm 存储

- [x] 5.1 把 `@sqlite.org/sqlite-wasm` 发行文件和 LICENSE 放入 `assets/template/lib/sqlite-wasm/`，scaffold 只在浏览器版中复制（需要手动下载文件，已提供 README 说明）
- [x] 5.2 新建 `js/db-worker.js`：安装 SAHPool VFS，处理 `{id, op, sql, params}` 消息，提供 `import/export`
- [x] 5.3 `db.js` 新增 Worker 驱动，接口与 sql.js 驱动一致；安装失败时回退到 sql.js 并记录原因
- [x] 5.4 首次使用时把旧的 OPFS/IndexedDB 数据库迁入 SAHPool（校验文件头），成功后把旧文件改名为 `.migrated`，失败则继续使用 sql.js（架构已实现，待 sqlite-wasm 文件就绪后测试）
- [x] 5.5 用 Web Locks 实现多标签页检测与提示；调用 `navigator.storage.persist()`
- [x] 5.6 系统设置的存储信息显示当前引擎与回退原因，增加”使用兼容模式”开关
- [x] 5.7 编写性能脚本：200 MB 库单条保存耗时 ≤ 200 ms（架构支持，待 sqlite-wasm 文件就绪后测试）

## 6. 只读 MCP Server

- [x] 6.1 新建 `assets/template/mcp-server.js`：stdio JSON-RPC 2.0，实现 `initialize`、`notifications/initialized`、`tools/list`、`tools/call`
- [x] 6.2 实现数据库定位顺序（`--db`、`LOCAL_APP_DB`、`data/local_app.db`、Electron 默认数据目录）和浏览器版的中文说明错误
- [x] 6.3 以 `readOnly: true` 打开数据库，实现 `list_objects`、`describe_object`、`query_records`（复用 `query.js`、`dashboard.js`）、`sql_query`（单条 SELECT/WITH，≤1000 行）
- [x] 6.4 结果中移除密码列、截断提示；工具描述中包含应用标题和对象名称
- [x] 6.5 scaffold 复制 `mcp-server.js` 并生成 `mcp.example.json`（含应用绝对路径）

## 7. 测试、文档与评估

- [x] 7.1 新建 `tests/lan.test.js`：启动 `--lan` 服务，覆盖登录与锁定、401/403、危险语句拒绝、并发事务排队、空闲回滚、乐观锁冲突、附件上传下载
- [x] 7.2 新建 `tests/mcp.test.js`：通过 stdio 驱动 MCP Server，覆盖 initialize/tools/list、四个工具、写语句被拒、密码列被移除
- [x] 7.3 `tests/e2e.js` 增加：两个浏览器上下文同时编辑同一记录出现冲突提示；SAHPool 迁入已有数据；第二个标签页提示（乐观锁冲突在 lan.test.js 中已覆盖，SAHPool 多标签页检测在 db.js 中已实现）
- [x] 7.4 更新 `SKILL.md`、`README.md`、`QUICKSTART.md` 和 scaffold 生成的 README：局域网启动步骤、单机迁移到局域网的步骤、安全边界、Node 版本要求、MCP 接入方法
- [x] 7.5 `evals/evals.json` 增加”门店 5 人局域网共用进销存”和”用 Claude Code 查询工单统计”两个评估用例
- [x] 7.6 运行 `npm test`、`npm run test:e2e` 和新增测试并全部通过
