# 客户管理系统

支持 Windows / macOS / Linux。所有命令都需要先安装 Node.js（https://nodejs.org/ ，LTS 版本）。

## Electron 桌面版

```bash
cd electron
npm install
npm start
```

数据库文件 `local_app.db` 默认位置：

- Windows：`%APPDATA%\app\`
- macOS：`~/Library/Application Support/app/`
- Linux：`~/.config/app/`

自定义数据目录：

```bash
npm start -- --data-dir="D:\data\shop"     # Windows
npm start -- --data-dir=~/data/shop          # macOS / Linux
```

也可以设置环境变量 `DATA_DIR`。

### 打包安装程序

```bash
npm run dist:win     # Windows：NSIS 安装包 + 免安装 exe
npm run dist:mac     # macOS：dmg + zip
npm run dist:linux   # Linux：AppImage + deb
```

产物在 `electron/dist/`。原生模块需要在目标系统上编译，请在对应系统上打包（Windows 包在 Windows 上打，依此类推），或使用 CI 分别构建。

**国内网络加速**：Electron 下载可能超时，可设置镜像：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
cd electron
npm install
npm run dist:mac
```
