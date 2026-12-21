## ADDED Requirements

### Requirement: 记录版本号
`sys_object_data` SHALL 有 `version INTEGER NOT NULL DEFAULT 1` 列，升级时已有记录的版本号为 1。每次更新主记录时 MUST 在同一条 `UPDATE` 中执行 `version = version + 1`，条件为 `id = ? AND version = ?`。明细行随主记录整体替换，版本号以主记录为准。触发器修改目标记录时 MUST 同样递增目标记录的版本号。

#### Scenario: 正常保存
- **WHEN** 用户打开版本号为 3 的记录并保存
- **THEN** 保存成功，版本号变为 4

### Requirement: 并发冲突提示
`updateRecord` 的 `UPDATE` 影响行数为 0 且记录仍存在时，系统 SHALL 回滚事务，提示“该记录已被他人修改，请刷新后重新编辑”，保留用户在表单中的输入，并提供“查看最新内容”按钮。记录已被删除时 MUST 提示“该记录已被删除”。

#### Scenario: 两人编辑同一条记录
- **WHEN** 店员 A 和 B 同时打开同一张工单，A 先保存，B 随后保存
- **THEN** B 看到冲突提示，A 的修改不被覆盖

### Requirement: 删除与反审核的版本检查
批量删除和反审核 SHALL 同样携带打开时的版本号，版本不一致时拒绝执行并提示冲突。

#### Scenario: 删除已被修改的记录
- **WHEN** 用户在列表中勾选一条记录，删除前该记录已被他人修改
- **THEN** 删除被拒绝，提示刷新列表
