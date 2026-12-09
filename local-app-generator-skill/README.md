# Local App Generator Skill

[English](README.en.md) | 简体中文

生成纯前端 HTML+JS+SQLite 本地应用，支持浏览器和 Electron 双模式。

## 快速开始

### 1. 准备配置文件 spec.json

```json
{
  "title": "我的管理系统",
  "objects": [
    {
      "object_key": "product",
      "object_name": "产品",
      "fields": [
        { "field_key": "name", "label": "名称", "type": "text", "required": true }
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

**浏览器版**：
```bash
cd my-app
./serve          # macOS / Linux
serve.cmd        # Windows（也可双击）
# 访问 http://127.0.0.1:8000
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
│   ├── spec-master-detail-example.json # 主从模型示例（订单 + 明细）
│   ├── spec-ticket-example.json # 工单系统示例（工单 + 处理记录，计数/求和汇总）
│   ├── spec-file-example.json # 附件字段示例
│   └── template/         # 应用模板
│       ├── js/           # 核心模块（含 formula.js 公式解析、model.js 配置校验）
│       ├── css/          # 样式
│       ├── lib/          # sql.js (已内联wasm)
│       ├── index.html
│       └── electron/     # Electron 文件
├── scripts/
│   ├── scaffold / scaffold.cmd
│   ├── scaffold.js       # 生成器脚本
│   ├── serve / serve.cmd
│   └── serve.js          # HTTP 服务器
├── tests/
│   ├── unit.test.js      # 单元测试（npm test）
│   └── e2e.js            # 端到端测试（npm run test:e2e，需要 playwright）
└── evals/
    └── evals.json        # 技能评测用例
```

## 核心功能

- ✅ 元数据驱动 CRUD（定义对象→自动生成UI）
- ✅ 智能标识生成（中文自动转拼音、英文转下划线，可手动修改）
- ✅ 账号密码登录（PBKDF2-SHA256）
- ✅ 动态菜单（多级、拖拽排序）
- ✅ 操作日志（新旧值对比）
- ✅ 数据备份（导出/导入 .db）
- ✅ 字段类型：text / number / date / select / textarea / switch / file / reference
- ✅ 主从模型：明细对象挂在主对象下，弹窗内嵌明细表格编辑，“查看”显示明细
- ✅ 关联字段：从其他对象下拉选择，选中后自动带出字段（如单价）
- ✅ 公式与汇总：数字字段可写公式（如 `quantity * unit_price`），主对象可从明细求和/计数
- ✅ 附件上传下载（file 字段，默认 5MB 上限，支持预览）
- ✅ 搜索过滤 + 分页（10/20/50 条/页、跳页）
- ✅ CSV 导出
- ✅ 主题切换（蓝色 / 绿色）、侧边栏收缩、全屏
- ✅ 面包屑导航、菜单自动收缩
- ✅ 用户名水印（用户菜单中开关）
- ✅ 存储目录信息展示，Electron 支持 `--data-dir` 自定义数据目录

## 使用场景

- 库存管理
- 客户信息
- 设备巡检
- 订单记录
- 小型进销存

适合单机或小团队，数据完全本地，无需后端服务器。

## 技术栈

- **浏览器版**：sql.js (SQLite wasm) + OPFS/IndexedDB
- **桌面版**：Electron + sql.js (file-backed)
- **密码安全**：PBKDF2-SHA256 (100k iterations)
- **数据结构**：元数据驱动（所有对象存入 `sys_object_data`，字段值为JSON）

## 配置说明

详见 `SKILL.md` 或 `assets/spec-example.json`。

### 智能标识生成

在 Web 界面创建对象或字段时，标识会根据名称自动生成：

**中文 → 拼音**：
- "水果" → `shui_guo`
- "商品档案" → `shang_pin_dang_an`
- "客户信息" → `ke_hu_xin_xi`

**英文 → 下划线**：
- "product type" → `product_type`
- "Product Name" → `product_name`
- "Customer Info" → `customer_info`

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

订单这类“一单多行”的业务：明细对象设 `object_type: "detail"` 和 `parent_key`，主对象用 `rules` 汇总明细。完整示例见 `assets/spec-master-detail-example.json`（订单）和 `assets/spec-ticket-example.json`（工单），配置说明见 `SKILL.md`。

## 限制

- 单对象建议不超过 1 万条记录
- 不支持多用户并发编辑
- 不支持实时同步
- 查询能力有限（元数据驱动，无索引）

## License

MIT
