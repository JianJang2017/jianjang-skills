---
name: local-app-generator-skill
description: 生成纯前端 HTML+JS+SQLite 本地应用（浏览器/Electron 双适配）。支持自定义业务对象 CRUD、账号权限、菜单管理、操作日志、数据备份、主题切换、水印功能。适用于库存、客户、设备等小型管理系统。用户说"帮我做一个XX管理系统"时使用本技能。
version: 2.0.0
---

# Local App Generator Skill

生成完整可运行的本地应用：纯前端 HTML + JavaScript + SQLite，无需后端服务，支持浏览器（sql.js + OPFS/IndexedDB）和 Electron（sql.js + 文件持久化）双模式。

## 核心能力

- **元数据驱动 CRUD**：定义业务对象（字段、类型、校验规则），自动生成增删改查页面
- **主从模型支持**：订单这类“一单多行”业务用明细对象（`object_type: "detail"`）挂在主对象下，主从一体编辑；明细里关联选择产品并带出单价，小计用公式、总金额用汇总规则自动计算
- **账号密码登录**：PBKDF2-SHA256 密码哈希，会话管理，首次启动强制设置管理员密码
- **动态菜单**：支持多级菜单、拖拽排序、绑定自定义对象、自动收缩展开
- **面包屑导航**：显示当前页面路径，支持多级菜单层级
- **操作日志**：所有写操作自动记录，支持新旧值对比查询
- **数据备份**：导出/导入 SQLite 数据库文件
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
- "帮我做个小型进销存"

关键特征：

- 数据量不大（几千到几万条记录）
- 单机或小团队使用（不需要多端同步）
- 希望数据完全本地存储，不上传云端
- 不想搭建后端服务器或数据库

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
- **主从关系**（可选）：有没有“一单多行”的业务？例如订单（主对象）包含订单明细（明细对象）
  - 明细对象单独定义：`object_type: "detail"`、`parent_key` 指向主对象，字段定义与普通对象相同
  - 保存主记录时是否必须有明细：`min_rows`（默认 0）。订单这类“没有明细就没有意义”的设为 1；工单处理记录、跟进记录这类“后面才会补”的保持 0
  - 明细对象不出现在菜单中，只在主对象的新增/编辑弹窗和“查看”详情里展示
  - 主对象用 `rules` 从明细汇总（求和/计数），如总金额 = 明细小计之和
  - 业务里有“选了 A 就要知道 A 的信息”（如出入库记录选药品），优先用 reference 关联已有对象，而不是让用户手填名称
- **菜单分组**（可选）：是否需要分组？如"库存管理"、"客户关系"
- **示例数据**（可选）：初始化时插入的测试数据
- **运行模式**：浏览器版、Electron 桌面版，还是两者都要？

**重要提示**：

- `field_key` 和 `object_key` 只能用小写字母开头，包含小写字母、数字、下划线，最长 40 字符
- select 类型字段必须提供 options 数组
- reference 类型字段必须提供 ref_object 和 ref_display_field，且只能关联主对象
- 公式只能引用同一对象的数字字段；汇总规则的目标必须是主对象非公式的数字字段
- 菜单分组的 `key` 和对象的 `object_key` 共用同一个菜单标识空间，不能重名（如分组用 `ticket_center`，对象用 `ticket`）；对象 `menu.group` 必须是已定义的分组
- 避免使用 `object_meta`、`menu_setting`、`user_setting`、`system_setting`、`operation_log` 作为 object_key（与内置页面冲突）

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
        { "field_key": "category", "label": "分类", "type": "select", "options": ["电子产品", "家居用品"], "show_table": true },
        { "field_key": "price", "label": "单价", "type": "number", "required": true, "show_table": true },
        { "field_key": "stock", "label": "库存", "type": "number", "show_table": true },
        { "field_key": "available", "label": "可售", "type": "switch", "show_table": true }
      ],
      "menu": { "group": "inventory", "name": "产品档案", "icon": "box", "sort": 10 },
      "sampleData": [
        { "name": "无线鼠标", "category": "电子产品", "price": 89, "stock": 50, "available": true }
      ]
    }
  ]
}
```

**字段类型说明**：

- `text`：单行文本
- `number`：数字（支持小数）
- `date`：日期选择器，格式 YYYY-MM-DD
- `select`：下拉单选，需配置 options
- `textarea`：多行文本
- `switch`：布尔开关（是/否）
- `file`：附件上传，`maxSize` 为大小上限（MB，默认 5）。只允许白名单格式：图片（jpg/jpeg/png/gif/webp/bmp）、pdf、Word（doc/docx）、Excel（xls/xlsx）、md、mp3/wav、mp4/avi。图片、PDF、Markdown、音频、MP4 点文件名弹窗预览；Word、Excel、AVI 只能下载。文件以 base64 存入 data_json，CSV 导出只含文件名。示例见 `assets/spec-file-example.json`
- `reference`：关联对象下拉选择，需配置 `ref_object`（关联的对象 key）和 `ref_display_field`（显示字段）。可选配置 `cascade_fields`（自动带出字段映射）

- `number` 可配置 `formula`（如 `"quantity * unit_price"`）：只能引用同一对象的数字字段，支持 `+ - * /` 和括号，结果保留两位小数，自动只读

**spec 属性一览**（scaffold 只认这些属性，其他属性会被忽略）：

| 层级 | 属性 | 说明 |
|------|------|------|
| 顶层 | `title` | 应用标题 |
| 顶层 | `menuGroups` | 菜单分组数组：`key`（必填，不能与对象标识重名）、`name`、`icon`、`sort` |
| 对象 | `object_key` / `object_name` | 标识和名称，必填 |
| 对象 | `object_type` | `main`（默认，独立对象）或 `detail`（明细对象） |
| 对象 | `parent_key` | 明细对象所属的主对象，`detail` 必填 |
| 对象 | `min_rows` | 明细对象最少行数，默认 0 |
| 对象 | `display_field` | 被其他对象关联时下拉显示的字段，默认第一个文本字段 |
| 对象 | `rules` | 汇总规则：`{ type: "sum" \| "count", target, detail, field }`，`count` 不需要 `field` |
| 对象 | `description` | 显示在列表页标题下方的说明 |
| 对象 | `enable` | 默认 `true`，设为 `false` 时页面提示已停用 |
| 对象 | `menu` | `{ group, name, icon, sort }`；明细对象不挂菜单 |
| 对象 | `sampleData` | 示例数据数组；明细写在主记录的 `_details: { 明细对象标识: [...] }` 里 |
| 字段 | `field_key` / `label` / `type` | 标识、显示名称、类型，必填 |
| 字段 | `required` | 必填 |
| 字段 | `show_table` | 是否在列表展示，默认 `true` |
| 字段 | `width` | 列表列宽（px） |
| 字段 | `readonly` | 只读；`formula` 字段和汇总目标自动只读，不用设置 |
| 字段 | `options` | `select` 的选项数组 |
| 字段 | `maxSize` | `file` 的大小上限（MB，默认 5） |
| 字段 | `ref_object` / `ref_display_field` / `cascade_fields` | `reference` 的关联对象、显示字段、带出映射 |
| 字段 | `formula` | `number` 的计算公式 |

**主从模型配置**（订单 + 订单明细这类“一单多行”）：

明细对象是独立对象：`object_type: "detail"` + `parent_key` 指向主对象。明细不挂菜单，在主对象的新增/编辑表单里以表格内联编辑，删除主记录时级联删除明细。主对象用 `rules` 从明细汇总（`sum` 求和 / `count` 计数），目标字段自动只读。保存时总是重新计算：明细公式 → 汇总规则 → 主对象公式。

示例（完整版见 `assets/spec-master-detail-example.json`；“主记录 + 跟进记录、明细可为空”的工单场景见 `assets/spec-ticket-example.json`）：

```json
{
  "objects": [
    {
      "object_key": "order", "object_type": "main", "object_name": "销售订单", "display_field": "order_no",
      "fields": [
        { "field_key": "order_no", "label": "订单号", "type": "text", "required": true },
        { "field_key": "customer_id", "label": "客户", "type": "reference", "required": true, "ref_object": "customer", "ref_display_field": "name" },
        { "field_key": "total_amount", "label": "总金额", "type": "number" }
      ],
      "rules": [ { "type": "sum", "target": "total_amount", "detail": "order_item", "field": "subtotal" } ],
      "menu": { "group": "sales", "name": "销售订单", "icon": "cart", "sort": 10 },
      "sampleData": [
        { "order_no": "ORD-001", "customer_id": 1,
          "_details": { "order_item": [ { "product_id": 1, "quantity": 2, "unit_price": 89 } ] } }
      ]
    },
    {
      "object_key": "order_item", "object_type": "detail", "object_name": "订单明细", "parent_key": "order", "min_rows": 1,
      "fields": [
        { "field_key": "product_id", "label": "产品", "type": "reference", "required": true,
          "ref_object": "product", "ref_display_field": "name", "cascade_fields": { "price": "unit_price" } },
        { "field_key": "quantity", "label": "数量", "type": "number", "required": true },
        { "field_key": "unit_price", "label": "单价", "type": "number", "required": true },
        { "field_key": "subtotal", "label": "小计", "type": "number", "formula": "quantity * unit_price" }
      ]
    }
  ]
}
```

规则与约束（scaffold 会校验，不通过直接报错）：
- 明细对象命名建议 `{主对象}_item`；不能再有明细、不能含 `file` 字段、不能配置 `rules`
- `min_rows` 在保存时校验（不只是界面提示）
- `reference` 只能关联主对象；`cascade_fields` 的 key 是被关联对象的字段，value 是本对象的字段
- `sampleData` 里的关联值写被关联对象 `sampleData` 的序号（从 1 开始），明细示例写在主记录的 `_details` 里
- `rules` 的目标必须是本对象非公式的数字字段，`sum` 的明细字段必须是数字字段

用户也可以在生成后的应用里通过“对象模型管理”界面新建明细对象、配置公式和汇总规则。

**菜单图标**：可用 `table`、`list`、`user`、`file-text`、`setting`、`folder`、`box`、`star`、`heart`、`tag`、`calendar`、`chart`、`home`、`cart`、`book`，或任意 emoji

### 3. 运行脚手架生成应用

```bash
./scripts/scaffold spec.json output-dir [mode]        # macOS / Linux
scripts\scaffold.cmd spec.json output-dir [mode]      # Windows
node scripts/scaffold.js spec.json output-dir [mode]  # 通用
```

参数：

- `spec.json`：配置文件路径
- `output-dir`：输出目录
- `mode`（可选）：
  - `both`（默认）：同时生成浏览器版和 Electron 版
  - `browser`：仅浏览器版（sql.js + OPFS/IndexedDB）
  - `electron`：仅 Electron 桌面版（sql.js + 文件）
  - 也可以写成 `--mode browser`

spec 校验不通过时脚本只输出一行中文原因，按提示修改 spec 后重跑即可。

**重新生成**：输出目录必须是空目录或之前生成的应用（有 `app.config.js`）。重新生成会先清掉 `js/`、`css/`、`lib/`、`index.html` 再复制模板，不会动 `node_modules`、`dist` 和数据库文件。手工改过这些目录里的代码，重新生成前请先备份。

**spec 只在首次建库时生效**：对象、菜单和示例数据只在数据库第一次初始化时写入。已有数据的应用改了 spec 再重新生成，前端代码会更新，但库里的对象定义不会变；要么清除数据后重新初始化，要么在“对象模型管理”里手工调整。

**注意**：首次运行会自动检测 Node.js，如果未安装会提示安装方法。

输出结构：

```
output-dir/
├── index.html          # 入口页面
├── app.config.js       # 业务配置（从 spec.json 生成）
├── spec.json           # spec 副本，修改后可原地重新生成
├── js/                 # 核心模块
├── css/                # 样式
├── lib/                # sql.js wasm（已内联 base64）
├── serve.js            # 本地 HTTP 服务器（三端通用）
├── serve / serve.cmd   # 启动脚本（macOS·Linux / Windows）
├── README.md           # 运行说明
└── electron/           # Electron 版（自带一份前端文件，可独立打包）
    ├── main.js
    ├── preload.js
    └── package.json    # 含 electron-builder 配置（win/mac/linux）
```

### 4. 交付给用户

**浏览器版**：

```bash
cd output-dir
./serve          # macOS / Linux
serve.cmd        # Windows（也可双击）
node serve.js    # 通用，可加端口：node serve.js 8080
# 访问 http://127.0.0.1:8000
```

首次打开会要求设置管理员账号和密码（默认用户名 `admin`，可修改）。

**为什么需要本地服务器？**

- 浏览器安全策略限制：`file://` 协议下 OPFS（Origin Private File System）不可用
- sql.js 的 wasm 模块加载需要正确的 MIME 类型
- 本技能已将 wasm 编码为 base64 内联到 JS 中，但 OPFS 仍需 http/https

**Electron 版**：

```bash
cd output-dir/electron
npm install
npm start
```

数据库文件保存在系统用户数据目录：

- macOS: `~/Library/Application Support/<app-name>/`
- Windows: `%APPDATA%\<app-name>\`
- Linux: `~/.config/<app-name>/`

自定义目录：`npm start -- --data-dir=<路径>`（支持 `~`、Windows 盘符路径），或环境变量 `DATA_DIR`。

**打包安装程序**（应用不含原生模块，不需要 C++ 编译工具；macOS 的 dmg 只能在 macOS 上打，其他平台也建议在目标系统上打包）：

```bash
npm run dist:win     # Windows：NSIS 安装包 + 免安装 exe
npm run dist:mac     # macOS：dmg + zip
npm run dist:linux   # Linux：AppImage + deb
```

**国内网络加速**（Electron 下载可能超时）：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
npm run dist:mac
```

### 5. 用户使用说明

**首次启动**：

1. 打开应用，系统检测到没有账号，显示初始化界面
2. 设置管理员用户名、昵称、密码（至少 6 位）
3. 自动登录，进入主界面

**主界面**：

- **侧边栏**：菜单（点击切换页面，分组菜单可折叠）
- **顶栏**：应用标题、当前用户、修改密码、退出
- **内容区**：当前页面（列表、表单、日志等）

**内置页面**（无需配置，自动生成）：

- **对象模型管理**：新增/编辑/删除业务对象定义，配置字段；可选“独立对象”或“明细对象”（选所属主对象），配置关联字段的带出、数字字段的公式和主对象的汇总规则。有数据、有明细或被其他对象关联的对象不能删除
- **菜单配置**：新增/编辑/删除菜单项，拖拽排序，绑定对象
- **用户管理**：新增/编辑/停用/删除用户，重置密码
- **系统设置**：修改应用标题，导出/导入数据库备份
- **操作日志**：查询所有操作记录，查看变更详情

**自定义对象页面**（从 spec.json 配置自动生成）：

- **列表**：展示所有记录，支持关键字搜索、字段过滤、分页
- **新增**：点击"新增"按钮，弹窗表单，填写后保存
- **编辑**：点击"编辑"按钮，弹窗表单（预填旧值），修改后保存
- **删除**：单条删除或批量删除（勾选后点"批量删除"）
- **导出 CSV**：导出当前过滤后的列表
- **主从对象**：新增/编辑主记录的弹窗下方是明细表格，可逐行添加或删除；列表行的“查看”按钮打开详情，显示主信息和明细列表；删除主记录时一并删除明细

**数据备份**：

- **导出**：系统设置 → 导出数据库，下载 `.db` 文件
- **导入**：系统设置 → 导入恢复，选择 `.db` 文件（会覆盖当前数据，建议先备份）

## 技术架构

### 核心依赖

- **sql.js 1.17.0**：SQLite 的 WebAssembly 移植，浏览器内运行完整的 SQLite
- **Web Crypto API**：PBKDF2-SHA256 密码哈希
- **OPFS / IndexedDB**：浏览器持久化存储

### 数据库表结构

- `sys_user`：用户账号、密码哈希、启用状态
- `sys_menu`：菜单配置（多级、排序、绑定对象）
- `sys_object_meta`：自定义对象元数据（object_key、字段定义 JSON、object_type、parent_key、display_field、汇总规则 rules_json）
- `sys_object_data`：通用数据表（所有业务对象的记录，data_json 字段存实际数据；明细记录的 parent_id 指向主记录）
- `sys_operation_log`：操作日志（类型、用户、时间、新旧值 diff）
- `sys_setting`：系统设置（key-value）

**元数据驱动设计**：

不为每个业务对象单独建表，而是所有对象的数据存入 `sys_object_data`，每条记录的字段值以 JSON 格式存储在 `data_json` 列。CRUD 引擎读取 `sys_object_meta.field_json`，动态生成表单和列表。

优点：

- 随时新增/修改对象和字段，无需 DDL 变更
- 前端 JS 完全控制，无需动态执行 `CREATE TABLE`
- 适合字段变化频繁的场景

缺点：

- 不支持 SQL 层面的字段索引和复杂查询
- 数据量大时（单对象超 1 万条）性能下降
- 关联、公式、汇总都在前端计算，不支持 SQL 层面的联表查询和复杂统计报表

### 安全性

- **密码哈希**：PBKDF2-SHA256，10 万次迭代，16 字节随机 salt
- **会话管理**：localStorage 存用户 id/username/nickname（不存密码或哈希）
- **XSS 防护**：所有用户输入经 `App.UI.esc()` 转义后再插入 HTML
- **SQL 注入防护**：所有查询使用参数化语句（`?` 占位符）
- **对象标识校验**：object_key 和 field_key 严格正则校验，防止注入

**注意**：

- localStorage 会话可被脚本访问，本地应用无真实安全边界
- 适用于单机或可信环境，不适合公网暴露
- 数据库文件未加密，有物理访问权限者可读取

## 扩展与定制

生成的应用是完整源码，用户可自行修改：

### 添加新字段类型

编辑 `js/meta.js` 的 `FIELD_TYPES` 和 `js/crud-engine.js` 的 `control()` 函数，增加新的表单控件。

### 添加字段校验规则

在 `js/crud-engine.js` 的 `validate()` 函数中增加自定义校验逻辑。

### 修改公式或汇总逻辑

公式解析在 `js/formula.js`（四则运算和括号，不使用 eval），配置规范化、校验、公式计算和汇总规则在 `js/model.js`。`model.js` 同时被 `scaffold.js` 和浏览器加载，改校验规则时两边会一起生效。

### 修改样式

编辑 `css/style.css`，或在 HTML 中引入 Tailwind CSS CDN。

### 附件存储改造

内置 `file` 类型把文件以 base64 存进数据库，适合 10MB 以内的小文件。大文件场景可在 Electron 版改为写入数据目录，data_json 只存相对路径。

### 打包 Electron 应用

生成的 `electron/package.json` 已经配好 electron-builder（应用名、appId 按输出目录名生成），直接执行：

```bash
cd electron
npm install
npm run dist:mac     # 或 dist:win / dist:linux，产物在 electron/dist/
```

要改图标、安装包类型等，编辑 `electron/package.json` 的 `build` 字段；窗口大小在 `electron/main.js` 的 `createWindow()` 里。

## 限制与注意事项

- **不支持多用户并发编辑**：同一时间只能一个用户操作，无锁机制
- **不支持实时同步**：数据完全本地，不同设备间需手动导出/导入
- **查询能力有限**：元数据驱动架构不支持复杂 SQL，所有过滤在 JS 内存中完成
- **数据量上限**：单对象建议不超过 1 万条记录，否则列表加载变慢
- **浏览器存储限制**：OPFS 和 IndexedDB 受浏览器配额限制（通常几百 MB 到几 GB）
- **无需编译**：浏览器版和 Electron 版都使用 sql.js (WebAssembly)，无需 C++ 编译工具

## 常见问题

**Q: 浏览器版双击 index.html 后页面空白？**

A: 需要通过 HTTP 服务器访问。运行 `node serve.js`（Windows 可双击 `serve.cmd`），然后访问 `http://127.0.0.1:8000`。

**Q: Electron 版 npm install 报错？**

A: 应用使用 sql.js（WebAssembly），不需要 C++ 编译工具。安装失败多半是 Electron 下载超时，按上面“国内网络加速”设置镜像后重试。

**Q: 如何修改默认管理员用户名？**

A: 首次启动时，初始化界面的用户名输入框可以修改，默认值是 `admin`。

**Q: 忘记密码怎么办？**

A: 浏览器版：清除浏览器数据（OPFS 或 IndexedDB），重新初始化。Electron 版：删除用户数据目录下的 `local_app.db` 文件。

**Q: 能否导出为 Excel？**

A: 目前只支持 CSV 导出，用户可在 Excel 中打开 CSV 文件。如需 .xlsx 格式，可引入 SheetJS 库。

**Q: 能否添加图片字段？**

A: 可以，直接用 `file` 类型（支持图片、PDF、Word、Excel、Markdown、音视频，不支持压缩包），用 `maxSize` 控制大小。

**Q: 能否部署到公网？**

A: 浏览器版可以部署到静态服务器（如 GitHub Pages、Netlify），但所有用户共享同一个浏览器本地数据库，不适合多用户场景。如需多用户，建议改造为后端+数据库架构。

## 输出清单

技能执行后，用户得到：

1. **完整源码**：可直接运行的 HTML+JS 应用
2. **README.md**：运行说明
3. **serve.js**：本地 HTTP 服务器（浏览器版）
4. **spec.json**（保留副本）：配置文件，方便后续修改再生成

## 总结

本技能适用于快速搭建轻量级本地管理系统，无需后端、无需服务器，纯前端即可完成数据管理、用户权限、日志审计等功能。适合个人使用、小团队内部工具、离线场景、数据敏感不愿上云的场景。
