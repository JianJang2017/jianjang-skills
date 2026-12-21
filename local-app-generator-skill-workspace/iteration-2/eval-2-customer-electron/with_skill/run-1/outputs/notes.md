# 客户管理系统（Electron 模式）

## 构建内容
- spec.json：单个业务对象 `customer`（客户档案），挂在菜单分组“客户关系”下。
- 字段：客户姓名（text，必填）、公司（text）、联系电话（text，必填）、邮箱（text）、客户等级（select：普通/VIP/钻石，必填）、是否活跃（switch）。
- 3 条示例数据，三个等级各一条，活跃状态有开有关。
- 目标模式：`electron`（仅 Electron 桌面版）。

## 假设
- 电话和邮箱用 `text` 类型，因为 skill 没有专门的 phone/email 类型。
- 必填项定为姓名、电话、等级。

## 问题
- 应用没有生成。本次会话的 Bash 被拦截（"Auto mode is unavailable: its safety check does not run for this session"），所以没法执行
  `node scripts/scaffold.js spec.json outputs/app electron`，`outputs/app/` 不存在。
- 要生成应用，请在 skill 目录下运行：
  `node scripts/scaffold.js <outputs>/spec.json <outputs>/app electron`
