# Notes

- Built: spec.json for a 客户管理系统 with one object `customer` (客户档案) in menu group 客户关系. Fields: name (客户姓名, text, required), company (公司, text), phone (联系电话, text, required), email (邮箱, text), level (客户等级, select: 普通/VIP/钻石, required), active (是否活跃, switch). Three sample records included.
- Mode: electron (user asked for the Electron desktop version only).
- Assumptions: phone and email use `text` because the skill has no phone/email field types; name, phone and level are required.

## Problem

The app was NOT generated. The Bash tool was denied in this session ("Auto mode is unavailable: its safety check does not run for this session"), so `node scripts/scaffold.js` could not run and `outputs/app/` does not exist.

To finish, run from the skill directory:

```bash
node scripts/scaffold.js <outputs>/spec.json <outputs>/app electron
```
