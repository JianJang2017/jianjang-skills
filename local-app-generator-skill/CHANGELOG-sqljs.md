# Electron 版本改用 sql.js：无需编译工具，支持跨平台打包

## 改动概述

Electron 版本从 better-sqlite3（原生模块）改为 sql.js（WebAssembly），与浏览器版共用同一套数据库代码。

## 主要改动

### 1. Electron 主进程 (`electron/main.js`)
- 移除 better-sqlite3 依赖
- 只负责窗口管理和文件 I/O
- 通过 IPC 暴露 `store:load` / `store:save` / `store:info` / `store:openDir`
- 原子写入（临时文件 + rename），防止写到一半断电损坏数据
- 单实例锁，避免多窗口同时写数据库
- 支持 `--data-dir` 参数和 `~` 路径展开

### 2. Preload 脚本 (`electron/preload.js`)
- 暴露 `window.nativeStore` 接口给渲染进程

### 3. 数据库驱动 (`js/db.js`)
- 新增 `fileStore`：Electron 下通过 nativeStore 读写 .db 文件
- 删除 `createNativeDriver`（better-sqlite3 驱动）
- 统一使用 `createSqlJsDriver`，根据环境选择存储后端：
  - Electron: file (主进程文件 I/O)
  - 浏览器: OPFS 或 IndexedDB

### 4. 依赖清理 (`electron/package.json`)
- 删除 `better-sqlite3` 和 `@electron/rebuild`
- 删除 `postinstall` 脚本和 `asarUnpack` 配置
- Electron 升级到 33.0.0
- electron-builder 升级到 25.0.0

### 5. 文档更新
- SKILL.md / README.md / README.en.md / scripts/scaffold.js
- 改为"无需 C++ 编译工具"
- 打包说明：理论上可跨平台打包，推荐在目标系统上打

### 6. CI 配置 (`.github/workflows/build.yml`)
- GitHub Actions 自动打包 Windows / macOS / Linux 安装程序

## 优势

✅ **无编译依赖**：不再需要 Visual Studio / Xcode / build-essential  
✅ **代码统一**：浏览器版和 Electron 版共用数据库代码，减少维护成本  
✅ **打包简化**：理论上可在单台机器上打出所有平台的包（通过 CI 实现）  
✅ **数据安全**：原子写入，断电不损坏数据库  
✅ **降低门槛**：用户和开发者都无需配置 C++ 编译环境

## 权衡

⚠️ **写入性能**：sql.js 每次写入需序列化整个数据库（适合几千到几万条记录的小型应用）  
⚠️ **内存占用**：数据库完全加载在内存（几 MB 到几十 MB）

## 测试建议

1. 生成应用：`./scripts/scaffold spec.json my-app both`
2. 浏览器版：`cd my-app && ./serve`（或 Windows 双击 `serve.cmd`）
3. Electron 版：`cd my-app/electron && npm install && npm start`
4. 测试功能：登录、增删改查、导出/导入、关闭重启后数据持久化
5. 打包测试：`npm run dist:mac`（或 `dist:win` / `dist:linux`）

## Breaking Changes

无。生成的应用向后兼容，用户无感知。旧的 better-sqlite3 数据库可通过导出/导入迁移。
