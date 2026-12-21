# Local App Generator Skill

[English](README.en.md) | 简体中文

生成纯前端 HTML+JS+SQLite 本地应用，支持浏览器、Electron 和局域网多人协作三种模式。

## 快速开始

### 1. 准备配置文件 spec.json

```json
{
  “title”: “我的管理系统”,
  “objects”: [
    {
      “object_key”: “product”,
      “object_name”: “产品”,
      “fields”: [
        { “field_key”: “name”, “label”: “名称”, “type”: “text”, “required”: true }
      ]
    }
  ]
}
```

### 2. 生成应用

```bash
./scripts/scaffold spec.json my-app both      # macOS / Linux
scripts\scaffold.cmd spec.json my-app both    # Windows
```

### 3. 运行

**单机使用**：
```bash
cd my-app
./serve          # macOS / Linux
serve.cmd        # Windows（也可双击）
# 访问 http://127.0.0.1:8000
```

**局域网多人使用**（需要 Node.js >= 22.13）：
```bash
node serve.js --lan 8000
# 控制台打印局域网地址，如 http://192.168.1.10:8000
# 同网段其他电脑用浏览器访问
```

**Electron 版**：
```bash
cd my-app/electron
npm install
npm start
npm run dist:win     # 打包：Windows / dist:mac / dist:linux

# 国内网络加速（Electron 下载可能超时）
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
npm install
```

数据库文件位置：
- Windows: `%APPDATA%\<app-name>\`
- macOS: `~/Library/Application Support/<app-name>/`
- Linux: `~/.config/<app-name>/`

**跨平台**：生成的应用支持 Windows / macOS / Linux。浏览器版和 Electron 版都只依赖 Node.js，无需 C++ 编译工具。macOS 的 dmg 只能在 macOS 上打，其他平台也建议在目标系统上打包。

## 目录结构

```
local-app-generator-skill/
├── SKILL.md              # 完整文档
├── assets/
│   ├── spec-example.json # 配置示例
│   ├── spec-master-detail-example.json # 主从模型示例（订单 + 明细 + 状态锁 + 触发器 + 打印）
│   ├── spec-ticket-example.json # 工单系统示例（看板 + 锁定 + 打印）
│   ├── spec-file-example.json # 附件字段示例
│   └── template/         # 应用模板
│       ├── js/           # 核心模块（含 formula.js、model.js、query.js、trigger.js 等）
│       ├── css/          # 样式
│       ├── lib/          # sql.js、SheetJS、sqlite-wasm（可选）
│       ├── server/       # 局域网服务端模块
│       ├── mcp-server.js # MCP AI 查询服务
│       ├── index.html
│       └── electron/     # Electron 文件
├── scripts/
│   ├── scaffold / scaffold.cmd
│   ├── scaffold.js       # 生成器脚本
│   ├── serve / serve.cmd
│   └── serve.js          # HTTP 服务器（支持 --lan）
├── tests/
│   ├── unit.test.js      # 单元测试（npm test）
│   ├── lan.test.js       # 局域网服务端测试
│   ├── mcp.test.js       # MCP Server 测试
│   └── e2e.js            # 端到端测试（npm run test:e2e，需要 playwright）
└── evals/
    └── evals.json        # 技能评测用例
```

## 核心功能

- ✅ 元数据驱动 CRUD（定义对象→自动生成UI）
- ✅ 智能标识生成（中文自动转拼音、英文转下划线，可手动修改）
- ✅ 用户角色权限（admin/user 两级，菜单按角色过滤）
- ✅ 动态菜单（多级、拖拽排序）
- ✅ 操作日志（新旧值对比，普通用户只看自己的）
- ✅ 查询下推（SQL 分页、列排序、关键字搜索、表达式索引，10万条记录筛选 < 10ms）
- ✅ 状态锁定（配置 lock_when，满足条件的记录不能编辑/删除，管理员可反审核）
- ✅ 跨对象触发器（保存时自动更新关联对象字段，如销售出库扣库存）
- ✅ 单据打印（A4 / 80mm 小票，无闪屏，支持批量打印，可在对象模型管理中开关）
- ✅ 统计看板（指标卡、折线图、饼图、柱状图）
- ✅ 数据备份（导出/导入 zip 完整备份，含数据库和附件；兼容旧版 .db）
- ✅ 增量迁移：已有数据的应用改 spec 后重新生成，启动时预览变更再执行，删字段只隐藏不丢数据，迁移前自动备份可还原
- ✅ Excel/CSV 导入：`.xlsx` / `.xls` / `.csv` 批量导入历史数据，逐行校验，错误行不导入
- ✅ 字段类型：text / number / date / select / textarea / switch / file / reference
- ✅ 主从模型：明细对象挂在主对象下，弹窗内嵌明细表格编辑，”查看”显示明细
- ✅ 关联字段：从其他对象下拉选择，选中后自动带出字段（如单价）
- ✅ 公式与汇总：数字字段可写公式（如 `quantity * unit_price`），主对象可从明细求和/计数
- ✅ 附件上传下载（file 字段，默认 5MB 上限，支持预览；附件存为独立文件，不进数据库）
- ✅ 搜索过滤 + 分页（10/20/50 条/页、跳页、列排序）
- ✅ CSV 导出
- ✅ 主题切换（蓝色 / 绿色）、侧边栏收缩、全屏
- ✅ 面包屑导航、菜单自动收缩
- ✅ 用户名水印（用户菜单中开关）
- ✅ 局域网协作（`node serve.js --lan`，3-10 人共享数据，Token 鉴权）
- ✅ 乐观锁（编辑冲突时提示用户，不静默覆盖）
- ✅ MCP Server（只读 AI 查询接口，Claude Code / Cursor 可用自然语言查数据）
- ✅ 存储目录信息展示，Electron 支持 `--data-dir` 自定义数据目录

## 使用场景

- 库存管理
- 客户信息
- 设备巡检
- 订单记录
- 小型进销存（门店 3-10 人共用）
- 工单系统（带统计看板）

适合单机或小团队，数据完全本地，无需后端服务器。

## 技术栈

- **浏览器版**：sql.js (SQLite wasm) + OPFS/IndexedDB，可选 SAHPool VFS 增量存储
- **桌面版**：Electron + sql.js (file-backed)
- **局域网版**：node:sqlite (Node.js 22+ 内置) + WAL 模式 + 写锁队列
- **密码安全**：PBKDF2-SHA256 (100k iterations)
- **数据结构**：元数据驱动（所有对象存入 `sys_object_data`，字段值为JSON）

## 配置说明

详见 `SKILL.md` 或 `assets/spec-example.json`。

### 智能标识生成

在 Web 界面创建对象或字段时，标识会根据名称自动生成：

**中文 → 拼音**：
- “水果” → `shui_guo`
- “商品档案” → `shang_pin_dang_an`
- “客户信息” → `ke_hu_xin_xi`

**英文 → 下划线**：
- “product type” → `product_type`
- “Product Name” → `product_name`
- “Customer Info” → `customer_info`

自动生成的标识可以手动修改，修改后不再自动覆盖。

**验证机制**：实时检查格式错误、内置页面冲突、数据库重复标识。

字段类型：
- `text` - 单行文本
- `number` - 数字（支持小数），可配 `formula` 自动计算
- `date` - 日期选择器
- `select` - 下拉单选（需配置 options）
- `textarea` - 多行文本
- `switch` - 布尔开关
- `reference` - 关联对象，配置 `ref_object`、`ref_display_field`，可选 `cascade_fields` 带出字段
- `file` - 附件上传，可配 `maxSize`（MB，默认 5）。白名单：jpg/jpeg/png/gif/webp/bmp、pdf、doc/docx、xls/xlsx、md、mp3/wav、mp4/avi。图片、PDF、Markdown、MP3/WAV、MP4 可在线预览，其余只能下载。示例见 `assets/spec-file-example.json`

### 主从模型

订单这类”一单多行”的业务：明细对象设 `object_type: “detail”` 和 `parent_key`，主对象用 `rules` 汇总明细。完整示例见 `assets/spec-master-detail-example.json`（订单）和 `assets/spec-ticket-example.json`（工单），配置说明见 `SKILL.md`。

### 状态锁定与触发器

对象可配置 `lock_when`（状态锁定）和 `triggers`（跨对象触发器），详见 `SKILL.md`。

### 统计看板

顶层 `dashboard` 配置指标卡和图表，详见 `SKILL.md` 和 `assets/spec-ticket-example.json`。

### 局域网多人使用

```bash
node serve.js --lan 8000
```

需要 Node.js >= 22.13。仅适用于可信内部网络。

### 用 AI 查询数据（MCP Server）

MCP Server 在局域网模式和 Electron 版中**自动启动**，无需额外操作。

| 模式 | MCP 地址 | 配置命令 |
|------|----------|----------|
| 局域网 | `http://<IP>:端口/mcp` | `/mcp add myapp --transport http http://192.168.1.10:8000/mcp` |
| Electron | `http://127.0.0.1:7799/mcp` | `/mcp add myapp --transport http http://127.0.0.1:7799/mcp` |
| 浏览器单机 | 需手动启动 | 先导出备份，再 `node mcp-server.js --db <路径>` |

也可以在"系统设置"页面一键复制 MCP 配置。

### 修改 spec 后重新生成

示例数据只在首次建库时写入，对象、字段和菜单的变更会在应用启动时迁移：登录后弹出”迁移预览”，确认后执行。spec 里删掉的字段和对象只隐藏不删数据；字段标识改名按”隐藏旧字段 + 新增字段”处理。手工在”对象模型管理”里改过、spec 也改了的同一属性会作为冲突列出。执行前自动备份数据库，可在”系统设置”里还原。详见 `SKILL.md`。

## 限制

- 单对象建议不超过 1 万条记录（有索引时可达几十万）
- 局域网模式写操作排队，大事务期间其他人可能等待
- SAHPool 浏览器存储不支持多标签页同时打开
- 公网部署请前置 HTTPS 反向代理

## License

MIT
