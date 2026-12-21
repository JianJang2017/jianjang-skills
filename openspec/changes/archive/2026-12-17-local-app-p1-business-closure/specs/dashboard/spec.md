## ADDED Requirements

### Requirement: 看板声明
spec 顶层 SHALL 支持可选的 `dashboard: { cards: [...], charts: [...] }`。指标卡字段：`title`、`object`、`agg`（`count`/`sum`/`avg`）、`field`（`sum`/`avg` 时必填，必须是数字字段）、`where`（`{ 字段: [值...] }`）、`period`（`all`/`today`/`this_week`/`this_month`/`this_year`，按 `created_at` 计算，默认 `all`）。图表字段：`title`、`type`（`line`/`pie`/`bar`）、`object`、`agg`、`field`、`where`；`line` 必须带 `x: "created_at:day|month"` 且可带 `range`（最近 N 个周期，默认 12）；`pie`/`bar` 必须带 `group_by`，取值为下拉、开关或关联字段。校验 MUST 拒绝引用不存在的对象或字段、对明细对象做统计以及类型不匹配的配置。

#### Scenario: 合法的工单看板
- **WHEN** 配置本月工单数指标卡、待处理工单数指标卡、按月工单趋势折线图、按状态占比饼图
- **THEN** spec 校验通过

### Requirement: 看板首页
配置了 `dashboard` 的应用 SHALL 在菜单首位显示“统计看板”，并作为登录后的默认页面。未配置时 MUST 保持现有首页行为。看板 SHALL 提供刷新按钮，打开页面时重新计算。

#### Scenario: 登录后进入看板
- **WHEN** 用户登录一个配置了看板的应用
- **THEN** 首先看到看板页，指标卡和图表显示当前数据

### Requirement: 统计计算与渲染
统计 SHALL 在 SQLite 中用 `json_extract` 聚合完成，不把全部记录读到内存。数值结果保留两位小数；关联字段分组 MUST 显示目标记录的显示值；饼图超过 8 个分组时，其余分组合并为“其他”。图表 SHALL 用内置 SVG 渲染，支持亮色/暗色主题，鼠标悬停显示数值，没有数据时显示“暂无数据”。

#### Scenario: 按状态饼图
- **WHEN** 工单有 3 条“待处理”、5 条“处理中”、12 条“已关闭”
- **THEN** 饼图显示 3 个扇区，悬停“已关闭”显示 12（60%）

#### Scenario: 无数据
- **WHEN** 统计对象没有任何记录
- **THEN** 指标卡显示 0，图表区域显示“暂无数据”
