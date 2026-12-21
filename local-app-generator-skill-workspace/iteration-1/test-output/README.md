# 订单管理系统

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
