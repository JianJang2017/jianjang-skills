## ADDED Requirements

### Requirement: 自动识别运行模式
`App.DB.init()` SHALL 在页面以 http(s) 打开时请求 `GET /api/info`：返回 `mode: "lan"` 时使用 HttpAdapter；请求失败或返回其他模式时使用本地驱动（sqlite-wasm 或 sql.js）。Electron 环境 MUST 直接使用本地文件驱动，不发送该请求。

#### Scenario: 店员打开局域网地址
- **WHEN** 店员在浏览器中打开 `http://192.168.1.10:8000`
- **THEN** 应用使用 HttpAdapter，数据读写都经过服务端

#### Scenario: 单机启动
- **WHEN** 用户用不带 `--lan` 的 `serve.js` 打开应用
- **THEN** 应用使用本地驱动，与升级前行为一致

### Requirement: 接口一致性
HttpAdapter SHALL 实现 `all/get/run/exec/tx/exportBytes/importBytes/storageInfo`，签名和返回值与本地驱动一致，上层模块 MUST 不需要区分驱动。`tx(fn)` MUST 先调用 `/api/tx/begin`，`fn` 中的所有调用都带上 `tx_id`，`fn` 成功时提交，抛出异常时回滚。嵌套 `tx` MUST 复用外层事务。

#### Scenario: 事务中出错
- **WHEN** 保存销售单时触发器检测到库存不足并抛出异常
- **THEN** HttpAdapter 调用 rollback，服务端数据不变

### Requirement: 局域网登录流程
局域网模式下，`auth.js` SHALL 调用 `/api/login` 而不是在浏览器读取 `sys_user` 校验密码；Token 保存在 `sessionStorage`。接口返回 401 时 MUST 清除 Token 并回到登录页。数据库为空时 SHALL 显示首次初始化管理员页面，并调用 `/api/setup`。

#### Scenario: Token 过期
- **WHEN** 店员离开 8 小时后再次操作
- **THEN** 应用提示登录已过期并显示登录页

### Requirement: 网络错误提示
请求超时（30 秒）或服务端不可达时，系统 SHALL 显示“无法连接服务器”提示，不得把错误当作空数据显示；写操作失败 MUST 保留表单内容，方便用户重试。

#### Scenario: 服务端关闭
- **WHEN** 服务端电脑关机后店员点击保存
- **THEN** 弹出“无法连接服务器”，表单内容仍在

### Requirement: 局域网模式下的附件和迁移
局域网模式下，`App.Files` SHALL 使用 `/api/files` 实现。spec 增量迁移的预览和执行 MUST 只对管理员显示；迁移前备份 MUST 由服务端写到 `data/backups/`。

#### Scenario: 管理员执行迁移
- **WHEN** 重新生成应用后管理员首先登录
- **THEN** 管理员看到迁移预览，确认后服务端先备份再执行
