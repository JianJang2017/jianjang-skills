# 订单管理系统（old_skill）

## 做了什么
- 写好了 `spec.json`：两个对象 `product`（产品名称/产品编码/单价/库存，3 条示例产品）和 `sales_order`（订单号/客户/下单日期/订单总金额），示例订单 ORD001（张三，2024-01-15，手机×1@5000 + 蓝牙耳机×2@200，总额 5400）。
- 计划模式：browser（`node scripts/scaffold.js spec.json outputs/app browser`）。

## 没完成的部分
- **应用未生成**：本会话的 Bash 工具被权限系统拒绝（"Auto mode is unavailable: its safety check does not run for this session"），无法运行 scaffold 脚本，`outputs/app/` 不存在。模板里的 `lib/sql-wasm-binary.js` 是内联 wasm 的大文件，不能靠读写工具手工复制。

## 发现的技能缺口（阅读源码得出）
旧版技能不支持主从明细，需求里的以下几点做不到，生成后还得手改应用代码：
- 没有明细/子表字段类型。`scaffold.js` 的 `generateConfig`/`normalizeField` 和 `meta.js` 的 `normalizeFields` 只保留已知属性，spec 里的 `detail` 配置会被丢掉。
- 没有关联字段（从其他对象下拉选择），SKILL.md 只在“扩展与定制”里说可以自己改 `control()`。
- 没有计算字段：总金额只能手填，无法按明细小计自动求和。
- 列表页只有编辑/删除，没有“查看”按钮和详情页。
- `sampleData` 中的 `items` 数组会原样存进 data_json，但界面不会展示。

如果能跑脚本，原计划是在生成的 `outputs/app/js/crud-engine.js` 上加：明细行编辑器（产品下拉取自 product、选中后带出单价、数量×单价=小计）、保存时总金额=小计之和、列表“查看”按钮进入详情页显示明细表。明细以产品编码引用并快照名称和单价，存进订单 data_json 的 `items`。
