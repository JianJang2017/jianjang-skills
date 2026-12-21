## Why

P0/P1 完成后，生成的应用仍然只能单机单人使用：店员录单、老板看数这类 3–10 人的小团队需求做不到。浏览器版每次写入还要把整库序列化落盘，库变大后写入越来越慢。另外，应用积累了数据后，用户只能在界面里点查，不能用自然语言向 AI 提问。这三项是《优化改造方案.md》中的 P2。本变更依赖 P0（`local-app-p0-sustainable-iteration`）的附件抽象和 P1（`local-app-p1-business-closure`）的角色与查询下推。

## What Changes

- `serve.js` 新增 `--lan` 模式：用 Node.js 内置的 `node:sqlite` 在服务端读写 `data/local_app.db`（WAL 模式），监听局域网地址，提供登录、SQL 执行、事务和附件接口，所有接口都要求 Bearer Token。服务端执行登录校验和管理员权限检查。
- 前端 `App.DB` 新增 `HttpAdapter`，接口与 sql.js 驱动一致（`all/get/run/exec/tx`）。页面由 `--lan` 服务打开时自动切换为该驱动；`App.Files` 新增 HTTP 实现。
- `sys_object_data` 新增 `version` 乐观锁列：保存时校验版本号，冲突时提示“记录已被他人修改”，不静默覆盖。单机模式同样生效。
- 浏览器单机版的存储引擎从 sql.js 整库序列化改为 `@sqlite.org/sqlite-wasm` 的 OPFS SAHPool VFS，在 Worker 中运行，按页增量写盘；不支持时回退到 sql.js。已有 OPFS/IndexedDB 数据自动导入。Electron 版保持 sql.js。
- scaffold 在生成目录中附带只读 MCP Server 脚本 `mcp-server.js`（stdio，零依赖），用 `node:sqlite` 以只读方式打开数据库，向 Claude Code / Cursor 等客户端暴露对象结构、结构化查询和只读 SQL 查询。
- **BREAKING** 局域网模式和 MCP Server 要求 Node.js ≥ 22.13；单机浏览器版和 Electron 版的 Node 要求不变。

## Capabilities

### New Capabilities

- `lan-server`: `serve.js --lan` 的服务端存储、鉴权、接口和局域网安全边界。
- `http-db-adapter`: 前端 HTTP 数据库驱动、附件 HTTP 存储和模式自动识别。
- `optimistic-locking`: 记录版本号与并发保存冲突处理。
- `sqlite-wasm-storage`: 浏览器端 sqlite-wasm SAHPool 增量存储、回退和数据迁入。
- `readonly-mcp-server`: 生成应用附带的只读 MCP 查数服务。

### Modified Capabilities

（`openspec/specs/` 下目前没有已有 spec。）

## Impact

- 代码：`scripts/serve.js`（生成到应用目录，增加 `--lan` 和 API），新增 `assets/template/server/`（`api.js`、`auth.js`、`store.js`），`assets/template/js/db.js`（驱动选择、HttpAdapter、sqlite-wasm Worker 驱动），新增 `js/db-worker.js`，`js/files.js`（HTTP 实现），`js/auth.js`（局域网登录），`js/crud-engine.js`（版本冲突），`schema.js`（迁移 v4：`version` 列），新增 `assets/template/mcp-server.js`，`scripts/scaffold.js`（复制服务端和 MCP 文件、生成 MCP 配置示例）。
- 依赖：内置 `@sqlite.org/sqlite-wasm` 的发行文件到 `lib/`（Apache-2.0），不需要 npm 安装；服务端只用 Node 内置模块。
- 运行环境：局域网模式和 MCP 需要 Node.js ≥ 22.13；浏览器 SAHPool 需要支持 OPFS `createSyncAccessHandle` 的浏览器（Chrome 108+、Edge、Firefox 111+、Safari 16.4+）。
- 文档与测试：`SKILL.md`、`README.md`、`QUICKSTART.md`、scaffold 生成的 README、`tests/unit.test.js`、`tests/e2e.js`，新增 `tests/lan.test.js`、`tests/mcp.test.js`，以及 `evals/evals.json`。
