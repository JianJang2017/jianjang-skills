## Why

生成的应用目前能记账，但跑不通业务流程：销售出库无法自动扣库存，已审核或已关闭的单据仍能被随意修改，没有单据打印，也没有统计视图。列表的筛选和分页在 JS 内存里完成，单个对象超过 1 万条就明显变慢。这几项是《优化改造方案.md》中的 P1，目标是让进销存、工单类应用达到可交付给小微企业日常使用的水平。本变更依赖 P0（`local-app-p0-sustainable-iteration`）提供的 `insertRecord/updateRecord` 统一保存路径和 spec 增量迁移。

## What Changes

- 新增用户角色：`sys_user.role` 取 `admin` / `user`。升级后已有用户全部为 `admin`，保持现有行为。对象模型管理、菜单配置、用户管理、系统设置、spec 迁移和反审核只对管理员开放。
- 新增跨对象数值触发器：对象上声明 `triggers`，主记录保存、修改、删除时，按明细行（或主记录本身）增减关联对象的数值字段，在同一事务内回滚差值；可配置不允许结果为负。
- 新增状态锁：对象上声明 `lock_when`，记录满足条件后禁止编辑和删除（界面和保存逻辑都拦截），只有管理员可执行“反审核”，并写审计日志。
- 新增单据打印：对象上声明 `print`，提供 A4 单据和 80mm 热敏小票两种预设，使用浏览器原生打印。
- 新增声明式统计看板：spec 顶层 `dashboard` 节点定义指标卡、折线图、饼图，作为登录后首页；图表用自写的 SVG 渲染，不引入图表库。
- 列表查询下推到 SQLite：关键字搜索、下拉/开关筛选、排序、分页和计数改用 `json_extract` SQL 执行；字段可声明 `indexed: true`，生成 JSON 表达式索引。
- spec 校验（`model.js`）和增量迁移支持上述新配置项。

## Capabilities

### New Capabilities

- `user-roles`: 管理员 / 普通用户两种角色及内置页面权限。
- `cross-object-trigger`: 声明式跨对象数值增减，含差值回滚和负数保护。
- `record-state-lock`: 按字段值锁定记录，以及管理员反审核。
- `document-print`: A4 单据和 80mm 小票打印预设。
- `dashboard`: 声明式指标卡和统计图表首页。
- `query-pushdown`: 列表筛选、搜索、分页下推到 SQLite JSON1，以及表达式索引。

### Modified Capabilities

（`openspec/specs/` 下目前没有已有 spec。P0 的 `spec-migration` 归档后，本变更新增的配置项只是被现有迁移规则当作“规则/属性修改”处理，不改变其需求。）

## Impact

- 代码：`assets/template/js/model.js`（新配置项的规范化与校验）、`schema.js`（迁移 v3：`sys_user.role`；表达式索引同步）、`crud-engine.js`（查询构建、触发器、锁、打印入口）、`auth.js`、`users.js`、`menu.js`、`main.js`；新增 `js/trigger.js`、`js/query.js`、`js/print.js`、`js/dashboard.js`、`js/chart.js`，以及 `css/style.css` 中的 `@media print` 样式。
- spec 格式：对象新增 `triggers`、`lock_when`、`print`，字段新增 `indexed`，顶层新增 `dashboard`。均为可选，旧 spec 不受影响。
- 文档与示例：`SKILL.md` 的 spec 属性一览、`assets/spec-master-detail-example.json`（加入扣库存与锁定示例）、`assets/spec-ticket-example.json`（加入看板与打印示例）。
- 测试：`tests/unit.test.js`、`tests/e2e.js`、`evals/evals.json`。
