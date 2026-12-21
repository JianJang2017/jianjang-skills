## ADDED Requirements

### Requirement: 局域网模式启动
`node serve.js --lan [port]` SHALL 监听 `0.0.0.0`，用 `node:sqlite` 打开应用目录下的 `data/local_app.db`（不存在则创建），设置 `journal_mode=WAL`、`busy_timeout=5000`、`foreign_keys=ON`，启动时在控制台打印本机所有局域网 IPv4 访问地址。Node.js 版本低于 22.13 时 MUST 打印中文升级提示并以非 0 退出。不带 `--lan` 时 MUST 保持现有行为（只监听 `127.0.0.1`，不提供 `/api`）。

#### Scenario: 启动局域网服务
- **WHEN** 管理员在一台电脑上运行 `node serve.js --lan 8000`
- **THEN** 控制台显示 `http://192.168.x.x:8000` 等地址，同网段的其他电脑可以用浏览器访问

#### Scenario: Node 版本过低
- **WHEN** 在 Node.js 20 上运行 `node serve.js --lan`
- **THEN** 程序提示需要 Node.js 22.13 或更高版本并退出

### Requirement: 服务端登录与会话
服务端 SHALL 提供 `POST /api/login`，使用与前端相同的 PBKDF2-SHA256 参数校验 `sys_user` 中的密码；成功时返回 256 位随机 Token 和用户信息（不含密码哈希）。Token MUST 只保存在服务端内存中，8 小时无活动后过期，`POST /api/logout` 使其失效。同一 IP 连续 5 次登录失败后 MUST 锁定该 IP 5 分钟。数据库没有用户时，`POST /api/setup` SHALL 创建首个管理员，有用户后该接口 MUST 返回 403。

#### Scenario: 登录成功
- **WHEN** 店员在浏览器输入正确的用户名和密码
- **THEN** 前端拿到 Token，之后的请求都带上 `Authorization: Bearer <token>`

#### Scenario: 暴力尝试
- **WHEN** 同一 IP 连续 5 次输错密码
- **THEN** 第 6 次请求返回 429，提示 5 分钟后再试

### Requirement: 数据接口
服务端 SHALL 提供 `POST /api/query`（只读查询，返回行数组）、`POST /api/exec`（单条写语句，返回 `lastId`、`changes`）、`POST /api/tx/begin`、`POST /api/tx/commit`、`POST /api/tx/rollback`，以及 `GET /api/info`（返回模式、应用标题、服务端版本，无需鉴权）。除 `/api/info`、`/api/login`、`/api/setup` 外，所有接口 MUST 要求有效 Token。SQL 参数 MUST 以数组形式绑定。服务端 MUST 拒绝 `ATTACH`、`DETACH`、`VACUUM`、`load_extension` 和多条语句拼接；PRAGMA 只允许读取 `user_version`、`table_info`、`index_list`，以及由管理员设置 `user_version`，其余 PRAGMA（如 `journal_mode`、`foreign_keys`）一律拒绝，前端发出的 `PRAGMA foreign_keys` 由服务端忽略并返回成功。`/api/query` MUST 只接受 `stmt.readonly` 为真的语句。

#### Scenario: 拒绝危险语句
- **WHEN** 已登录客户端通过 `/api/exec` 发送 `ATTACH DATABASE '/etc/x' AS x`
- **THEN** 服务端返回 400，不执行该语句

#### Scenario: 未登录访问
- **WHEN** 请求 `/api/query` 时没有带 Token
- **THEN** 服务端返回 401

### Requirement: 服务端事务
`/api/tx/begin` SHALL 获取全局写锁并返回 `tx_id`；带有该 `tx_id` 的查询和写入 MUST 在写连接上执行，能读到本事务未提交的数据。其他客户端的读请求 MUST 在独立的只读连接上执行，只能看到已提交的数据；其他客户端的写请求和 `begin` MUST 排队等待，等待超过 10 秒返回 503。事务 15 秒内没有新请求时，服务端 MUST 自动回滚并释放锁。

#### Scenario: 两人同时保存
- **WHEN** 店员 A 的事务进行中，店员 B 提交保存
- **THEN** B 的请求在 A 提交后执行，两条记录都正确保存

#### Scenario: 客户端断线
- **WHEN** 客户端开启事务后网络中断
- **THEN** 15 秒后事务自动回滚，其他人可以继续保存

### Requirement: 服务端权限检查
服务端 SHALL 对写入 `sys_user`、`sys_menu`、`sys_object_meta`、`sys_setting` 的语句以及备份下载、还原接口要求管理员角色。对普通用户 MUST 在 `/api/query` 结果中移除 `pwd_hash`、`pwd_salt` 列。操作日志中的 `ip_info` MUST 由服务端填写客户端 IP。

#### Scenario: 普通用户修改元数据
- **WHEN** 普通用户的 Token 发送 `UPDATE sys_object_meta ...`
- **THEN** 服务端返回 403

### Requirement: 附件与备份接口
服务端 SHALL 提供 `PUT /api/files/:file_id`、`GET /api/files/:file_id`、`DELETE /api/files/:file_id`，文件存在 `data/attachments/YYYY-MM/` 下，`file_id` 格式与 P0 一致并做路径约束，单个文件大小 MUST 受字段 `maxSize` 上限约束（最大 50 MB）。管理员 SHALL 能通过 `GET /api/backup` 下载与单机版格式相同的 zip 备份。

#### Scenario: 上传附件
- **WHEN** 已登录用户在局域网模式下给记录上传图片
- **THEN** 文件保存在服务端 `data/attachments/` 下，其他用户可以预览

### Requirement: 安全边界说明
局域网模式启动时 SHALL 在控制台打印提示：仅适用于可信的内部网络，公网访问需前置 HTTPS 反向代理。服务端 MUST 不设置 `Access-Control-Allow-Origin`，只接受同源请求。

#### Scenario: 跨源请求
- **WHEN** 其他网站页面中的脚本向局域网服务发起带凭据的请求
- **THEN** 浏览器因为缺少 CORS 头而阻止读取响应，且请求没有 Token，返回 401
