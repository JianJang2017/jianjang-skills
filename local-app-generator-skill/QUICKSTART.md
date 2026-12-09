# 快速上手指南

## 5 分钟创建你的第一个本地应用

### 1️⃣ 创建配置文件

新建 `my-spec.json`：

```json
{
  "title": "我的待办事项",
  "objects": [
    {
      "object_key": "task",
      "object_name": "任务",
      "fields": [
        { "field_key": "title", "label": "标题", "type": "text", "required": true, "show_table": true },
        { "field_key": "priority", "label": "优先级", "type": "select", "options": ["低", "中", "高"], "show_table": true },
        { "field_key": "due_date", "label": "截止日期", "type": "date", "show_table": true },
        { "field_key": "completed", "label": "已完成", "type": "switch", "show_table": true },
        { "field_key": "notes", "label": "备注", "type": "textarea", "show_table": false }
      ],
      "menu": { "name": "任务列表", "icon": "star" },
      "sampleData": [
        { "title": "完成项目文档", "priority": "高", "due_date": "2024-12-31", "completed": false, "notes": "" }
      ]
    }
  ]
}
```

### 2️⃣ 生成应用

```bash
./scripts/scaffold my-spec.json my-todo-app both
# Windows：scripts\scaffold.cmd my-spec.json my-todo-app both
```

### 3️⃣ 运行浏览器版

```bash
cd my-todo-app
./serve          # macOS / Linux
# Windows：双击 serve.cmd，或执行 serve.cmd
```

打开浏览器访问 http://127.0.0.1:8000

### 4️⃣ 首次使用

1. 页面会提示"首次使用，请设置管理员账号和密码"
2. 输入用户名（默认 `admin`）、昵称、密码（至少6位）
3. 点击"创建并登录"

### 5️⃣ 开始使用

- **左侧菜单**：点击"任务列表"查看示例数据
- **新增任务**：点击右上角"新增"按钮
- **编辑/删除**：点击每行的操作按钮
- **搜索**：输入关键字，点击"查询"
- **过滤**：选择优先级或已完成状态
- **导出**：点击"导出 CSV"
- **备份**：左侧菜单 → 系统设置 → 导出数据库

## 更多功能

### 添加新对象

在 `my-spec.json` 的 `objects` 数组中添加：

```json
{
  "object_key": "note",
  "object_name": "笔记",
  "fields": [
    { "field_key": "title", "label": "标题", "type": "text", "required": true },
    { "field_key": "content", "label": "内容", "type": "textarea" }
  ]
}
```

重新运行 `./scripts/scaffold my-spec.json my-todo-app both` 覆盖生成。

注意：spec 里的对象、菜单和示例数据只在**首次建库**时写入。已经在用的应用重新生成后，库里不会自动出现新对象，有两种做法：

- 数据还不重要：清除浏览器站点数据（Electron 版删除数据目录下的 `local_app.db`），重新打开后按新 spec 初始化
- 要保留数据：登录后在“对象模型管理”里新增对象，在“菜单配置”里挂菜单

### 菜单分组

```json
{
  "title": "项目管理",
  "menuGroups": [
    { "key": "tasks", "name": "任务", "icon": "star", "sort": 10 },
    { "key": "docs", "name": "文档", "icon": "book", "sort": 20 }
  ],
  "objects": [
    {
      "object_key": "task",
      "object_name": "任务",
      "fields": [...],
      "menu": { "group": "tasks", "name": "任务列表" }
    }
  ]
}
```

### Electron 桌面版

```bash
cd my-todo-app/electron
npm install
npm start
```

数据保存在本地：

- Windows：`%APPDATA%\my-todo-app\`
- macOS：`~/Library/Application Support/my-todo-app/`
- Linux：`~/.config/my-todo-app/`

打包安装程序：`npm run dist:win` / `dist:mac` / `dist:linux`（在对应系统上执行）

**国内网络加速**（Electron 下载可能超时）：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
cd electron
npm install
npm run dist:mac
```

## 常见问题

**Q: 如何修改应用标题？**  
A: 登录后，左侧菜单 → 系统设置 → 修改应用标题

**Q: 如何添加新字段？**  
A: 登录后，左侧菜单 → 对象模型管理 → 编辑对应对象 → 添加字段

**Q: 如何备份数据？**  
A: 系统设置 → 导出数据库（下载 .db 文件）

**Q: 如何导入备份？**  
A: 系统设置 → 导入恢复（选择 .db 文件，会覆盖当前数据）

**Q: 忘记密码怎么办？**  
A: 浏览器版清除浏览器数据，Electron 版删除数据目录下的 .db 文件

## 下一步

- 查看 [SKILL.md](SKILL.md) 了解完整功能
- 参考 [assets/spec-example.json](assets/spec-example.json) 看更复杂的配置
- 订单、进销存这类“一单多行”的业务，参考 [assets/spec-master-detail-example.json](assets/spec-master-detail-example.json)（明细对象 + 关联带出 + 公式 + 汇总）
- 工单、报修这类“主记录 + 跟进记录”的业务，参考 [assets/spec-ticket-example.json](assets/spec-ticket-example.json)（明细可以为空，自动统计跟进次数和累计耗时）
- 修改生成的源码进行深度定制

祝使用愉快！🎉
