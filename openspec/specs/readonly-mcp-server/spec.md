## ADDED Requirements

### Requirement: 随应用生成 MCP Server
scaffold SHALL 在生成目录中写入 `mcp-server.js` 和 `mcp.example.json`（Claude Code / Cursor 的配置示例，含本应用的绝对路径）。`mcp-server.js` MUST 只使用 Node.js 内置模块，通过 stdio 实现 MCP 协议（`initialize`、`tools/list`、`tools/call`），需要 Node.js ≥ 22.13。

#### Scenario: 接入 Claude Code
- **WHEN** 用户按 `mcp.example.json` 把服务加入 Claude Code 配置
- **THEN** Claude Code 列出本应用的查数工具

### Requirement: 数据库定位
`mcp-server.js` SHALL 按以下顺序确定数据库文件：`--db <path>` 参数、`LOCAL_APP_DB` 环境变量、应用目录下的 `data/local_app.db`（局域网版）、Electron 默认数据目录中的 `local_app.db`。找不到时 MUST 返回说明错误：浏览器单机版的数据在浏览器内部，需先导出备份，再用 `--db` 指向解压出的 `local_app.db`。

#### Scenario: 浏览器单机版用户
- **WHEN** 只用过浏览器单机版的用户启动 MCP Server，且未指定 `--db`
- **THEN** 工具调用返回中文说明，指导用户导出备份后用 `--db` 指定

### Requirement: 只读访问
MCP Server MUST 用 `readOnly: true` 打开数据库，任何写语句都由 SQLite 拒绝。查询结果 MUST 排除 `sys_user` 的 `pwd_hash`、`pwd_salt` 列，不返回附件二进制。

#### Scenario: 尝试写入
- **WHEN** 客户端通过 `sql_query` 工具发送 `DELETE FROM sys_object_data`
- **THEN** 工具返回错误，数据库不变

### Requirement: 查数工具
MCP Server SHALL 提供以下工具：
- `list_objects`：返回所有启用对象的标识、名称、类型、父对象、记录数。
- `describe_object`：返回对象字段（标识、名称、类型、选项、关联对象）、汇总规则和触发器说明。
- `query_records`：结构化查询，参数为 `object`、`filters`（等于/包含/区间）、`fields`、`group_by`、`agg`（`count`/`sum`/`avg`/`min`/`max`）、`order_by`、`limit`（默认 100，最大 1000）；关联字段返回显示值。
- `sql_query`：执行单条只读 `SELECT`，最多返回 1000 行，工具说明中给出 `sys_object_data` 和 `json_extract` 的用法示例。

工具描述 MUST 用中文，并包含当前应用的标题和对象名称列表，方便模型理解业务。

#### Scenario: 自然语言查数
- **WHEN** 用户在 Claude Code 中问“上个月哪个处理人的平均工单耗时最短”
- **THEN** 模型通过 `describe_object` 了解工单字段，再用 `query_records` 或 `sql_query` 分组计算并回答

#### Scenario: 结果过多
- **WHEN** `query_records` 请求 `limit` 为 5000
- **THEN** 结果被截断为 1000 行，并注明已截断
