---
name: local-app-generator-skill
description: 生成纯前端 HTML+JS+SQLite 本地应用（浏览器/Electron 双适配）。支持自定义业务对象 CRUD、用户角色权限、菜单管理、操作日志、数据备份、状态锁定、跨对象触发器、单据打印、统计看板、局域网多人协作、MCP AI 查询。适用于库存、客户、设备等小型管理系统。用户说"帮我做一个XX管理系统"时使用本技能。
version: 3.0.0
---

# Local App Generator Skill

生成完整可运行的本地应用：纯前端 HTML + JavaScript + SQLite，支持浏览器和 Electron 双模式，也支持局域网多人协作。

## 核心能力

- **元数据驱动 CRUD**：定义业务对象（字段、类型、校验规则），自动生成增删改查页面
- **主从模型支持**：订单这类"一单多行"业务用明细对象（`object_type: "detail"`）挂在主对象下，主从一体编辑；明细里关联选择产品并带出单价，小计用公式、总金额用汇总规则自动计算
- **用户角色**：admin（管理员）和 user（普通用户）两级权限，管理员可管理用户/对象/菜单/系统设置，普通用户只能操作业务数据
- **动态菜单**：支持多级菜单、拖拽排序、绑定自定义对象、自动收缩展开，按角色过滤菜单可见性
- **操作日志**：所有写操作自动记录，支持新旧值对比查询，普通用户只能看自己的日志
- **查询下推**：SQL 分页、列排序、关键字搜索、字段索引，大数据量性能优异（10 万条记录筛选 < 10ms）
- **状态锁定**：配置 `lock_when` 规则，满足条件的记录自动锁定不能编辑/删除，管理员可反审核
- **跨对象触发器**：保存单据时自动更新关联对象的字段（如销售出库扣减库存），支持负数保护
- **单据打印**：支持 A4 和 80mm 小票两种格式，隐藏 iframe 无闪屏打印，列表页可批量打印。在"对象模型管理"中可为每个对象开启打印功能
- **统计看板**：指标卡、折线图、饼图、柱状图，SVG 自绘无需第三方库
- **数据备份**：导出/导入完整备份（zip，含数据库和附件），兼容旧版 `.db` 文件
- **增量迁移**：已有数据的应用修改 spec 后重新生成，启动时预览并应用变更，删字段不丢数据，迁移前自动备份可还原
- **Excel/CSV 导入**：从 `.xlsx` / `.xls` / `.csv` 批量导入历史数据，逐行校验后再写入
- **局域网协作**：`node serve.js --lan` 启动服务端，3-10 人共享同一份数据，Token 鉴权
- **乐观锁**：编辑冲突时提示用户，不会静默覆盖他人修改
- **MCP Server**：只读 AI 查询接口，Claude Code / Cursor 可用自然语言查询数据。局域网模式和 Electron 版自动启动，无需额外配置
- **主题切换**：内置蓝色/绿色主题，顶栏下拉菜单切换，状态自动保存
- **水印功能**：显示用户名水印，可在用户菜单中开关，防篡改保护
- **字段类型**：文本、数字、日期、下拉单选、多行文本、开关、文件上传、关联对象
- **搜索过滤**：关键字搜索、字段过滤、分页（支持10/20/50条/页、跳转）
- **CSV 导出**：列表数据一键导出
- **侧边栏收缩**：可收缩侧边栏，增加内容区域空间
- **全屏模式**：一键进入/退出全屏

## 使用场景

用户需要一个轻量级的本地管理系统：

- "帮我做一个药品库存管理系统"
- "我需要管理客户信息和订单"
- "做一个设备巡检记录的本地应用"
- "帮我做个小型进销存，门店 5 个人一起用"
- "做一个工单系统，要能看统计看板"

关键特征：

- 数据量不大（几千到几万条记录）
- 单机或小团队使用（3-10 人局域网协作）
- 希望数据完全本地存储，不上传云端
- 不想搭建后端服务器或数据库
- 想用 AI 查询数据（MCP Server）

## 工作流程

### 1. 收集需求

询问用户：

- **应用标题**：如"药品库存管理"
- **业务对象**：需要管理哪些实体？例如：药品、客户、订单、设备
- **字段定义**：每个对象有哪些字段？
  - 字段名称（field_key）：英文小写，如 `drug_name`
  - 显示名称（label）：中文，如"药品名称"
  - 类型（type）：text（文本）、number（数字）、date（日期）、select（下拉）、textarea（多行文本）、switch（开关）、file（附件，可配 maxSize）、**reference（关联对象，从另一个对象下拉选择）**
  - 公式（仅 number 类型，可选）：`formula`，如 `quantity * unit_price`，自动计算且只读
  - 是否必填（required）
  - 是否在列表展示（show_table）
  - 下拉选项（options，仅 select 类型）
  - 关联配置（仅 reference 类型）：
    - `ref_object`：关联的对象 key
    - `ref_display_field`：显示哪个字段（如 `name`）
    - `cascade_fields`：选择后自动带出的字段映射，如 `{"price": "unit_price"}` 表示将关联对象的 `price` 字段值填入当前对象的 `unit_price` 字段
  - 索引（indexed，可选）：设为 `true` 时创建表达式索引，加速筛选和排序
- **主从关系**（可选）：有没有"一单多行"的业务？例如订单（主对象）包含订单明细（明细对象）
  - 明细对象单独定义：`object_type: "detail"`、`parent_key` 指向主对象，字段定义与普通对象相同
  - 保存主记录时是否必须有明细：`min_rows`（默认 0）。订单这类"没有明细就没有意义"的设为 1；工单处理记录、跟进记录这类"后面才会补"的保持 0
  - 明细对象不出现在菜单中，只在主对象的新增/编辑弹窗和"查看"详情里展示
  - 主对象用 `rules` 从明细汇总（求和/计数），如总金额 = 明细小计之和
  - 业务里有"选了 A 就要知道 A 的信息"（如出入库记录选药品），优先用 reference 关联已有对象，而不是让用户手填名称
- **状态锁定**（可选）：哪些状态的记录不能修改？例如"已完成"的订单不能编辑
  - `lock_when: { status: ["已完成", "已取消"] }`：当 `status` 字段值在列表中时锁定
- **跨对象触发器**（可选）：保存记录时自动更新其他对象的字段
  - 例如：销售出库时扣减库存
  - 配置：`source`（来源对象）、`ref_field`（关联字段）、`value_field`（要累加的字段）、`target_field`（目标字段）、`op`（操作：add/sub）、`when`（触发条件）
- **单据打印**（可选）：是否需要打印功能
  - 方式一：spec 中配置 `print: { presets: ["a4", "receipt80"] }`
  - 方式二：生成后在"对象模型管理"界面中为对象勾选"启用 A4 打印"和"启用小票打印"
  - 单位信息（单位名称、地址、联系电话）是全局的：spec 顶层 `company: { name, address, phone }`，首次建库写入，之后在"系统设置 → 单位信息"维护。单位名称是默认打印抬头，地址和电话打印在单据最底部，电话留空时打印空线可手写
  - 单据相关的打印设置生成后可在"对象模型管理 → 编辑 → 打印扩展"里维护（字段用显示名称填写）
  - A4 按纸质单据样式打印（带边框表格、明细补空行、大写金额、条款和签字栏）。用户给了纸质单据照片时，按照片配置下面这些可选项：
    - `title`：抬头，留空用单位名称；`no_field`：右上角红色单号；`date_field`：左上角日期
    - `header_fields`：表头字段及顺序；`columns`：每行几个字段（1-4，默认 3）。多行文本和选项不超过 6 个的下拉字段独占一行，下拉和开关打印成勾选框（☑/☐）
    - `detail`：要打印的明细对象；`detail_rows`：明细最少行数，不足补空行
    - `total_field`：合计字段，打印小写金额和人民币大写
    - `bottom_fields`：底部左侧字段（如车况、燃油），与右侧 `footer` 条款并排
    - `signatures`：签字栏，`["客户签字", { "label": "接车员签字", "field": "receiver" }]`，带 `field` 时打印该字段值
    - `bottom`：地址电话之后的补充说明（如营业时间）
- **统计看板**（可选）：是否需要数据看板
  - 顶层 `dashboard` 配置指标卡和图表
- **菜单分组**（可选）：是否需要分组？如"库存管理"、"客户关系"
- **示例数据**（可选）：初始化时插入的测试数据
- **运行模式**：浏览器版、Electron 桌面版，还是两者都要？
- **使用方式**：单机使用还是局域网多人协作？

**重要提示**：

- `field_key` 和 `object_key` 只能用小写字母开头，包含小写字母、数字、下划线，最长 40 字符
- select 类型字段必须提供 options 数组
- reference 类型字段必须提供 ref_object 和 ref_display_field，且只能关联主对象
- 公式只能引用同一对象的数字字段；汇总规则的目标必须是主对象非公式的数字字段
- 菜单分组的 `key` 和对象的 `object_key` 共用同一个菜单标识空间，不能重名
- 避免使用 `object_meta`、`menu_setting`、`user_setting`、`system_setting`、`operation_log`、`dashboard` 作为 object_key（与内置页面冲突）

### 2. 生成 spec.json

根据需求创建配置文件。参考 `assets/spec-example.json`：

```json
{
  "title": "库存管理系统",
  "menuGroups": [
    { "key": "inventory", "name": "库存管理", "icon": "box", "sort": 10 }
  ],
  "objects": [
    {
      "object_key": "product",
      "object_name": "产品档案",
      "description": "管理产品基本信息、库存和价格",
      "fields": [
        { "field_key": "name", "label": "产品名称", "type": "text", "required": true, "show_table": true },
        { "field_key": "category", "label": "分类", "type": "select", "options": ["电子产品", "家居用品"], "show_table": true, "indexed": true },
        { "field_key": "price", "label": "单价", "type": "number", "required": true, "show_table": true },
        { "field_key": "stock", "label": "库存", "type": "number", "show_table": true },
        { "field_key": "available", "label": "可售", "type": "switch", "show_table": true }
      ],
      "menu": { "group": "inventory", "name": "产品档案", "icon": "box", "sort": 10 },
      "lock_when": { "available": [false] },
      "sampleData": [
        { "name": "无线鼠标", "category": "电子产品", "price": 89, "stock": 50, "available": true }
      ]
    }
  ]
}
```

**spec 属性一览**（scaffold 只认这些属性，其他属性会被忽略）：

| 层级 | 属性 | 说明 |
|------|------|------|
| 顶层 | `title` | 应用标题 |
| 顶层 | `menuGroups` | 菜单分组数组：`key`、`name`、`icon`、`sort` |
| 顶层 | `company` | 单位信息：`name`、`address`、`phone`，用于打印抬头和底部 |
| 顶层 | `dashboard` | 统计看板配置：`cards`（指标卡）、`charts`（图表） |
| 对象 | `object_key` / `object_name` | 标识和名称，必填 |
| 对象 | `object_type` | `main`（默认）或 `detail`（明细对象） |
| 对象 | `parent_key` | 明细对象所属的主对象，`detail` 必填 |
| 对象 | `min_rows` | 明细对象最少行数，默认 0 |
| 对象 | `display_field` | 被关联时下拉显示的字段 |
| 对象 | `rules` | 汇总规则：`{ type: "sum" \| "count", target, detail, field }` |
| 对象 | `lock_when` | 状态锁定：`{ 字段: [锁定值...] }` |
| 对象 | `triggers` | 跨对象触发器数组 |
| 对象 | `print` | 打印配置：`presets`、`title`、`header_fields`、`columns`、`no_field`、`date_field`、`detail`、`detail_rows`、`total_field`、`bottom_fields`、`footer`、`signatures`、`bottom` |
| 对象 | `description` / `enable` / `menu` / `sampleData` | 说明、启用状态、菜单、示例数据 |
| 字段 | `field_key` / `label` / `type` | 标识、显示名称、类型，必填 |
| 字段 | `required` / `show_table` / `width` / `readonly` | 必填、列表显示、列宽、只读 |
| 字段 | `options` / `maxSize` / `indexed` | 下拉选项、附件大小上限、是否建索引 |
| 字段 | `ref_object` / `ref_display_field` / `cascade_fields` | 关联配置 |
| 字段 | `formula` / `deprecated` | 计算公式、软隐藏 |

**主从模型配置**（订单 + 订单明细这类"一单多行"）：

明细对象是独立对象：`object_type: "detail"` + `parent_key` 指向主对象。明细不挂菜单，在主对象的新增/编辑表单里以表格内联编辑，删除主记录时级联删除明细。主对象用 `rules` 从明细汇总（`sum` 求和 / `count` 计数），目标字段自动只读。

**跨对象触发器**（如销售出库扣库存）：

```json
{
  "triggers": [
    {
      "source": "sale_order",
      "ref_field": "product_id",
      "value_field": "quantity",
      "target_field": "stock",
      "op": "sub",
      "when": { "status": ["已完成"] }
    }
  ]
}
```

**统计看板**：

```json
{
  "dashboard": {
    "cards": [
      { "title": "总工单", "object": "ticket", "agg": "count" }
    ],
    "charts": [
      { "title": "工单趋势", "type": "line", "object": "ticket", "date_field": "created_at", "agg": "count" }
    ]
  }
}
```

### 3. 运行脚手架生成应用

```bash
./scripts/scaffold spec.json output-dir [mode]        # macOS / Linux
scripts\scaffold.cmd spec.json output-dir [mode]      # Windows
node scripts/scaffold.js spec.json output-dir [mode]  # 通用
```

参数：

- `spec.json`：配置文件路径
- `output-dir`：输出目录
- `mode`（可选）：`both`（默认）、`browser`、`electron`

输出结构：

```
output-dir/
├── index.html          # 入口页面
├── app.config.js       # 业务配置（从 spec.json 生成）
├── spec.json           # spec 副本
├── js/                 # 核心模块
├── css/                # 样式
├── lib/                # sql.js wasm
├── server/             # 局域网服务端模块
├── mcp-server.js       # MCP AI 查询服务
├── mcp.example.json    # MCP 配置示例
├── serve.js            # 本地 HTTP 服务器（支持 --lan）
├── serve / serve.cmd   # 启动脚本
├── README.md           # 运行说明
└── electron/           # Electron 版
```

### 4. 交付给用户

**单机使用**：

```bash
cd output-dir
./serve          # macOS / Linux
serve.cmd        # Windows
node serve.js    # 通用
# 访问 http://127.0.0.1:8000
```

**局域网多人使用**（需要 Node.js >= 22.13）：

```bash
node serve.js --lan 8000
# 控制台显示局域网地址，如 http://192.168.1.10:8000
# 同网段其他电脑用浏览器访问
```

**安全边界**：局域网模式仅适用于可信内部网络，公网部署请前置 HTTPS 反向代理。

**Electron 版**：

```bash
cd output-dir/electron
npm install
npm start
```

**用 AI 查询数据**（MCP Server）：

MCP Server 在局域网模式和 Electron 版中自动启动，无需额外操作。

| 模式 | MCP 地址 | 说明 |
|------|----------|------|
| 局域网模式 | `http://<服务器IP>:端口/mcp` | 随 `serve.js --lan` 自动启动 |
| Electron 版 | `http://127.0.0.1:7799/mcp` | 随应用自动启动 |
| 浏览器单机版 | 需手动启动 | 数据在浏览器内部，需先导出备份 |

```bash
# 局域网模式 - 在 Claude Code 中添加：
/mcp add myapp --transport http http://192.168.1.10:8000/mcp

# Electron 版 - 在 Claude Code 中添加：
/mcp add myapp --transport http http://127.0.0.1:7799/mcp

# 浏览器单机版 - 需先导出备份，然后：
node mcp-server.js --db /path/to/local_app.db
```

也可以在"系统设置"页面一键复制 MCP 配置。

### 5. 用户使用说明

**首次启动**：设置管理员账号和密码。

**用户角色**：
- **admin**（管理员）：可管理用户、对象模型、菜单、系统设置
- **user**（普通用户）：只能操作业务数据，不能修改系统配置

**内置页面**：
- **统计看板**：指标卡、折线图、饼图、柱状图（需配置 dashboard）
- **对象模型管理**：新增/编辑/删除业务对象
- **菜单配置**：新增/编辑/删除菜单项，拖拽排序
- **用户管理**：新增/编辑/停用用户，分配角色
- **系统设置**：修改标题、导出/导入备份、查看存储信息
- **操作日志**：查询操作记录（普通用户只能看自己的）

**自定义对象页面**：
- 列表：关键字搜索、字段过滤、分页、列排序、批量操作
- 新增/编辑：弹窗表单，支持明细内联编辑
- 查看：详情页显示主信息和明细，锁定状态显示锁定标识
- 打印：支持 A4 和 80mm 小票（需配置 print）
- 导入/导出：Excel/CSV 批量导入，CSV 导出

**状态锁定**：
- 配置 `lock_when` 后，满足条件的记录自动锁定
- 锁定记录不能编辑/删除，显示锁定标识
- 管理员可"反审核"解锁

## 技术架构

### 核心依赖

- **sql.js 1.17.0**：SQLite WebAssembly，浏览器内运行
- **node:sqlite**：Node.js 22+ 内置 SQLite（局域网模式）
- **Web Crypto API**：PBKDF2-SHA256 密码哈希
- **OPFS / IndexedDB**：浏览器持久化存储
- **SAHPool VFS**（可选）：sqlite-wasm 增量存储

### 数据库表结构

- `sys_user`：用户账号、密码哈希、角色、启用状态
- `sys_menu`：菜单配置
- `sys_object_meta`：对象元数据（含 lock_when、triggers、print 配置）
- `sys_object_data`：业务数据（含 version 乐观锁）
- `sys_operation_log`：操作日志
- `sys_setting`：系统设置
- `sys_attachment`：附件登记

### 安全性

- **密码哈希**：PBKDF2-SHA256，10 万次迭代
- **会话管理**：单机版 localStorage，局域网版 Token（8 小时过期）
- **IP 锁定**：连续 5 次登录失败锁定 5 分钟
- **XSS 防护**：所有用户输入转义
- **SQL 注入防护**：参数化语句
- **语句把关**（局域网）：拒绝 ATTACH/DETACH/VACUUM、多语句、危险 PRAGMA
- **权限检查**：系统表写入需要管理员角色

**注意**：
- 单机版 localStorage 会话可被脚本访问，本地应用无真实安全边界
- 局域网模式适用于可信内部网络，普通用户可通过 SQL 通道读取全部数据
- 公网部署请前置 HTTPS 反向代理

## 限制与注意事项

- **局域网并发**：写锁排队，大事务期间其他人可能等待
- **SAHPool 多标签页**：不支持同时打开多个标签页（Web Locks 检测）
- **浏览器存储**：OPFS 和 IndexedDB 受浏览器配额限制
- **MCP Server**：只读，无法修改数据

## 常见问题

**Q: 局域网模式怎么启动？**

A: `node serve.js --lan 8000`，需要 Node.js >= 22.13。控制台会打印局域网地址。

**Q: 两个人同时编辑同一条记录怎么办？**

A: 乐观锁机制：后保存的人会看到冲突提示，需要先刷新再编辑。

**Q: 怎么用 Claude Code 查询数据？**

A: 局域网模式和 Electron 版的 MCP Server 自动启动。在 Claude Code 中执行 `/mcp add myapp --transport http <MCP地址>` 即可。MCP 地址可在"系统设置"页面查看和复制。浏览器单机版需先导出备份，再用 `node mcp-server.js --db` 启动。

**Q: 浏览器版数据怎么迁移到局域网版？**

A: 单机版导出 zip 备份 → 服务端电脑运行 `node serve.js --lan` → 管理员登录后导入备份。

**Q: SAHPool 是什么？**

A: sqlite-wasm 的 OPFS SAHPool VFS，浏览器单机版的存储优化，增量写盘性能更好。需要手动下载 sqlite-wasm 文件放入 `lib/sqlite-wasm/`，否则自动回退到 sql.js。

## 总结

本技能适用于快速搭建轻量级管理系统，支持单机和局域网多人使用，纯前端即可完成数据管理、用户权限、状态锁定、触发器、打印、看板等功能。也支持用 AI 查询数据。适合个人使用、小团队内部工具、离线场景、数据敏感不愿上云的场景。
