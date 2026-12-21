## ADDED Requirements

### Requirement: 启动时识别 spec 变更
系统 SHALL 在每次启动且数据库已存在时，对比 `app.config.js`（新 spec）、`sys_setting.applied_spec_json`（上次已应用的 spec）和 `sys_object_meta`（当前元数据），生成变更集。变更类型 MUST 至少包括：新增对象、新增字段、修改字段属性（名称、选项、必填、列表显示、宽度、只读）、删除字段、字段类型变更、新增或修改规则、修改对象名称/描述/显示字段、新增菜单分组。新 spec 与已应用快照相同时 MUST 不提示任何变更。

#### Scenario: 新增字段
- **WHEN** 用户让 AI 给“工单”对象加一个“优先级”下拉字段并重新生成应用
- **THEN** 启动后系统提示 1 项变更“工单 新增字段 优先级”

#### Scenario: 无变更
- **WHEN** 用户只是重新生成了应用，spec 未改动
- **THEN** 启动后不出现迁移提示

### Requirement: 变更预览与确认
系统 SHALL 在执行迁移前展示变更清单，每项标明“将执行 / 已阻止 / 冲突保留当前值”及原因，用户确认后才执行。用户取消时 MUST 不修改元数据，下次启动再次提示。

#### Scenario: 用户取消迁移
- **WHEN** 用户在变更预览中点击取消
- **THEN** 元数据保持不变，应用按当前元数据正常运行

### Requirement: 安全合并策略
系统 SHALL 按以下规则合并：新增对象和字段直接写入元数据；删除字段 MUST 在字段定义上标记 `deprecated: true`，表单和列表不再显示，历史 `data_json` 保留；新 spec 重新出现被软隐藏的字段时 MUST 取消 `deprecated`；字段类型变更 MUST 只允许兼容转换（`text`↔`textarea`、`select`→`text`、`number`→`text`），其他类型变更阻止执行；新增的必填字段 MUST 不对已有记录追溯校验；新增对象的 `sampleData` MUST 不写入已有数据库。

#### Scenario: 删除字段
- **WHEN** 新 spec 去掉了“备注”字段
- **THEN** “备注”在界面中隐藏，已有记录的备注内容仍在 `data_json` 中

#### Scenario: 不兼容的类型变更
- **WHEN** 新 spec 把“数量”从 `number` 改成 `date`
- **THEN** 该项被标为已阻止，原因为类型不兼容，其他变更正常执行

### Requirement: 界面修改与 spec 修改冲突
当某个字段属性在“对象模型管理”中被手工改过（当前元数据与已应用快照不同），且新 spec 也改了同一属性时，系统 SHALL 保留当前元数据的值并在预览中标为冲突。只有一方修改时 MUST 采用修改的一方。

#### Scenario: 双方都改了选项
- **WHEN** 管理员在界面里给“状态”加了选项“挂起”，新 spec 同时把选项改成“待处理/处理中/已完成/已关闭”
- **THEN** 状态选项保留界面中的值，预览中显示该冲突

### Requirement: 迁移前备份与还原
系统 SHALL 在执行迁移前自动备份数据库：浏览器版存到 OPFS（或 IndexedDB）的 `backups/pre-migrate-<时间戳>.db`，Electron 版存到数据目录 `backups/`。系统 MUST 至少保留最近 5 份迁移前备份。系统设置页 SHALL 列出这些备份并支持一键还原。迁移任一步骤失败时 MUST 整体回滚，元数据和快照保持迁移前状态。

#### Scenario: 还原迁移前备份
- **WHEN** AI 改错了配置，管理员在系统设置中选择最近一份迁移前备份并还原
- **THEN** 元数据和业务数据恢复到迁移前，页面刷新

#### Scenario: 迁移失败回滚
- **WHEN** 迁移执行到一半抛出异常
- **THEN** 事务回滚，`applied_spec_json` 不更新，用户看到失败原因

### Requirement: 迁移记录
每次执行的迁移 SHALL 写入操作日志，类型为 `migrate`，内容包含变更清单和备份文件名。

#### Scenario: 查看迁移日志
- **WHEN** 管理员在操作日志中筛选类型“迁移”
- **THEN** 能看到每次迁移的时间、执行人和变更明细
