## ADDED Requirements

### Requirement: 附件二进制不进入数据库
系统 SHALL 把文件字段上传的二进制内容写入附件存储，`sys_object_data.data_json` 中该字段 MUST 只保存 `{ file_id, name, size, mime, path }`，不得包含 Base64 内容。

#### Scenario: 新增带附件的记录
- **WHEN** 用户在表单中上传一张 3 MB 的图片并保存
- **THEN** 附件存储中出现对应文件，`data_json` 的该字段只有元信息，数据库文件增长不超过 10 KB

#### Scenario: 预览与下载
- **WHEN** 用户点击列表中的附件名
- **THEN** 系统按 `file_id` 从附件存储读取二进制，图片/PDF/音视频/文本可预览，其他格式直接下载

### Requirement: 双端附件存储位置
浏览器版 SHALL 优先把附件存到 OPFS 的 `attachments/YYYY-MM/<file_id>`，OPFS 不可用时存到 IndexedDB 的独立 object store `attachments`；Electron 版 SHALL 由主进程写入数据目录下的 `attachments/YYYY-MM/<file_id>`，渲染进程 MUST 只能通过 `file_id` 访问，不能传入任意路径。

#### Scenario: Electron 拒绝越界路径
- **WHEN** 渲染进程请求读取 `file_id` 为 `../../etc/passwd` 的附件
- **THEN** 主进程拒绝请求并返回错误，不读取任何文件

### Requirement: 附件登记与一致性
系统 SHALL 在 `sys_attachment` 表登记每个附件（`file_id`、`object_key`、`record_id`、`field_key`、`name`、`size`、`mime`、`path`、`created_at`）。附件文件 MUST 先于数据库事务写入；事务失败时 MUST 删除本次已写入的文件。替换或删除附件时，旧文件 MUST 在事务提交后才删除。

#### Scenario: 保存失败不留垃圾文件
- **WHEN** 附件已写入但记录保存因校验失败回滚
- **THEN** 本次写入的附件文件被删除，`sys_attachment` 无对应行

#### Scenario: 删除记录同时删除附件
- **WHEN** 用户删除一条带附件的记录
- **THEN** 事务提交后对应附件文件和 `sys_attachment` 行都被删除

### Requirement: 旧 Base64 附件自动迁移
系统启动时 SHALL 检测 `data_json` 中仍含 `data` 属性的文件字段，把内容写入附件存储并改写为元信息。迁移 MUST 分批进行，每批独立提交，中断后再次启动能从剩余记录继续。

#### Scenario: 升级后的首次启动
- **WHEN** 一个含 200 条 Base64 附件记录的旧库在新版本中首次启动
- **THEN** 系统显示迁移进度，完成后所有附件可正常预览，数据库体积明显下降

### Requirement: 孤儿附件清理
系统设置页 SHALL 提供“清理未引用附件”操作，删除附件存储中不在 `sys_attachment` 登记的文件，并显示删除数量和释放空间。

#### Scenario: 清理孤儿文件
- **WHEN** 附件目录里有 3 个未登记的文件，管理员执行清理
- **THEN** 这 3 个文件被删除，已登记的附件不受影响

### Requirement: 含附件的备份与还原
“导出备份”SHALL 生成一个 zip 包，包含 `local_app.db`、`attachments/` 下全部附件和 `manifest.json`（应用标题、版本、导出时间、附件数）。“导入备份”SHALL 同时接受该 zip 包和旧版 `.db` 文件；导入旧版 `.db` 后 MUST 触发 Base64 附件迁移。

#### Scenario: 导出再导入
- **WHEN** 用户导出备份，清空数据后再导入该 zip 包
- **THEN** 所有记录和附件恢复，附件可正常预览

#### Scenario: 导入旧版备份
- **WHEN** 用户导入一个附件仍为 Base64 的旧 `.db` 文件
- **THEN** 导入成功，附件被迁移到附件存储后可正常预览
