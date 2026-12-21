## Context

本变更建立在 P0（`local-app-p0-sustainable-iteration`）之上，依赖它提供的三样东西：

- `crud-engine.js` 中统一的 `insertRecord/updateRecord/removeMany` 保存路径，表单和导入都走这里。
- spec 增量迁移：新增的 `triggers`、`lock_when`、`print`、`indexed`、`dashboard` 配置项通过迁移进入已有应用。
- `App.Files` 附件抽象：打印时跳过附件字段，不涉及附件读写。

现有代码事实：

- 列表页 `renderPage()` 先 `listRecords()` 读出对象全部记录，再在 `applyFilter()` 中用 `display()` 文本比较完成筛选和搜索，然后用 `slice` 分页。关联字段的显示值来自 `loadRefs()` 预加载的目标对象记录。
- 汇总规则 `rules`（`sum`/`count`）只在主从之间计算，由 `Model.applyRules` 在保存前完成。
- `sys_user` 没有角色列，`auth.js` 在浏览器端校验 PBKDF2 密码。
- 内置的 sql.js 为 SQLite 3.54.1，已验证支持 `json_extract`，部分表达式索引能被查询计划使用（`SEARCH ... USING INDEX (<expr>=?)`）。

## Goals / Non-Goals

**Goals:**

- 进销存场景跑通“开单扣库存、改单回滚差值、删单恢复”。
- 终态单据不可篡改，例外操作只有管理员能做，并留有审计记录。
- 打印、看板无需额外插件或网络依赖。
- 单对象 10 万条记录时，列表筛选和翻页在 500 ms 内返回。

**Non-Goals:**

- 不做通用工作流引擎（审批流、多级状态机、按条件流转）。
- 不做可视化打印模板设计器，只提供两种预设和字段选择。
- 不做自定义报表或任意 SQL 查询界面。
- 不做字段级、对象级的细粒度权限，只有两种角色。
- 触发器不支持链式触发（目标记录变化不会再触发目标对象自己的触发器）。

## Decisions

### D1. 角色只做两级，并用它收紧系统管理入口

迁移 v3：`ALTER TABLE sys_user ADD COLUMN role TEXT DEFAULT 'admin'`。旧用户全部为 `admin`，与升级前的行为一致；新建用户时界面默认选 `user`。`App.Auth.current()` 返回 `role`，`menu.js` 按角色过滤 `BUILTIN_PAGES`，`main.js` 路由层再检查一次。P0 的迁移预览、备份还原、附件清理都加上 `isAdmin()` 判断。

在纯浏览器单机模式下，权限只是界面约束，懂开发者工具的人能绕过，因为数据库就在本机。这一点写进文档。P2 的局域网版会在服务端执行权限检查。

### D2. 触发器按“贡献差值”计算，放在保存事务里

新建 `js/trigger.js`，核心是纯函数 `contributions(obj, mainData, detailsMap) → Map<targetRecordId, Map<targetField, number>>`。保存时：

1. 读出数据库中的旧主记录和旧明细，计算 `before`；用新数据计算 `after`。新增时 `before` 为空，删除时 `after` 为空。
2. 对每个目标记录，计算差值 `after - before`（`op` 为 `subtract` 时取负），差值为 0 的跳过。
3. 在同一个 `App.DB.tx()` 内读取目标记录、加上差值、`round2`、按需检查非负，然后写回并记 `trigger` 日志。

另一个方案是“先整体撤销旧单据，再整体应用新单据”。它的结果相同，但会对每个目标记录写两次，日志里也会多出无意义的中间状态，因此放弃。

`contributions` 是纯函数，放在 UMD 模块里，用 Node 测试覆盖新增、修改、删除和 `when` 切换四种情况。

目标对象的公式字段依赖 `target_field` 时，写回前对目标记录重新执行 `computeFormulas`。目标记录被锁定时（D3）仍允许触发器修改，因为库存这类目标通常是档案而非单据，锁定只限制人工编辑。

### D3. 锁定检查放在保存层，以数据库现值为准

`Model.isLocked(obj, data)` 为纯函数。`updateRecord` 先读数据库中的旧记录，旧记录已锁定就直接拒绝，即使用户提交的新数据改了状态也一样，这样就不能靠“把状态改掉再保存”绕过锁定。`removeMany` 批量检查。反审核走独立函数 `unlockRecord(meta, id, newValue, reason)`：只写 `lock_when` 字段，执行触发器（`when` 条件可能因此变化），记录 `unlock` 日志。

### D4. 列表查询构建器 `js/query.js`

纯函数 `buildListQuery(meta, { filters, keyword, sort, page, size }, refMetas) → { sql, params, countSql, countParams }`，Node 可测试。规则：

- 基础条件：`object_key = ? AND parent_id IS NULL`。
- 字段路径：`json_extract(d.data_json, '$.' || <field_key>)`。`field_key` 必须先通过 `KEY_RE`，然后以字面量拼入路径，这样才能命中表达式索引（索引表达式必须完全一致，参数化的路径不会命中）。其他所有值一律参数绑定。
- 关键字：对每个可搜索字段生成 `LIKE ? ESCAPE '\'`（转义 `%`、`_`），用 OR 连接；关联字段生成 `EXISTS (SELECT 1 FROM sys_object_data r WHERE r.id = json_extract(d.data_json,'$.<f>') AND r.object_key = ? AND json_extract(r.data_json,'$.<display>') LIKE ? ESCAPE '\')`。`LIKE` 对 ASCII 不区分大小写，中文不受影响，与原 `toLowerCase()` 行为一致。
- 开关：`json_extract` 对 JSON `true` 返回 1，按 `= 1` / `IS NOT 1` 比较。
- 数字排序用 `CAST(... AS REAL)`，其余按文本，日期为 `YYYY-MM-DD` 字符串，可直接比较。

关联字段的显示值仍由 `loadRefs()` 提供，但改为只加载当前页用到的目标 id，不再预加载整个目标对象。

“全选全部结果”和批量操作改为调用同一查询的 `SELECT id` 版本。

### D5. 表达式索引随元数据同步

`schema.js` 新增 `syncIndexes()`：读取 `sqlite_master` 中 `idx_od_` 开头的索引，与元数据中 `indexed: true` 的字段对比，执行 `CREATE INDEX IF NOT EXISTS` 或 `DROP INDEX`。在启动、spec 迁移和对象模型保存之后调用。`object_key`、`field_key` 都已通过 `KEY_RE` 校验，可以安全拼入 DDL。

### D6. 打印使用同文档隐藏容器 + `@media print`

新建 `js/print.js`：把单据 HTML 渲染进 `<div id="print-root">`，给 `body` 加上 `printing-a4` 或 `printing-receipt` 类，调用 `window.print()`，在 `afterprint` 事件中清理。`style.css` 中 `@media print` 隐藏 `#app`，只显示 `#print-root`，用 `@page { size: A4; margin: 12mm }` 或 `@page { size: 80mm auto; margin: 4mm }`。明细表使用 `<thead>`，表头在跨页时由浏览器自动重复。

另一个方案是打开新窗口打印。它在 Electron 中需要额外的窗口权限，还可能被浏览器的弹窗拦截挡住，因此放弃。

### D7. 看板：SQL 聚合 + 自写 SVG 图表

只需要折线、饼图、柱状三种图表，自写 `js/chart.js`（约 200 行 SVG）比引入 Chart.js/ECharts（200 KB 以上）更符合零依赖和体积小的目标，也能直接复用现有主题的 CSS 变量。聚合 SQL 由 `js/dashboard.js` 中的纯函数 `buildAggQuery(card|chart, meta)` 生成：

- `count` → `COUNT(*)`，`sum/avg` → `SUM/AVG(CAST(json_extract(...) AS REAL))`。
- `period` 转换为 `created_at >= ?` 参数。`created_at` 是 UTC 的 `CURRENT_TIMESTAMP`，比较前先把本地时区的周期起点换算为 UTC。
- `x: created_at:month` → `strftime('%Y-%m', created_at, 'localtime')` 分组，缺失的月份补 0。
- `group_by` 关联字段时，先按 id 分组，再查询显示值。

### D8. spec 校验与迁移

`normalizeObject` 增加 `triggers`、`lock_when`、`print` 的规范化，`normalizeField` 增加 `indexed`，`normalizeConfig` 增加 `dashboard`。校验逻辑全部加在 `checkObject` / `checkModel` 中，`scaffold.js` 自动复用。P0 的 `diffSpec` 把这些新属性当作对象级属性比较，不需要额外的合并规则。

## Risks / Trade-offs

- [触发器在大单据上较慢：每行明细对应一次目标记录读写] → 按目标记录聚合差值后再写，一张单据对同一商品只写一次；sql.js 在事务提交时才落盘一次。
- [管理员在对象模型管理中把触发器目标字段删掉或改类型] → `meta.js` 保存时跑完整的 `checkModel`，被引用的字段不能删除或改类型。
- [人工直接编辑商品库存与触发器扣减混用，账目对不上] → 文档建议给 `target_field` 设 `readonly: true`；`trigger` 日志可追溯每次变化。
- [查询下推后，关键字搜索对数字的匹配从“显示文本”变为“JSON 原值”] → 数字字段按 `CAST(... AS TEXT) LIKE ?` 比较，日期按字符串比较，与原显示一致；单元测试用相同数据对比新旧结果。
- [浏览器单机模式下角色可被绕过] → 写入文档；P2 局域网版在服务端执行权限检查。
- [热敏打印机驱动对 `@page size` 支持不一] → 文档说明需在打印对话框选择 80mm 纸张，并提供“边距：无”的建议设置。

## Migration Plan

1. 先完成 P0 并合入。
2. 系统表迁移 v3 增加 `role` 列，已有用户全部为管理员，行为不变。
3. 新配置项都是可选的。旧应用重新生成后，只是列表改为 SQL 分页，其余功能需要在 spec 中声明后才出现。
4. 回滚：新增的列和索引不影响旧代码读取；退回旧版本后 `role` 列会被忽略。

## Open Questions

- 是否需要“编号规则”（如 `XS20261215001`），让打印出的单据有业务编号。本变更暂用记录 id，可在后续变更中加入自动编号字段类型。
- 看板是否需要按用户（“我的工单”）过滤。本变更不做，`where` 只支持固定值。
