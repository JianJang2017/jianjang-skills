## ADDED Requirements

### Requirement: 触发器声明与校验
主对象 SHALL 支持 `triggers` 数组，每项包含：`source`（`self` 表示主记录本身，或某个明细对象标识）、`ref_field`（来源上的关联字段）、`value_field`（来源上的数值字段）、`target_field`（关联对象上的数值字段）、`op`（`add` 或 `subtract`），可选 `allow_negative`（默认 `true`）和 `when`（`{ 字段: [值...] }`，主记录满足时才生效）。spec 校验 MUST 拒绝以下配置：`ref_field` 不是关联字段；`value_field` 不是数字字段；`target_field` 不是关联对象上的非公式、非汇总目标数字字段；`source` 明细对象的父对象不是当前对象；目标对象就是当前对象。

#### Scenario: 合法的扣库存配置
- **WHEN** 销售单配置 `{ source: "sale_item", ref_field: "product", value_field: "qty", target_field: "stock", op: "subtract" }`
- **THEN** spec 校验通过

#### Scenario: 目标字段是公式字段
- **WHEN** `target_field` 指向一个带公式的字段
- **THEN** scaffold 输出一行中文错误原因并退出

### Requirement: 按差值增减目标字段
系统 SHALL 在保存主记录的同一事务内，计算修改前和修改后的贡献值（按 `ref_field` 指向的目标记录汇总 `value_field`，不满足 `when` 时贡献为 0），并把差值写入目标记录的 `target_field`。新增时修改前贡献为 0，删除时修改后贡献为 0。目标记录的每次变化 MUST 写入操作日志，类型为 `trigger`，并注明来源单据。

#### Scenario: 新增销售单扣库存
- **WHEN** 新增一张销售单，明细为商品 A 数量 3、商品 B 数量 2
- **THEN** 商品 A 库存减 3，商品 B 库存减 2

#### Scenario: 修改明细回滚差值
- **WHEN** 把上述销售单中商品 A 的数量从 3 改为 5，并删掉商品 B 的明细行
- **THEN** 商品 A 库存再减 2，商品 B 库存加回 2

#### Scenario: 删除单据
- **WHEN** 删除这张销售单
- **THEN** 商品 A、B 的库存恢复到开单前

#### Scenario: 状态条件
- **WHEN** 触发器配置 `when: { status: ["已出库"] }`，单据状态从“草稿”改为“已出库”
- **THEN** 此时才扣减库存；改回“草稿”时库存加回

### Requirement: 负数保护与原子性
当 `allow_negative` 为 `false` 且某个目标字段的结果小于 0 时，系统 SHALL 拒绝本次保存，提示具体的目标记录和结果值，整个事务回滚。目标记录不存在（已被删除）时 MUST 跳过该行贡献，并在日志中注明。

#### Scenario: 库存不足
- **WHEN** 商品 A 库存为 2，`allow_negative` 为 `false`，用户提交数量为 3 的销售单
- **THEN** 保存失败，提示“商品 A 的库存将变为 -1”，销售单和库存都不变

### Requirement: 触发器覆盖所有写入路径
表单新增、编辑、批量删除和 Excel 导入 SHALL 都执行触发器。示例数据写入 MUST 不执行触发器。

#### Scenario: 导入销售记录
- **WHEN** 对一个以主记录本身为来源（`source: "self"`）配置了触发器的对象导入 10 行
- **THEN** 每行都按触发器更新目标记录
