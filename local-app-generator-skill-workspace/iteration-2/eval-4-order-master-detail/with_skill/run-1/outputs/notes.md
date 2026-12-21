# 订单管理系统（主从模型，浏览器版）

## 设计
- 模式：browser（用户只要浏览器版）。
- `product` 产品档案：产品名称 name、产品编码 code、单价 price、库存 stock。
- `order` 销售订单（main）：订单号、客户、下单日期、订单总金额。总金额由 `rules` 的 `sum` 汇总明细 `subtotal`，自动只读。
- `order_item` 订单明细（detail，parent_key=order）：产品（reference → product，`cascade_fields` 把 price 带入 unit_price）、数量、单价、小计（formula `quantity * unit_price`）。
- 示例数据：ORD001 / 张三 / 2024-01-15，明细为手机 1×5000、蓝牙耳机 2×200，总金额应为 5400。

## 假设
- 需求只列了两个对象，所以“客户”用文本字段，没有建客户档案对象。
- 明细在新增/编辑弹窗内联编辑、列表只显示主信息、详情页显示明细，这些是 skill 对 detail 对象的内置行为，spec 无需额外配置。

## 问题
- 本次会话的 Bash 工具被权限系统拦截（auto mode 安全检查不可用），无法运行 `node scripts/scaffold.js`，所以 `outputs/app/` 没有生成，spec 也没经过 scaffold 校验。
- 补跑命令（在 skill 目录下执行）：
  `node scripts/scaffold.js <outputs>/spec.json <outputs>/app browser`
