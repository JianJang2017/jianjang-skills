# 方案总览：JS+HTML+SQLite 本地应用搭建技能（单页本地桌面应用，浏览器/electron双适配）

>
> 定位：**纯前端HTML+JS + 本地SQLite**，无后端服务，文件级本地存储；支持自定义菜单、账号密码登录、自定义业务对象CRUD、操作日志审计；可以直接跑在浏览器（Origin Private File System / sqlite-wasm），也可以打包成 Electron 桌面本地应用。
> 核心依赖：**sqlite-wasm**（WebAssembly版SQLite，浏览器内跑sqlite，单文件db），不需要安装数据库服务。

## 一、整体架构设计

```
flowchart TD
    A[入口 index.html] --> B[核心调度 main.js]
    B --> C[账号权限模块<br/>登录、密码哈希、会话]
    B --> D[自定义菜单管理模块<br/>菜单配置、动态渲染侧边栏]
    B --> E[自定义对象元数据模块<br/>对象定义、字段配置]
    B --> F[通用CRUD引擎<br/>根据元数据自动生成增删改查]
    B --> G[操作日志模块<br/>所有写入动作自动落库]
    B --> H[sqlite-wasm 数据库驱动层]
    H --> DB[local_app.db 本地sqlite数据库文件]
```

### 技术选型说明

1. 前端：原生 HTML + Vanilla JS（不绑定Vue/React，轻量化，方便二次修改），可选Tailwind CSS快速美化界面
2. SQLite：**sqlite-wasm**，浏览器内Wasm运行SQLite，db文件保存在本地；Electron版本可以直接使用 `better-sqlite3` 访问本地磁盘sqlite文件，性能更好
3. 密码安全：**SHA256 + salt** 哈希存储密码，禁止明文存密码
4. 存储：
    - 浏览器版：OPFS（私有文件系统）持久化db，刷新页面不丢失；部分浏览器支持下载/导出db备份
    - Electron版：直接存应用目录下 `data/local_app.db`，可自由备份

## 二、数据库表结构设计（SQLite初始化脚本）

>
> 一共5张核心表：用户表、菜单配置表、自定义对象元数据表、对象实例数据表、操作日志表

```
-- 1. 用户表：账号密码
CREATE TABLE IF NOT EXISTS sys_user (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    pwd_hash TEXT NOT NULL,
    pwd_salt TEXT NOT NULL,
    nickname TEXT,
    enable INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. 自定义菜单表：动态侧边菜单配置
CREATE TABLE IF NOT EXISTS sys_menu (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_id INTEGER DEFAULT 0,
    menu_name TEXT NOT NULL,
    menu_key TEXT NOT NULL UNIQUE, -- 唯一标识，关联自定义对象key
    icon TEXT,
    sort INTEGER DEFAULT 0,
    is_custom_object INTEGER DEFAULT 0, -- 1=绑定自定义对象，打开CRUD页面
    enable INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 3. 自定义对象元数据表：定义你自己的业务模型（核心！）
-- 例如：创建【药品】【客户】【设备】对象，在这里配置字段
CREATE TABLE IF NOT EXISTS sys_object_meta (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    object_key TEXT NOT NULL UNIQUE, -- 对象唯一标识，如 medicine、customer
    object_name TEXT NOT NULL, -- 对象中文名：药品档案
    description TEXT,
    field_json TEXT NOT NULL, -- JSON数组：[{field_key,label,type,required,width}]
    enable INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 4. 自定义对象实例数据：所有自定义业务数据统一存在这一张宽表
-- 不动态建表！使用json存储字段值，引擎读取meta自动渲染表单/表格
CREATE TABLE IF NOT EXISTS sys_object_data (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    object_key TEXT NOT NULL, -- 关联 sys_object_meta.object_key
    data_json TEXT NOT NULL, -- 字段值json {"name":"xxx","num":123}
    creator INTEGER, -- 操作人user_id
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(object_key) REFERENCES sys_object_meta(object_key)
);

-- 5. 操作日志表：审计记录，所有新增/修改/删除自动写入
CREATE TABLE IF NOT EXISTS sys_operation_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    username TEXT,
    operate_type TEXT NOT NULL, -- login / create / update / delete / import / export
    object_key TEXT, -- 操作哪个自定义对象
    record_id INTEGER, -- sys_object_data.id
    content TEXT, -- 变更摘要
    diff_json TEXT, -- 新旧对比json
    ip_info TEXT, -- 浏览器环境无真实ip，标记local
    operate_time DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 初始化默认管理员（后面JS里做哈希，这里仅占位）
INSERT OR IGNORE INTO sys_user(username,pwd_hash,pwd_salt,nickname) 
VALUES('admin','','','管理员');

-- 初始化内置菜单：对象管理、菜单管理、用户管理、操作日志
INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort)
VALUES
(0,'对象模型管理','object_meta','table',0,1),
(0,'菜单配置','menu_setting','list',0,2),
(0,'用户管理','user_setting','user',0,3),
(0,'操作日志','operation_log','file-text',0,99);
```

>
> 设计思路：**元数据驱动，不动态DDL建表**。新增业务对象不需要执行CREATE TABLE，只需要在sys_object_meta插入一条元数据，通用CRUD引擎自动生成页面。优点：前端JS引擎好控制、sqlite不用处理表变更、支持随时增删字段。
> 如果你的数据量很大、需要索引，也可以切换方案：根据meta自动动态建业务表，我后面给你切换版本。

## 三、模块拆分 & 能力清单

### ✅ 模块1：账号密码登录模块

功能：

- 登录校验：读取salt，前端js对输入密码做哈希比对
- 会话保存在 localStorage，页面刷新保持登录状态
- 修改密码（生成新salt+hash）
- 用户列表CRUD（管理员权限）
- 登录动作自动写入操作日志
- 简单权限：目前单角色管理员，可扩展角色表

### ✅ 模块2：自定义菜单管理

功能：

- 新增/编辑/删除菜单，支持父级菜单（多级菜单）
- 菜单可以两种类型：
    1. 内置页面（用户管理、日志、对象模型）
    2. 绑定【自定义对象】，点击直接打开该对象的通用CRUD页面
- 拖拽排序、启用/禁用菜单
- 动态渲染侧边导航栏

### ✅ 模块3：自定义对象元数据管理（核心技能点）

可视化配置表单：

- 对象标识、对象名称、备注
- 字段配置：字段key、显示名称、字段类型（文本、数字、日期、下拉单选、多行文本、开关）、是否必填、表格列宽、是否在列表展示
- 保存后写入 sys_object_meta.field_json
  示例 field_json 值：

```
[
  {"field_key":"drug_name","label":"药品名称","type":"text","required":true,"show_table":true},
  {"field_key":"expire_date","label":"有效期","type":"date","required":true,"show_table":true},
  {"field_key":"spec","label":"规格","type":"text","required":false,"show_table":true}
]
```

### ✅ 模块4：通用CRUD引擎（元数据驱动）

输入：object_key
引擎自动做：

1. 读取 sys_object_meta 拿到字段定义
2. 渲染列表页：表格 + 查询过滤
3. 渲染新增弹窗表单、编辑弹窗表单，自动校验必填项
4. 保存：data_json 写入 sys_object_data
5. 删除、批量删除
6. 修改时自动对比新旧data，生成diff，传给日志模块

>
> 完全通用：只要配置好对象模型，立刻拥有一套增删改查页面，不用写单独html/js页面

### ✅ 模块5：操作日志自动记录

触发时机：

- 用户登录
- 新增业务数据
- 修改业务数据（记录新旧diff）
- 删除业务数据
- 用户修改、菜单修改、对象模型修改
  日志页面支持：按用户、对象、操作类型、时间范围查询，查看详情

### ✅ 模块6：通用配套小功能

- DB备份：导出sqlite db文件；导入恢复
- 基础设置：应用标题
- 列表搜索、简单过滤
- 提示弹窗、确认弹窗

## 四、文件目录结构（可直接新建）

```
local-app/
├── index.html          # 主页面入口
├── js/
│   ├── sqlite.js       # sqlite-wasm 封装：初始化db、执行sql、事务封装
│   ├── auth.js         # 账号密码、哈希、会话
│   ├── menu.js         # 菜单加载、渲染、菜单管理逻辑
│   ├── meta.js         # 自定义对象元数据管理
│   ├── crud-engine.js  # 通用CRUD渲染引擎（重点）
│   ├── log.js          # 日志写入、日志查询
│   └── main.js         # 路由、页面切换、事件总调度
├── css/
│   └── style.css       # 样式，可选引入tailwind
└── lib/
    └── sqlite3.js      # sqlite-wasm wasm胶水文件
```

## 五、关键代码片段示例

### 1. 密码哈希工具 auth.js

```
// 生成随机salt
function generateSalt(len = 16) {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, b => b.toString(16).padStart(2,'0')).join('');
}
// 密码哈希
async function hashPassword(pwd, salt){
  const encoder = new TextEncoder();
  const data = encoder.encode(pwd + salt);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b=>b.toString(16).padStart(2,'0')).join('');
}
```

### 2. sqlite-wasm 极简封装 sqlite.js

```
let db = null;
async function initDB(){
  const SQL = await initSqlJs({
    locateFile: file => `lib/${file}`
  });
  // OPFS持久化，浏览器持久db
  const opfsRoot = await navigator.storage.getDirectory();
  const dbFile = await opfsRoot.getFileHandle('local_app.db',{create:true});
  const file = await dbFile.getFile();
  const buf = await file.arrayBuffer();
  if(buf.byteLength>0){
    db = new SQL(new Uint8Array(buf));
  }else{
    db = new SQL();
    // 执行上方建表初始化SQL
    await runSql(INIT_SQL);
    await saveDB();
  }
  return db;
}
async function runSql(sql, params=[]){
  return db.exec(sql, params);
}
async function saveDB(){
  const opfsRoot = await navigator.storage.getDirectory();
  const fh = await opfsRoot.getFileHandle('local_app.db',{create:true});
  const writable = await fh.createWritable();
  await writable.write(db.export());
  await writable.close();
}
```

### 3. CRUD引擎核心思路 crud-engine.js

```
// 根据object_key加载元数据，渲染页面
async function renderCrudPage(objectKey){
  const metaRes = await runSql(`SELECT * FROM sys_object_meta WHERE object_key=?`,[objectKey]);
  const metaRow = metaRes[0];
  const fieldList = JSON.parse(metaRow.field_json);
  // 1. 查询该对象所有数据
  const dataListRes = await runSql(`SELECT * FROM sys_object_data WHERE object_key=?`,[objectKey]);
  const dataList = dataListRes.map(r=>{
    return {...r, data:JSON.parse(r.data_json)}
  })
  // 2. 渲染表格表头（遍历fieldList）
  // 3. 渲染表格行
  // 4. 绑定新增按钮：打开表单弹窗，根据fieldList自动生成表单控件
  // 5. 保存回调：组装data_json，INSERT，调用log.addLog('create',objectKey,newId,content,diff)
}
```

## 六、两种运行模式差异

| 模式 | 存储 | 优点 | 限制 |
| --- | --- | --- | --- |
| 浏览器Web版（sqlite-wasm+OPFS） | 浏览器本地存储，可导出db | 无需安装，双击html打开 | 部分旧浏览器不支持OPFS；打开html必须在http/https，本地file协议OPFS受限 |
| Electron桌面版 | better-sqlite3，本地文件 | 性能高、文件自由存放、支持直接双击db | 需要打包electron |

>
> 推荐开发顺序：先做浏览器sqlite-wasm版本，验证全部功能；后续迁移electron只需要替换sqlite驱动层，上层JS（菜单、CRUD引擎、日志、权限）代码几乎不用改动。

## 七、扩展规划（你后续可以叠加）

1. 字段支持关联其他对象（下拉选择，外键）
2. 文件附件上传（文件存入本地，路径存入json）
3. 导入导出Excel
4. 角色权限控制，菜单/对象权限隔离
5. 数据校验规则配置（正则、数值范围）
6. 打印模板配置
7. 多数据库备份策略

## 八、下一步交付选择

我可以给你下面任意一种交付：

1. 📄 完整可直接运行全套源码（index.html + 所有js，sqlite-wasm版本，复制到文件夹就能跑）
2. 📜 单独输出 Electron better-sqlite3 版本脚手架
3. 🧩 优先单独把【通用CRUD引擎】抽成独立可复用模块
4. 📝 输出一份产品需求文档PRD，给这个本地应用技能写功能说明

你想要哪一个？