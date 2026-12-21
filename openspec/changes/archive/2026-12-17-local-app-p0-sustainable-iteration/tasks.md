## 1. 附件存储基础

- [x] 1.1 在 `schema.js` 的 `MIGRATIONS` 追加 v2：创建 `sys_attachment` 表和 `idx_attachment_record` 索引
- [x] 1.2 新建 `js/files.js`：`App.Files.put/get/remove/list/storageInfo`，实现 OPFS（`attachments/YYYY-MM/`）和 IndexedDB（库版本升到 2，新增 `attachments` store）两种存储，`file_id` 格式为 `YYYYMM-<32位hex>`
- [x] 1.3 Electron 主进程新增 `file:save/load/remove/list` IPC，校验 `file_id` 格式并限制路径必须位于数据目录 `attachments/` 内；`preload.js` 暴露对应方法
- [x] 1.4 `files.js` 增加 Electron 实现，与 `db.js` 使用相同的 store 选择顺序；`index.html` 引入 `files.js`

## 2. 读写路径改造

- [x] 2.1 从 `crud-engine.js` 抽出 `insertRecord(meta, data, details, userId)` 和 `updateRecord(...)`，表单新增/编辑改为调用这两个函数
- [x] 2.2 `readFileInput` 改为返回 `File` 对象；保存时先 `App.Files.put()`，事务失败后删除新文件，事务成功后删除被替换的旧文件，并在同一事务内维护 `sys_attachment`
- [x] 2.3 `removeMany` 在事务提交后删除被删记录的附件文件和 `sys_attachment` 行
- [x] 2.4 预览和下载改为通过 `App.Files.get(file_id)` 获取 Blob；`validate()` 中的文件字段校验改为基于元信息
- [x] 2.5 在 `files.js` 实现 `migrateLegacy(onProgress)`：每批 20 条，把带 `data` 的文件字段写入附件存储并改写为元信息；`main.js` 启动时在 `Schema.migrate()` 后调用并显示进度
- [x] 2.6 系统设置页增加附件统计（数量、总大小、`navigator.storage.estimate()` 剩余空间）和“清理未引用附件”操作

## 3. 备份格式

- [x] 3.1 新建 `js/zip.js`（UMD）：STORE 方式 zip 写入与读取、CRC32
- [x] 3.2 “导出备份”改为生成 `manifest.json + local_app.db + attachments/` 的 zip；附件总量超过 500 MB 时提示改用数据目录备份
- [x] 3.3 “导入备份”按文件头识别 zip 和旧 `.db`：zip 还原数据库和附件，旧 `.db` 导入后执行 `migrateLegacy()`

## 4. spec 增量迁移

- [x] 4.1 `scaffold.js` 计算规范化 spec 的 `specHash` 并写入 `app.config.js`
- [x] 4.2 `seed()` 完成后写入 `sys_setting.applied_spec_json` 和 `applied_spec_hash`
- [x] 4.3 `model.js` 新增纯函数 `diffSpec(base, next, current)`，覆盖新增对象/字段、属性修改、删除字段→deprecated、恢复 deprecated、类型变更兼容判断、规则和显示字段修改、菜单分组新增，以及三方冲突判定
- [x] 4.4 `model.js` 新增 `mergeSpec(current, changes)` 生成合并后的元数据；`normalizeField` 保留 `deprecated`；`checkModel` 禁止引用 deprecated 字段
- [x] 4.5 `crud-engine.js`、`meta.js` 在表单、列表、筛选、CSV 导出中过滤 deprecated 字段；对象模型管理中显示“已隐藏”并支持恢复
- [x] 4.6 新建 `js/migrate.js`：启动时比对 hash，无快照的旧库以当前元数据为基线写入快照；登录后弹出变更预览（执行/阻止/冲突及原因），支持取消
- [x] 4.7 实现迁移前备份：浏览器存 OPFS/IndexedDB `backups/`，Electron 新增 `backup:save/list/load` IPC，最多保留 5 份
- [x] 4.8 确认后在单个事务中写入 `sys_object_meta`、`sys_menu`、`applied_spec_json`，并记录 `migrate` 类型操作日志；失败则回滚
- [x] 4.9 系统设置页列出迁移前备份并支持一键还原
- [x] 4.10 `log.js` 的 `TYPES` 增加 `migrate`、`import`

## 5. Excel 导入

- [x] 5.1 把 SheetJS 构建放入 `assets/template/lib/` 并附 LICENSE，确认 `.xls` 支持后再决定使用 mini 还是 full 构建；导入向导打开时才动态加载
- [x] 5.2 新建 `js/importer.js`（UMD）：`mapHeaders()` 三级表头匹配，`convertRow()` 处理数字、日期（含 Excel 序列号）、下拉、开关、关联（按显示字段匹配，未找到或重名报错）和必填校验
- [x] 5.3 实现导入向导 UI：选择文件（≤10000 行）→ 表头映射（必填未映射时禁止下一步）→ 错误预览（行号与原因，可下载错误行）→ 确认导入
- [x] 5.4 确认后在一个事务中逐行调用 `insertRecord()`，并写入 `import` 日志
- [x] 5.5 主对象列表页增加“导入”和“下载模板”按钮，明细对象不显示

## 6. 测试、文档与评估

- [x] 6.1 `tests/unit.test.js` 增加：`diffSpec` 各变更类型与冲突、`mergeSpec` 后 `checkModel` 通过、`importer` 行转换与表头匹配、`zip` 读写往返、`specHash` 稳定性
- [x] 6.2 `tests/e2e.js` 增加：上传附件后数据库不含 Base64 且可预览；旧 Base64 库迁移；导出 zip 后再导入；修改 spec 重新生成后迁移预览与执行；导入 xlsx
- [x] 6.3 更新 `SKILL.md`、`README.md`、`QUICKSTART.md` 和 scaffold 生成的 README：去掉“spec 只在首次建库时生效”的说法，说明增量迁移规则、备份格式和导入功能
- [x] 6.4 `evals/evals.json` 增加“已有数据的应用再加字段”和“导入历史 Excel”两个评估用例
- [x] 6.5 运行 `npm test` 和 `npm run test:e2e` 并全部通过
