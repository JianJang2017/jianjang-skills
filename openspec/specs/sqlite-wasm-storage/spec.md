## ADDED Requirements

### Requirement: 浏览器增量存储引擎
浏览器单机模式 SHALL 优先使用 `@sqlite.org/sqlite-wasm` 的 OPFS SAHPool VFS，在专用 Worker 中运行数据库，写入只修改变更的页，不再在每次写入后导出整库。主线程通过消息调用 Worker，`App.DB` 接口不变。

#### Scenario: 大库写入
- **WHEN** 数据库为 200 MB，用户保存一条记录
- **THEN** 保存在 200 ms 内完成，不出现整库写盘造成的卡顿

### Requirement: 回退到 sql.js
当浏览器不支持 `FileSystemSyncAccessHandle`、Worker 初始化失败或 SAHPool 安装失败时，系统 SHALL 回退到现有的 sql.js 驱动，并在系统设置的存储信息中显示当前引擎和回退原因。

#### Scenario: 不支持的浏览器
- **WHEN** 用户在不支持 SyncAccessHandle 的浏览器中打开应用
- **THEN** 应用使用 sql.js 正常运行，存储信息中显示“sql.js（兼容模式）”

### Requirement: 已有数据迁入
首次使用 SAHPool 且 SAHPool 中没有数据库时，系统 SHALL 读取旧的 OPFS `local_app.db` 或 IndexedDB 中的数据库字节，校验 SQLite 文件头后导入 SAHPool，导入成功后把旧文件改名为 `local_app.db.migrated` 保留，不删除。导入失败时 MUST 继续使用 sql.js 和旧数据，不能显示一个空库。

#### Scenario: 升级已有应用
- **WHEN** 已有 5000 条记录的浏览器版应用升级后首次打开
- **THEN** 数据自动导入新引擎，所有记录都在，旧文件保留为 `.migrated`

### Requirement: 多标签页保护
SAHPool 同一时间只能被一个标签页打开。系统 SHALL 检测到另一个标签页已打开应用时显示“应用已在其他标签页打开”并停止初始化，不得回退到 sql.js 去读写同一份数据。

#### Scenario: 打开第二个标签页
- **WHEN** 用户在第二个标签页打开同一应用
- **THEN** 第二个标签页显示提示，第一个标签页正常工作

### Requirement: 备份与导入兼容
SAHPool 引擎下，导出备份 SHALL 产出与 P0 相同的 zip 格式，导入 SHALL 接受 zip 和 `.db` 两种文件。

#### Scenario: 跨引擎还原
- **WHEN** 用户把 Electron 版导出的备份导入到浏览器 SAHPool 版
- **THEN** 数据和附件完整恢复
