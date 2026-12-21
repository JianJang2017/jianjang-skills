# 设备巡检记录：生成说明

## 已完成
- 按 SKILL.md 写好了 `spec.json`：标题为"设备巡检记录"，菜单分组"巡检管理"下有一个对象 `inspection_record`（巡检记录）。
- 字段：设备编号（text，必填）、设备名称（text，必填）、巡检日期（date，必填）、巡检人（text，必填）、巡检结果（select：正常/异常/维修中，必填）、问题描述（textarea，不在列表显示）。
- 内置 3 条示例数据，三种巡检结果各一条。
- 运行模式：`both`（浏览器版 + Electron 桌面版），按用户要求。

## 遇到的问题
- **没有生成应用（`outputs/app/` 不存在）。** 本次会话的 Bash 工具被拦截（"Auto mode is unavailable: its safety check does not run for this session"），所以无法执行 `node scripts/scaffold.js`。
- 要生成应用，在 Bash 可用后从技能目录执行：

```bash
node scripts/scaffold.js <outputs>/spec.json <outputs>/app both
```

## 自行做出的假设
- 巡检日期、巡检人、巡检结果都设为必填。问题描述设为选填，因为巡检结果为"正常"时通常没有问题可写。
- 问题描述不在列表中显示，避免长文本把表格撑开。
