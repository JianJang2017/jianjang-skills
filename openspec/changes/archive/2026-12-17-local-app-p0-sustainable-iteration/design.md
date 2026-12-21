## Context

当前生成应用的关键事实（基于 `local-app-generator-skill/assets/template` 现有代码）：

- `js/db.js`：sql.js 内存库，`run/exec/commit` 后调用 `persist()` 把 `db.export()` 整库写入 OPFS / IndexedDB / Electron `.db` 文件。上层只调用 `App.DB.all/get/run/exec/tx/exportBytes/importBytes`。
- `js/crud-engine.js`：文件字段在 `readFileInput()` 中用 `readAsDataURL` 读成 `{ name, size, type, data(Base64) }` 后直接写入 `data_json`；预览和下载从 `data_json` 取 Base64 转 Blob。明细对象不允许附件字段（`model.js` 校验）。
- `js/schema.js`：`MIGRATIONS` 数组 + `PRAGMA user_version` 管理系统表结构；`seed()` 只在 `isNew` 时执行，把 `APP_CONFIG` 写入 `sys_object_meta`、`sys_menu` 和示例数据。
- `js/meta.js`：“对象模型管理”页允许在界面直接改 `sys_object_meta`，所以数据库元数据可能已偏离 spec。
- `js/main.js`：系统设置页的导出 / 导入只处理 `.db` 字节。
- Electron 主进程只暴露 `store:info/load/save/openDir` 四个 IPC，渲染进程开启 `sandbox`、`contextIsolation`。
- 没有角色概念，所有登录用户权限相同。本变更中的“管理员”指任一登录用户；P1 引入角色后再收紧。

## Goals / Non-Goals

**Goals:**

- 附件不再进入数据库，旧库无损迁移。
- 已有数据的应用能继续通过修改 spec + 重新生成来迭代，删除字段不丢数据，出错可还原。
- 提供 Excel/CSV 历史数据导入。
- 新增的纯逻辑（spec diff、导入行校验、zip 读写）放在可被 Node 测试的 UMD 模块里。

**Non-Goals:**

- 不改变 sql.js 整库持久化方式（P2 的 sqlite-wasm 改造处理）。
- 不支持明细对象导入、不支持多工作表导入、不支持附件导入。
- 不支持字段重命名识别（字段标识变化按“删除旧字段 + 新增字段”处理）。
- 不做多人场景下的迁移协调（P2 处理）。

## Decisions

### D1. 新增 `App.Files` 附件存储抽象

新建 `js/files.js`，接口：`put(bytes, { name, mime }) → meta`、`get(file_id) → Blob`、`remove(file_id)`、`list() → file_id[]`、`storageInfo()`。实现与 `db.js` 的 store 选择保持一致：

- Electron：`window.nativeStore` 新增 `fileSave/fileLoad/fileRemove/fileList`。主进程按 `file_id` 计算路径，`file_id` 必须匹配 `^\d{6}-[0-9a-f]{32}$`（`YYYYMM-随机hex`），路径 resolve 后必须位于 `attachments/` 内。
- 浏览器 OPFS：`attachments/YYYY-MM/<file_id>`。
- IndexedDB 兜底：`local-app-store` 库版本升到 2，新增 object store `attachments`，值为 Blob。

`path` 只作为展示和备份用的相对路径，读写一律按 `file_id`。

选这种方式是因为 P2 的局域网版只需再加一个 HTTP 实现即可复用。另一个方案是附件存在单独的 SQLite 库里，但 sql.js 仍要整库序列化那个库，解决不了写放大，因此放弃。

### D2. 附件写入顺序：先写文件，后写库，提交后删旧文件

`crud-engine` 的 `create/update` 改为：表单读取时只拿到 `File` 对象；保存时先 `App.Files.put()` 拿到元信息，再进入 `App.DB.tx()`；事务失败时 `remove()` 新文件。旧附件和被删记录的附件记入一个待删除列表，在 `tx` 成功返回后再删除。`sys_attachment` 在同一事务内增删。

这样任何失败最多留下孤儿文件，不会出现数据库引用了不存在的文件；孤儿文件由手动清理功能回收。

### D3. 系统表迁移 v2

在 `schema.js` 的 `MIGRATIONS` 末尾追加 v2：

```sql
CREATE TABLE IF NOT EXISTS sys_attachment (
  file_id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL,
  record_id INTEGER,
  field_key TEXT NOT NULL,
  name TEXT, size INTEGER, mime TEXT, path TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_attachment_record ON sys_attachment(object_key, record_id);
```

Base64 附件的数据迁移不放在 SQL 迁移里，而是由 `js/files.js` 的 `migrateLegacy()` 在 `Schema.migrate()` 之后执行：用 `json_extract`/JS 判断找出带 `data` 的文件字段，每批 20 条记录，单批一个事务。sql.js 每批提交都会整库落盘，而旧库正是因为体积大才慢，所以批大小取小值并显示进度。

### D4. 备份格式：仅存储不压缩的 zip

新建 `js/zip.js`（UMD），实现 STORE 方式（不压缩）的 zip 读写和 CRC32，约 150 行。附件多为已压缩的图片/PDF，不压缩损失很小，而且不用引入 JSZip 之类的依赖。导出包结构：`manifest.json`、`local_app.db`、`attachments/<path>`。导入时按文件头区分：`PK\x03\x04` 走 zip，`SQLite format 3` 走旧路径并在导入后执行 `migrateLegacy()`。

大附件场景下整个 zip 在内存里组装，风险见下文。

### D5. spec 增量迁移在应用启动时执行，用三方对比

浏览器版数据库在 OPFS 里，`scaffold.js` 在 Node 端读不到，所以迁移只能在应用内执行。流程：

1. `scaffold.js` 在 `app.config.js` 中写入 `specHash`（规范化后 spec 的 SHA-256 前 16 位）。
2. `seed()` 完成后把规范化 spec 存到 `sys_setting.applied_spec_json`，hash 存到 `applied_spec_hash`。
3. 启动时 `Schema.migrate()` 之后，若 `APP_CONFIG.specHash !== applied_spec_hash`，调用 `App.Model.diffSpec(base, next, current)`：`base` 为已应用快照，`next` 为新 spec，`current` 为 `sys_object_meta` 读出的元数据。没有快照的旧库（本功能上线前生成的）用 `current` 作为 `base`。
4. 对每个对象和字段属性做三方合并：只有 `next` 改了则采用 `next`；只有 `current` 改了则保留；双方都改且不同则保留 `current` 并标冲突。
5. 合并结果再跑一次 `checkModel()`，不通过则整个迁移阻止并显示原因。
6. 登录后弹出预览对话框，确认后备份 → 单个事务写 `sys_object_meta`、`sys_menu` 和 `applied_spec_json` → 写日志。

`diffSpec` 放在 `model.js`，是纯函数，返回 `[{ op, object_key, field_key?, prop?, from, to, status: 'apply'|'blocked'|'conflict', reason? }]`，在 Node 里做单元测试。

另一个方案是在 `scaffold.js` 里直接修改 Electron 的 `.db` 文件。这个方案覆盖不了浏览器版，而且两套迁移逻辑会分叉，因此放弃。

### D6. 字段软隐藏

`normalizeField` 保留 `deprecated` 属性；`crud-engine` 的表单、列表、筛选、CSV 导出和导入模板都过滤掉 `deprecated` 字段；“对象模型管理”中显示为“已隐藏”并可手动恢复。`checkModel` 对 `deprecated` 字段的引用（公式、带出、规则、显示字段）报错，使迁移在引用未清理时被阻止。

### D7. 迁移前备份

备份用 `App.DB.exportBytes()` 得到的 `.db` 字节，不含附件，因为迁移只改元数据，附件不受影响。浏览器存到 OPFS `backups/`（IndexedDB 兜底时存到 `backups` object store），Electron 经新 IPC `backup:save/list/load` 存到数据目录 `backups/`。超过 5 份时删除最旧的。还原走 `App.DB.importBytes()`，然后刷新页面。

### D8. 导入使用内置的 SheetJS，按需加载

把 SheetJS 社区版构建（Apache-2.0）放到 `lib/xlsx.full.min.js`，不加入 `index.html` 的固定 script，打开导入向导时动态插入 `<script>`。这样不影响首屏加载，又保持离线、零构建。CSV 也交给 SheetJS 解析，统一处理编码和引号。

行校验抽到 `js/importer.js` 中的纯函数 `mapHeaders(headers, fields)` 和 `convertRow(row, mapping, fields, refIndex)`，可在 Node 中测试。真正写库时调用从 `crud-engine` 抽出的 `insertRecord(meta, data, details, userId)`，表单新增和导入共用这一个函数，P1 的触发器也挂在这里。

## Risks / Trade-offs

- [旧库附件迁移时间长，用户中途关闭页面] → 分批提交且每批可重入；下次启动从剩余记录继续，进度条显示剩余数量。
- [导出 zip 在内存中组装，附件总量达到 1 GB 级时可能内存不足] → manifest 记录总大小，超过 500 MB 时提示使用 Electron 版的“打开数据目录”直接复制文件夹备份；流式 zip 留到 P2 再做。
- [三方合并规则复杂，可能误判冲突] → 合并粒度限定在“字段的单个属性”，预览中逐项展示；任何迁移前都有自动备份。
- [SheetJS 体积约 900 KB，会增大生成应用] → 只在导入时加载；Electron 打包体积增加可接受。
- [浏览器 OPFS 配额被附件占满] → 系统设置页显示附件总大小，并调用 `navigator.storage.estimate()` 显示剩余空间。
- [没有角色，任何登录用户都能执行迁移或还原备份] → 在 P1 引入管理员角色后收紧；本阶段在确认框中明确提示影响。

## Migration Plan

1. 用户在技能目录用新版本重新生成应用（`node scripts/scaffold.js <app>/spec.json <app>`），已有数据不受影响。
2. 首次启动：系统表迁移 v2 → 旧附件迁移（带进度）→ 写入 `applied_spec_json` 快照（旧库首次以当前元数据为基线，不产生变更提示）。
3. 之后再改 spec 并重新生成，启动时出现迁移预览。
4. 回滚：系统设置页还原迁移前备份；如需回到旧版本代码，旧代码能读取新库，因为新增的只是表和 `sys_setting` 键，但新上传的附件在旧代码里无法预览。

## Open Questions

- SheetJS 的 mini 构建是否支持 `.xls`。如果不支持，就使用 full 构建（实施时验证）。
- 迁移预览对话框是否只在特定用户登录时弹出。本阶段任何登录用户都会看到；P1 改为只有管理员可见。
