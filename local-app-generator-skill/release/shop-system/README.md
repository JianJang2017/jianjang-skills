# 小卖铺进销存管理系统

## 浏览器版运行方式

由于浏览器安全限制，直接双击 `index.html` 时 OPFS 可能不可用。建议启动本地 HTTP 服务：

```bash
./serve
```

或者：
```bash
node serve.js
```

然后访问 http://localhost:8000

首次打开会要求设置管理员账号和密码。

**注意**：如果提示 "node: command not found"，请先安装 Node.js (https://nodejs.org/)

## Electron 版运行方式

```bash
cd electron
npm install
npm start
```

数据库文件保存在系统用户数据目录（macOS: `~/Library/Application Support/local-app/`）。
