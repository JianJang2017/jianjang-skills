# 药品库存管理系统

支持 Windows / macOS / Linux。所有命令都需要先安装 Node.js（https://nodejs.org/ ，LTS 版本）。

## 浏览器版

直接双击 `index.html` 时浏览器会限制 OPFS 存储，请启动本地服务：

| 系统 | 启动方式 |
|------|----------|
| Windows | 双击 `serve.cmd`，或在命令行执行 `serve.cmd` |
| macOS / Linux | 终端执行 `./serve` |
| 通用 | `node serve.js`（指定端口：`node serve.js 8080`） |

然后访问 http://127.0.0.1:8000 。首次打开会要求设置管理员账号和密码。

数据保存在浏览器本地（OPFS，旧浏览器回退到 IndexedDB），清除浏览器站点数据会丢失，请定期在「系统设置」中导出备份。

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
