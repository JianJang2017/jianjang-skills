## Why

local-app-generator-skill 生成的应用在真实使用几个月后会遇到两个硬伤：附件以 Base64 存在 `sys_object_data.data_json` 里，几张高清照片就能让库涨到上百 MB，而 sql.js 每次写入都要整库序列化落盘；`spec.json` 只在首次建库时生效，应用一旦有了真实数据，就无法再用自然语言改需求。另外，用户从 Excel 迁移时没有批量导入手段，只能逐条录入。这三项是《优化改造方案.md》中的 P0，是后续 P1/P2 的前提。

## What Changes

- 附件二进制从数据库剥离：`data_json` 中的文件字段只保存元信息（`file_id`、`name`、`size`、`mime`、`path`），二进制存到独立的附件存储（浏览器 OPFS 目录 / IndexedDB 独立 store，Electron 数据目录下 `attachments/YYYY-MM/`）。新增 `sys_attachment` 表登记附件。
- 已有数据库启动时自动把旧的 Base64 附件迁移到附件存储。
- **BREAKING** 备份格式改为 zip 包（数据库 + 附件 + manifest），“导出数据库”不再只产出 `.db`；导入同时兼容新 zip 包和旧 `.db` 文件。
- 新增 spec 增量迁移：应用启动时对比 `app.config.js` 与上次已应用的 spec 快照及当前元数据，生成变更集，管理员确认后增量写入元数据。删除字段改为软隐藏（`deprecated`），不清除历史数据；不兼容的类型变更阻止执行并给出原因。
- 每次增量迁移前自动备份数据库，可从系统设置一键还原。
- 新增 Excel / CSV 批量导入向导：上传文件 → 自动匹配表头 → 错误行预览 → 一次事务批量入库。
- scaffold 生成的 README 与 SKILL.md 中“spec 只在首次建库时生效”的说明改为增量迁移说明。

## Capabilities

### New Capabilities

- `attachment-storage`: 附件二进制与数据库分离存储、旧数据迁移、孤儿文件清理、含附件的备份与还原。
- `spec-migration`: spec 变更识别、安全合并策略、迁移前备份与回滚。
- `excel-import`: Excel/CSV 历史数据导入向导，包括表头匹配、逐行校验和批量入库。

### Modified Capabilities

（`openspec/specs/` 下目前没有已有 spec，无修改项。）

## Impact

- 代码：`assets/template/js/db.js`、`schema.js`、`crud-engine.js`、`main.js`（系统设置页）、`model.js`（新增 spec diff 纯函数），新增 `js/files.js`、`js/migrate.js`、`js/importer.js`；`assets/template/electron/main.js`、`preload.js` 新增附件 IPC。
- 依赖：新增内置的 SheetJS（Apache-2.0）到 `assets/template/lib/`，仅在打开导入向导时按需加载；新增一个仅存储不压缩的 zip 读写小模块（自写，不引入依赖）。
- 脚本与文档：`scripts/scaffold.js`（README 文案、写入 spec 版本号）、`SKILL.md`、`README.md`、`tests/unit.test.js`、`tests/e2e.js`、`evals/evals.json`。
- 已有应用：重新生成后首次启动会执行附件迁移和 spec 对比，数据不丢失；旧 `.db` 备份仍可导入。
