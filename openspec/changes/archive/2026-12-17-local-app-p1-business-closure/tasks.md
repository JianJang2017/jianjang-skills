## 1. 前置检查

- [x] 1.1 确认 P0 变更 `local-app-p0-sustainable-iteration` 已完成：`insertRecord/updateRecord` 是唯一保存路径，spec 增量迁移可用

## 2. 用户角色

- [x] 2.1 `schema.js` 追加迁移 v3：`sys_user.role TEXT DEFAULT 'admin'`
- [x] 2.2 `auth.js` 首个账号为 `admin`，`App.Auth.current()` 返回 `role`，新增 `isAdmin()`
- [x] 2.3 `users.js` 支持设置角色，新建用户默认 `user`；禁用或降级最后一个启用的管理员时拒绝
- [x] 2.4 `menu.js` 和 `main.js` 路由按角色隐藏、拦截内置管理页；普通用户的操作日志只显示自己的记录
- [x] 2.5 P0 的迁移预览、备份还原、附件清理加上管理员检查

## 3. 查询下推

- [x] 3.1 新建 `js/query.js`（UMD）：`buildListQuery()` 生成数据查询和计数查询，覆盖筛选、关键字（含关联字段 EXISTS 子查询、LIKE 转义）、排序、分页
- [x] 3.2 `crud-engine.js` 列表页改为按页查询；`loadRefs()` 改为只加载当前页用到的关联 id
- [x] 3.3 列表列头支持点击排序（数字按数值）
- [x] 3.4 “全选全部结果”、批量删除、CSV 导出改为基于同一查询条件，CSV 每批读取 1000 条
- [x] 3.5 `model.js` 支持字段 `indexed`；`schema.js` 新增 `syncIndexes()`，在启动、迁移、对象模型保存后调用
- [x] 3.6 编写性能脚本：生成 10 万条工单数据，测量带索引筛选首页耗时 ≤ 500 ms

## 4. 状态锁

- [x] 4.1 `model.js` 规范化并校验 `lock_when`（单字段、下拉或开关、值在选项内），新增纯函数 `isLocked()`
- [x] 4.2 `updateRecord`、`removeMany` 以数据库旧值判断锁定并拒绝；批量删除列出被锁定的记录
- [x] 4.3 列表和详情显示”已锁定”标记，隐藏编辑/删除按钮，锁定记录的明细只读
- [x] 4.4 实现 `unlockRecord()` 和管理员”反审核”对话框（选择非锁定状态、填写必填原因），记录 `unlock` 日志

## 5. 跨对象触发器

- [x] 5.1 `model.js` 规范化并校验 `triggers`（`source`、`ref_field`、`value_field`、`target_field`、`op`、`allow_negative`、`when`）
- [x] 5.2 新建 `js/trigger.js`（UMD）：纯函数 `contributions()` 和 `diffContributions()`
- [x] 5.3 在 `insertRecord`、`updateRecord`、`removeMany`、`unlockRecord` 的事务内应用差值：按目标记录聚合、`round2`、重算目标公式、负数检查、跳过已删除的目标，并写 `trigger` 日志
- [x] 5.4 示例数据写入时跳过触发器；导入经 `insertRecord` 执行触发器
- [x] 5.5 `meta.js` 保存对象模型时，禁止删除或改类型被触发器引用的字段
- [x] 5.6 `log.js` 的 `TYPES` 增加 `trigger`、`unlock`

## 6. 单据打印

- [x] 6.1 `model.js` 规范化并校验 `print`（`presets`、`title`、`header_fields`、`detail`、`footer`）
- [x] 6.2 新建 `js/print.js`：渲染 A4 单据和 80mm 小票，关联字段输出显示值，合计行取汇总规则目标字段
- [x] 6.3 `style.css` 增加 `@media print`、`@page` 规则，打印时隐藏界面、保留水印，明细表头跨页重复，批量打印时分页
- [x] 6.4 详情页和列表批量操作增加打印入口（只对配置了 `print` 的对象显示）

## 7. 统计看板

- [x] 7.1 `model.js` 规范化并校验 `dashboard`（cards、charts、agg、period、x、range、group_by、where）
- [x] 7.2 新建 `js/dashboard.js`：纯函数 `buildAggQuery()`，周期起点做本地时区到 UTC 的换算，月份/日期缺失补 0，关联分组查显示值，饼图超过 8 组合并为”其他”
- [x] 7.3 新建 `js/chart.js`：SVG 折线图、饼图、柱状图，悬停提示、主题色、空数据提示
- [x] 7.4 配置了看板的应用把”统计看板”放在菜单首位并作为登录后首页，提供刷新按钮

## 8. 测试、示例与文档

- [x] 8.1 `tests/unit.test.js` 增加：新配置项校验（合法与各类非法）、`isLocked`、`contributions` 的新增/修改/删除/`when` 切换、`buildListQuery` 与旧内存过滤结果对比、`buildAggQuery`
- [x] 8.2 `tests/e2e.js` 增加：开单扣库存→改单→删单库存恢复、库存不足被拒、锁定后不可编辑与反审核、普通用户看不到管理页、打印预览 DOM 结构、看板渲染
- [x] 8.3 更新 `assets/spec-master-detail-example.json`（扣库存触发器、`lock_when`、`print`）和 `assets/spec-ticket-example.json`（看板、`indexed`、打印）
- [x] 8.4 更新 `SKILL.md` 的 spec 属性一览与收集需求步骤（何时建议配置触发器、锁、打印、看板），以及 `README.md`、`QUICKSTART.md`
- [x] 8.5 `evals/evals.json` 增加”进销存自动扣库存”和”工单看板 + 派工单打印”两个评估用例
- [x] 8.6 运行 `npm test` 和 `npm run test:e2e` 并全部通过
