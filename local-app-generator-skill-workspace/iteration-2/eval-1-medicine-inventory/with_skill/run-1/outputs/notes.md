# 药品库存管理系统：生成说明

## 已完成的部分
- 按 local-app-generator-skill 的 SKILL.md 写好了 `spec.json`，包含 3 个主对象：
  - `medicine` 药品信息：药品名称、规格、批号、有效期（date）、库存数量、单价、备注
  - `stock_in` 入库记录：引用药品（reference，选择后自动带出规格、批号、单价），入库数量，金额（公式 `quantity * unit_price`），入库日期，供应商，经办人
  - `stock_out` 出库记录：结构与入库记录相同，另有出库类型（销售/领用/报损/退货）
- 菜单分为两个分组：「药品管理」和「出入库管理」。spec 中包含示例数据。
- 首次登录设置管理员密码不需要写进 spec，模板本身就有（sys_user 为空时显示初始化界面）。
- 计划使用的模式：`both`（默认，同时生成浏览器版和 Electron 版）。

## 遇到的问题
- **应用没有生成。** 本会话中 Bash 被权限系统拦截（"Auto mode is unavailable: its safety check does not run for this session"），
  所以 `node scripts/scaffold.js spec.json outputs/app` 没有运行，`outputs/app/` 不存在，spec 也没有经过 scaffold 的校验。
- 要补上这一步，换一种允许 Bash 的权限模式后在技能目录下运行：
  `node scripts/scaffold.js <outputs>/spec.json <outputs>/app both`

## 设计假设与局限
- 入库和出库各自单独记录，不会自动增减 `medicine.stock_qty`。模板的汇总规则只支持主对象从自己的明细汇总，
  不支持跨对象回写库存，所以库存数量需要手动维护。
- 把每个批号当作一条药品记录（药品名称 + 批号），这样有效期可以按批次管理。
