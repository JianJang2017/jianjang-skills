/**
 * server/api.js - HTTP API 处理
 *
 * 路由：
 * - GET /api/info - 无需鉴权，返回模式、标题、是否新库
 * - POST /api/login - 登录
 * - POST /api/logout - 退出
 * - POST /api/setup - 首次初始化管理员
 * - POST /api/password - 修改密码
 * - POST /api/query - 只读查询
 * - POST /api/exec - 单条写语句
 * - POST /api/tx/begin - 开始事务
 * - POST /api/tx/commit - 提交事务
 * - POST /api/tx/rollback - 回滚事务
 * - PUT/GET/DELETE /api/files/:file_id - 附件
 * - GET /api/backup - 下载备份（管理员）
 * - POST /api/backup/pre-migrate - 迁移前备份（管理员）
 * - POST /api/restore - 还原备份（管理员）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 危险语句关键字
const DANGEROUS_KEYWORDS = ['ATTACH', 'DETACH', 'VACUUM'];
const DANGEROUS_FUNCTIONS = ['load_extension'];

// PRAGMA 白名单
const ALLOWED_PRAGMAS = [
  'user_version',
  'table_info',
  'index_list',
  'index_info',
  'foreign_key_list',
];

// 需要管理员权限的系统表
const ADMIN_TABLES = ['sys_user', 'sys_menu', 'sys_object_meta', 'sys_setting'];

// 需要移除的密码列
const PASSWORD_COLUMNS = ['pwd_hash', 'pwd_salt'];

// MCP 工具定义（只读）
const MCP_TOOLS = [
  {
    name: 'list_objects',
    description: '列出应用中所有启用的业务对象，返回对象标识、名称、类型和记录数。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'describe_object',
    description: '获取指定对象的详细定义，包括字段列表和汇总规则。',
    inputSchema: {
      type: 'object',
      properties: {
        object: { type: 'string', description: '对象标识 (object_key)' },
      },
      required: ['object'],
    },
  },
  {
    name: 'query_records',
    description: '结构化查询记录。支持筛选、指定返回字段。',
    inputSchema: {
      type: 'object',
      properties: {
        object: { type: 'string', description: '对象标识' },
        filters: {
          type: 'array',
          description: '筛选条件',
          items: {
            type: 'object',
            properties: {
              field: { type: 'string' },
              op: { type: 'string', enum: ['eq', 'contains', 'gt', 'lt'] },
              value: {},
            },
            required: ['field', 'op', 'value'],
          },
        },
        fields: { type: 'array', items: { type: 'string' }, description: '要返回的字段列表，空则返回全部' },
        limit: { type: 'number', description: '返回记录数，默认 100，最大 1000' },
        offset: { type: 'number', description: '偏移量' },
      },
      required: ['object'],
    },
  },
  {
    name: 'sql_query',
    description: '执行只读 SQL 查询。sys_object_data 表存储业务数据，data_json 字段包含 JSON 格式的记录。使用 json_extract(data_json, \'$.字段名\') 提取字段值。示例：SELECT id, json_extract(data_json, \'$.name\') AS name FROM sys_object_data WHERE object_key=\'customer\'',
    inputSchema: {
      type: 'object',
      properties: {
        sql: { type: 'string', description: 'SELECT 或 WITH 语句' },
      },
      required: ['sql'],
    },
  },
];

class Api {
  constructor(store, auth, appDir) {
    this.store = store;
    this.auth = auth;
    this.appDir = appDir;
    this.dataDir = path.join(appDir, 'data');
    this.attachmentsDir = path.join(this.dataDir, 'attachments');
    this.backupsDir = path.join(this.dataDir, 'backups');
  }

  /**
   * 确保目录存在。
   */
  ensureDir(dir) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  /**
   * 获取客户端 IP。
   */
  getClientIp(req) {
    return req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
      req.socket.remoteAddress || '';
  }

  /**
   * 解析 JSON body。
   */
  async parseBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString();
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch (e) {
          reject(new Error('Invalid JSON'));
        }
      });
      req.on('error', reject);
    });
  }

  /**
   * 解析 multipart body（用于附件上传）。
   */
  async parseMultipart(req) {
    const boundary = req.headers['content-type']?.match(/boundary=(.+)/)?.[1];
    if (!boundary) throw new Error('No boundary');

    return new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const parts = this._parseMultipartBuffer(buffer, boundary);
        resolve(parts);
      });
      req.on('error', reject);
    });
  }

  _parseMultipartBuffer(buffer, boundary) {
    const parts = {};
    const boundaryBuf = Buffer.from(`--${boundary}`);
    let start = buffer.indexOf(boundaryBuf) + boundaryBuf.length + 2; // skip \r\n

    while (start < buffer.length) {
      const end = buffer.indexOf(boundaryBuf, start);
      if (end === -1) break;

      const partBuf = buffer.slice(start, end - 2); // remove trailing \r\n
      const headerEnd = partBuf.indexOf('\r\n\r\n');
      if (headerEnd === -1) {
        start = end + boundaryBuf.length + 2;
        continue;
      }

      const headerStr = partBuf.slice(0, headerEnd).toString();
      const body = partBuf.slice(headerEnd + 4);

      // 解析 headers
      const headers = {};
      for (const line of headerStr.split('\r\n')) {
        const match = /^([^:]+):\s*(.+)$/.exec(line);
        if (match) headers[match[1].toLowerCase()] = match[2];
      }

      const disposition = headers['content-disposition'] || '';
      const nameMatch = /name="([^"]+)"/.exec(disposition);
      const filenameMatch = /filename="([^"]+)"/.exec(disposition);

      if (nameMatch) {
        parts[nameMatch[1]] = {
          data: body,
          filename: filenameMatch ? filenameMatch[1] : null,
          contentType: headers['content-type'] || 'application/octet-stream',
        };
      }

      start = end + boundaryBuf.length + 2;
    }

    return parts;
  }

  /**
   * 发送 JSON 响应。
   */
  sendJson(res, code, data) {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    });
    res.end(JSON.stringify(data));
  }

  /**
   * 发送错误响应。
   */
  sendError(res, code, message, extra = {}) {
    this.sendJson(res, code, { error: message, ...extra });
  }

  /**
   * 验证 Token，返回用户信息。
   */
  validateAuth(req) {
    const authHeader = req.headers['authorization'] || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    return this.auth.validateToken(token);
  }

  /**
   * 要求管理员权限。
   */
  requireAdmin(user, res) {
    if (!user || user.role !== 'admin') {
      this.sendError(res, 403, '需要管理员权限');
      return false;
    }
    return true;
  }

  /**
   * 验证 SQL 语句安全性。
   */
  validateSql(sql, isWrite = false) {
    const upperSql = sql.trim().toUpperCase();
    const firstKeyword = upperSql.split(/\s+/)[0];

    // 拒绝危险关键字
    for (const kw of DANGEROUS_KEYWORDS) {
      if (firstKeyword === kw) {
        throw new Error(`不允许执行 ${kw} 语句`);
      }
    }

    // 拒绝危险函数
    for (const fn of DANGEROUS_FUNCTIONS) {
      if (sql.includes(`${fn}(`)) {
        throw new Error(`不允许调用 ${fn} 函数`);
      }
    }

    // 拒绝多语句
    const stmtCount = sql.split(';').filter((s) => s.trim()).length;
    if (stmtCount > 1) {
      throw new Error('不允许执行多条语句');
    }

    // PRAGMA 检查
    if (firstKeyword === 'PRAGMA') {
      const pragmaName = upperSql.replace(/^PRAGMA\s+/i, '').split(/[=(\s]/)[0].toLowerCase();
      // 允许读取白名单中的 PRAGMA
      const isReadPragma = ALLOWED_PRAGMAS.some((p) => pragmaName.startsWith(p));
      // user_version 赋值需要管理员（在后面检查）
      const isSetUserVersion = pragmaName === 'user_version' && sql.includes('=');

      if (!isReadPragma && !isSetUserVersion) {
        throw new Error(`不允许执行 PRAGMA ${pragmaName}`);
      }

      return { isPragma: true, pragmaName, isSetUserVersion };
    }

    // 检查是否为只读语句
    const isReadonly = ['SELECT', 'WITH', 'PRAGMA'].includes(firstKeyword);

    if (isWrite && isReadonly) {
      throw new Error('该接口只接受写语句');
    }

    if (!isWrite && !isReadonly) {
      throw new Error('该接口只接受查询语句');
    }

    return { isPragma: false, isReadonly };
  }

  /**
   * 提取写语句的目标表名。
   */
  extractTargetTable(sql) {
    const match = /^\s*(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+["`]?(\w+)["`]?/i.exec(sql);
    return match ? match[1].toLowerCase() : null;
  }

  /**
   * 从查询结果中移除密码列。
   */
  removePasswordColumns(rows) {
    if (!Array.isArray(rows)) return rows;
    return rows.map((row) => {
      const clean = { ...row };
      for (const col of PASSWORD_COLUMNS) {
        delete clean[col];
      }
      return clean;
    });
  }

  /**
   * 处理 API 请求。
   */
  async handle(req, res, urlPath) {
    const method = req.method;
    const ip = this.getClientIp(req);

    try {
      // MCP HTTP 端点（无需鉴权，只读）
      if (urlPath === '/mcp' && method === 'POST') {
        return await this.handleMcpRequest(req, res);
      }

      // GET /api/info - 无需鉴权
      if (urlPath === '/api/info' && method === 'GET') {
        return this.handleInfo(req, res);
      }

      // POST /api/login
      if (urlPath === '/api/login' && method === 'POST') {
        return await this.handleLogin(req, res, ip);
      }

      // POST /api/setup
      if (urlPath === '/api/setup' && method === 'POST') {
        return await this.handleSetup(req, res, ip);
      }

      // 以下接口需要鉴权
      const user = this.validateAuth(req);
      if (!user) {
        return this.sendError(res, 401, '未登录或 Token 已过期');
      }

      // POST /api/logout
      if (urlPath === '/api/logout' && method === 'POST') {
        return this.handleLogout(req, res, user);
      }

      // POST /api/password
      if (urlPath === '/api/password' && method === 'POST') {
        return await this.handlePassword(req, res, user);
      }

      // POST /api/query
      if (urlPath === '/api/query' && method === 'POST') {
        return await this.handleQuery(req, res, user, ip);
      }

      // POST /api/exec
      if (urlPath === '/api/exec' && method === 'POST') {
        return await this.handleExec(req, res, user, ip);
      }

      // POST /api/tx/begin
      if (urlPath === '/api/tx/begin' && method === 'POST') {
        return await this.handleTxBegin(req, res, user);
      }

      // POST /api/tx/commit
      if (urlPath === '/api/tx/commit' && method === 'POST') {
        return await this.handleTxCommit(req, res, user);
      }

      // POST /api/tx/rollback
      if (urlPath === '/api/tx/rollback' && method === 'POST') {
        return await this.handleTxRollback(req, res, user);
      }

      // 附件接口
      if (urlPath.startsWith('/api/files/')) {
        return await this.handleFiles(req, res, urlPath, user, ip);
      }

      // 备份接口
      if (urlPath === '/api/backup' && method === 'GET') {
        return await this.handleBackup(req, res, user);
      }
      if (urlPath === '/api/backup/pre-migrate' && method === 'POST') {
        return await this.handlePreMigrateBackup(req, res, user);
      }
      if (urlPath === '/api/restore' && method === 'POST') {
        return await this.handleRestore(req, res, user, ip);
      }

      this.sendError(res, 404, 'Not Found');
    } catch (err) {
      if (err.code === 'BUSY') {
        this.sendError(res, 503, err.message);
      } else if (err.code === 'TX_NOT_FOUND') {
        this.sendError(res, 400, err.message);
      } else {
        console.error('API Error:', err);
        this.sendError(res, 500, err.message || 'Internal Server Error');
      }
    }
  }

  /**
   * 处理 MCP HTTP 请求（无需鉴权，只读）
   */
  async handleMcpRequest(req, res) {
    if (req.method !== 'POST') {
      return this.sendError(res, 405, 'Method Not Allowed');
    }
    return await this.handleMcp(req, res);
  }

  async handleInfo(req, res) {
    const titleRow = this.store.queryOne("SELECT setting_value FROM sys_setting WHERE setting_key='app_title'");
    const title = titleRow ? titleRow.setting_value : '';
    // 判断是否需要初始化：没有启用的用户就算新库
    const userRow = this.store.queryOne("SELECT COUNT(*) AS c FROM sys_user WHERE enable = 1 AND pwd_hash <> ''");
    const isNew = !userRow || Number(userRow.c) === 0;

    this.sendJson(res, 200, {
      mode: 'lan',
      title,
      isNew,
      version: '1.0.0',
    });
  }

  async handleLogin(req, res, ip) {
    // 检查 IP 锁定
    if (this.auth.checkIpLock(ip)) {
      return this.sendError(res, 429, '登录尝试次数过多，请 5 分钟后再试');
    }

    const body = await this.parseBody(req);
    const { username, password } = body;

    if (!username || !password) {
      return this.sendError(res, 400, '请输入用户名和密码');
    }

    const user = await this.auth.getUser(username);
    if (!user || !this.auth.verifyPassword(password, user)) {
      this.auth.recordFailedAttempt(ip);
      return this.sendError(res, 401, '用户名或密码错误');
    }

    if (!user.enable) {
      return this.sendError(res, 403, '账号已停用');
    }

    this.auth.clearFailedAttempts(ip);
    const token = this.auth.createToken(user.id, user.username, user.role);

    // 记录登录日志
    this._logOperation(user.id, user.username, 'login', null, null, `${user.username} 登录`, ip);

    this.sendJson(res, 200, {
      token,
      user: { id: user.id, username: user.username, nickname: user.nickname, role: user.role },
    });
  }

  async handleSetup(req, res, ip) {
    // 检查是否已有用户
    if (await this.auth.hasActiveUsers()) {
      return this.sendError(res, 403, '管理员已存在');
    }

    const body = await this.parseBody(req);
    const { username, password, nickname } = body;

    if (!username || !password) {
      return this.sendError(res, 400, '请输入用户名和密码');
    }

    try {
      const userId = await this.auth.createAdmin(username, password, nickname);
      const token = this.auth.createToken(userId, username, 'admin');

      // 记录日志
      this._logOperation(userId, username, 'login', null, null, `初始化管理员 ${username} 并登录`, ip);

      this.sendJson(res, 200, {
        token,
        user: { id: userId, username, nickname: nickname || username, role: 'admin' },
      });
    } catch (err) {
      this.sendError(res, 400, err.message);
    }
  }

  handleLogout(req, res, user) {
    const authHeader = req.headers['authorization'] || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (token) this.auth.destroyToken(token);

    this._logOperation(user.id, user.username, 'logout', null, null, `${user.username} 退出`, this.getClientIp(req));

    this.sendJson(res, 200, { ok: true });
  }

  async handlePassword(req, res, user) {
    const body = await this.parseBody(req);
    const { oldPassword, newPassword } = body;

    if (!oldPassword || !newPassword) {
      return this.sendError(res, 400, '请输入原密码和新密码');
    }

    const dbUser = await this.auth.getUserById(user.id);
    if (!dbUser || !this.auth.verifyPassword(oldPassword, dbUser)) {
      return this.sendError(res, 400, '原密码错误');
    }

    try {
      await this.auth.updatePassword(user.id, newPassword);
      this._logOperation(user.id, user.username, 'user', user.id, `${user.username} 修改了自己的密码`, this.getClientIp(req));
      this.sendJson(res, 200, { ok: true });
    } catch (err) {
      this.sendError(res, 400, err.message);
    }
  }

  async handleQuery(req, res, user, ip) {
    const body = await this.parseBody(req);
    const { sql, params, tx_id } = body;

    if (!sql) {
      return this.sendError(res, 400, '缺少 sql 参数');
    }

    try {
      const validation = this.validateSql(sql, false);

      let rows;
      if (tx_id) {
        rows = this.store.queryInTx(tx_id, sql, params);
      } else {
        rows = this.store.query(sql, params);
      }

      // 移除密码列（对普通用户）
      if (user.role !== 'admin') {
        rows = this.removePasswordColumns(rows);
      }

      this.sendJson(res, 200, { rows });
    } catch (err) {
      this.sendError(res, 400, err.message);
    }
  }

  async handleExec(req, res, user, ip) {
    const body = await this.parseBody(req);
    const { sql, params, tx_id } = body;

    if (!sql) {
      return this.sendError(res, 400, '缺少 sql 参数');
    }

    try {
      const validation = this.validateSql(sql, true);

      // 检查是否需要管理员权限
      const targetTable = this.extractTargetTable(sql);
      if (targetTable && ADMIN_TABLES.includes(targetTable.toLowerCase())) {
        if (user.role !== 'admin') {
          return this.sendError(res, 403, `修改 ${targetTable} 需要管理员权限`);
        }
      }

      // PRAGMA user_version 赋值需要管理员
      if (validation.isPragma && validation.isSetUserVersion && user.role !== 'admin') {
        return this.sendError(res, 403, '设置 user_version 需要管理员权限');
      }

      // foreign_keys 由服务端控制，忽略客户端设置
      if (validation.isPragma && validation.pragmaName === 'foreign_keys') {
        return this.sendJson(res, 200, { changes: 0, lastId: 0 });
      }

      const result = await this.store.execInTx(tx_id, sql, params);

      // 记录操作日志
      const logType = this._getLogType(sql);
      if (logType) {
        this._logOperation(user.id, user.username, logType, null, null, sql.substring(0, 200), ip);
      }

      this.sendJson(res, 200, { changes: result.changes, lastId: Number(result.lastId) });
    } catch (err) {
      this.sendError(res, 400, err.message);
    }
  }

  async handleTxBegin(req, res, user) {
    const txId = await this.store.beginTx();
    this.sendJson(res, 200, { tx_id: txId });
  }

  async handleTxCommit(req, res, user) {
    const body = await this.parseBody(req);
    const { tx_id } = body;
    if (!tx_id) {
      return this.sendError(res, 400, '缺少 tx_id 参数');
    }
    await this.store.commitTx(tx_id);
    this.sendJson(res, 200, { ok: true });
  }

  async handleTxRollback(req, res, user) {
    const body = await this.parseBody(req);
    const { tx_id } = body;
    if (!tx_id) {
      return this.sendError(res, 400, '缺少 tx_id 参数');
    }
    await this.store.rollbackTx(tx_id);
    this.sendJson(res, 200, { ok: true });
  }

  async handleFiles(req, res, urlPath, user, ip) {
    const parts = urlPath.split('/');
    const fileId = parts[3];

    if (!fileId || !/^[\w-]+$/.test(fileId)) {
      return this.sendError(res, 400, '无效的文件 ID');
    }

    if (req.method === 'PUT') {
      return await this._handleFileUpload(req, res, fileId, user, ip);
    } else if (req.method === 'GET') {
      return await this._handleFileDownload(req, res, fileId);
    } else if (req.method === 'DELETE') {
      return await this._handleFileDelete(req, res, fileId, user, ip);
    }

    this.sendError(res, 405, 'Method Not Allowed');
  }

  async _handleFileUpload(req, res, fileId, user, ip) {
    this.ensureDir(this.attachmentsDir);

    // 解析 multipart
    const maxSize = 50 * 1024 * 1024; // 50 MB
    const parts = await this.parseMultipart(req);
    const filePart = parts.file;

    if (!filePart || !filePart.data) {
      return this.sendError(res, 400, '缺少文件数据');
    }

    if (filePart.data.length > maxSize) {
      return this.sendError(res, 400, `文件大小超过 ${maxSize / 1024 / 1024} MB 限制`);
    }

    // 按月份存储
    const now = new Date();
    const monthDir = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const targetDir = path.join(this.attachmentsDir, monthDir);
    this.ensureDir(targetDir);

    const filePath = path.join(targetDir, fileId);
    fs.writeFileSync(filePath, filePart.data);

    this._logOperation(user.id, user.username, 'upload', null, null, `上传附件 ${fileId}`, ip);

    this.sendJson(res, 200, {
      file_id: fileId,
      name: filePart.filename,
      size: filePart.data.length,
      mime: filePart.contentType,
      path: `${monthDir}/${fileId}`,
    });
  }

  async _handleFileDownload(req, res, fileId) {
    // 从数据库查找文件路径
    const row = this.store.queryOne('SELECT path, mime, name FROM sys_attachment WHERE file_id=?', [fileId]);
    if (!row) {
      return this.sendError(res, 404, '文件不存在');
    }

    const filePath = path.join(this.attachmentsDir, row.path);
    if (!fs.existsSync(filePath)) {
      return this.sendError(res, 404, '文件不存在');
    }

    res.writeHead(200, {
      'Content-Type': row.mime || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${encodeURIComponent(row.name || fileId)}"`,
    });
    fs.createReadStream(filePath).pipe(res);
  }

  async _handleFileDelete(req, res, fileId, user, ip) {
    const row = this.store.queryOne('SELECT path FROM sys_attachment WHERE file_id=?', [fileId]);
    if (row && row.path) {
      const filePath = path.join(this.attachmentsDir, row.path);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    this._logOperation(user.id, user.username, 'delete', null, null, `删除附件 ${fileId}`, ip);

    this.sendJson(res, 200, { ok: true });
  }

  async handleBackup(req, res, user) {
    if (!this.requireAdmin(user, res)) return;

    // 创建备份
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupName = `backup-${timestamp}.db`;
    const backupPath = path.join(this.backupsDir, backupName);
    this.ensureDir(this.backupsDir);

    // 使用 VACUUM INTO 创建完整备份
    this.store.writer.prepare(`VACUUM INTO ?`).run(backupPath);

    // 返回备份文件
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${backupName}"`,
    });
    fs.createReadStream(backupPath).pipe(res);
  }

  async handlePreMigrateBackup(req, res, user) {
    if (!this.requireAdmin(user, res)) return;

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupName = `pre-migrate-${timestamp}.db`;
    const backupPath = path.join(this.backupsDir, backupName);
    this.ensureDir(this.backupsDir);

    this.store.writer.prepare(`VACUUM INTO ?`).run(backupPath);

    this._logOperation(user.id, user.username, 'backup', null, null, `迁移前备份: ${backupName}`, this.getClientIp(req));

    this.sendJson(res, 200, { ok: true, backup: backupName });
  }

  async handleRestore(req, res, user, ip) {
    if (!this.requireAdmin(user, res)) return;

    const parts = await this.parseMultipart(req);
    const filePart = parts.file;

    if (!filePart || !filePart.data) {
      return this.sendError(res, 400, '缺少备份文件');
    }

    // 先备份当前数据库
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const preRestorePath = path.join(this.backupsDir, `pre-restore-${timestamp}.db`);
    this.ensureDir(this.backupsDir);
    this.store.writer.prepare(`VACUUM INTO ?`).run(preRestorePath);

    // 写入新数据库到临时文件
    const tempPath = this.store.dbPath + '.tmp';
    fs.writeFileSync(tempPath, filePart.data);

    // 关闭当前连接
    this.store.close();

    // 替换数据库文件
    fs.renameSync(tempPath, this.store.dbPath);

    // 重新打开
    await this.store.open();

    this._logOperation(user.id, user.username, 'restore', null, null, `还原备份`, ip);

    this.sendJson(res, 200, { ok: true });
  }

  _logOperation(userId, username, type, recordId, content, ip) {
    try {
      this.store.writer.prepare(
        'INSERT INTO sys_operation_log(user_id, username, operate_type, record_id, content, ip_info) VALUES(?, ?, ?, ?, ?, ?)'
      ).run(userId, username, type, recordId, content, ip);
    } catch (e) {
      console.error('Failed to log operation:', e);
    }
  }

  _getLogType(sql) {
    const keyword = sql.trim().split(/\s+/)[0].toUpperCase();
    switch (keyword) {
      case 'INSERT': return 'create';
      case 'UPDATE': return 'update';
      case 'DELETE': return 'delete';
      default: return null;
    }
  }

  // ==================== MCP 工具实现 ====================

  /**
   * MCP: 列出所有对象
   */
  mcpListObjects() {
    const rows = this.store.query(`
      SELECT m.object_key, m.object_name, m.description, m.object_type, m.parent_key,
        (SELECT COUNT(*) FROM sys_object_data d WHERE d.object_key = m.object_key) AS record_count
      FROM sys_object_meta m
      WHERE m.enable = 1
      ORDER BY m.object_type, m.object_name
    `);

    return {
      objects: rows.map((r) => ({
        key: r.object_key,
        name: r.object_name,
        description: r.description || '',
        type: r.object_type,
        parent: r.parent_key || null,
        recordCount: r.record_count,
      })),
    };
  }

  /**
   * MCP: 获取对象详情
   */
  mcpDescribeObject(objectKey) {
    const meta = this.store.queryOne('SELECT * FROM sys_object_meta WHERE object_key = ?', [objectKey]);
    if (!meta) {
      throw new Error(`对象 "${objectKey}" 不存在`);
    }

    const fields = JSON.parse(meta.field_json || '[]');
    const rules = JSON.parse(meta.rules_json || '[]');

    return {
      key: meta.object_key,
      name: meta.object_name,
      description: meta.description || '',
      type: meta.object_type,
      parent: meta.parent_key || null,
      displayField: meta.display_field || '',
      minRows: meta.min_rows || 0,
      fields: fields.map((f) => ({
        key: f.field_key,
        label: f.label,
        type: f.type,
        required: f.required || false,
        readonly: f.readonly || false,
        options: f.options || null,
        refObject: f.ref_object || null,
        description: f.description || '',
      })),
      rules: rules,
    };
  }

  /**
   * MCP: 结构化查询记录
   */
  mcpQueryRecords(params) {
    const { object, filters = [], fields = [], limit = 100, offset = 0 } = params;

    const meta = this.store.queryOne('SELECT * FROM sys_object_meta WHERE object_key = ?', [object]);
    if (!meta) {
      throw new Error(`对象 "${object}" 不存在`);
    }

    const allFields = JSON.parse(meta.field_json || '[]');
    const selectFields = fields.length > 0
      ? fields.map((f) => `json_extract(data_json, '$.${f}') AS "${f}"`)
      : allFields.filter((f) => !f.deprecated).map((f) => `json_extract(data_json, '$.${f.field_key}') AS "${f.field_key}"`);

    let sql = `SELECT id, ${selectFields.join(', ')} FROM sys_object_data WHERE object_key = ?`;
    const args = [object];

    for (const f of filters) {
      const val = `json_extract(data_json, '$.${f.field}')`;
      if (f.op === 'eq') {
        sql += ` AND ${val} = ?`;
        args.push(f.value);
      } else if (f.op === 'contains') {
        sql += ` AND ${val} LIKE ?`;
        args.push(`%${f.value}%`);
      } else if (f.op === 'gt') {
        sql += ` AND ${val} > ?`;
        args.push(f.value);
      } else if (f.op === 'lt') {
        sql += ` AND ${val} < ?`;
        args.push(f.value);
      }
    }

    const effectiveLimit = Math.min(Math.max(1, limit), 1000);
    sql += ` LIMIT ? OFFSET ?`;
    args.push(effectiveLimit, offset);

    const rows = this.store.query(sql, args);
    return { records: rows, count: rows.length, limit: effectiveLimit };
  }

  /**
   * MCP: 执行只读 SQL
   */
  mcpSqlQuery(sql) {
    const trimmed = sql.trim().toUpperCase();
    if (!trimmed.startsWith('SELECT') && !trimmed.startsWith('WITH')) {
      throw new Error('只允许执行 SELECT 或 WITH 语句');
    }

    const stmtCount = sql.split(';').filter((s) => s.trim()).length;
    if (stmtCount > 1) {
      throw new Error('不允许执行多条语句');
    }

    const rows = this.store.query(sql);
    const truncated = rows.length > 1000;
    return {
      rows: this.removePasswordColumns(truncated ? rows.slice(0, 1000) : rows),
      count: rows.length,
      truncated,
    };
  }

  /**
   * 处理 MCP JSON-RPC 请求
   */
  async handleMcp(req, res) {
    const body = await this.parseBody(req);
    const { id, method, params } = body;

    try {
      if (method === 'initialize') {
        const titleRow = this.store.queryOne("SELECT setting_value FROM sys_setting WHERE setting_key='app_title'");
        const title = titleRow ? titleRow.setting_value : '本地应用';

        // 更新工具描述中的应用名称
        const tools = MCP_TOOLS.map((t) => ({
          ...t,
          description: t.description.replace('应用', `应用"${title}"`),
        }));

        return this.sendJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'local-app-mcp', version: '1.0.0' },
          },
        });
      }

      if (method === 'tools/list') {
        return this.sendJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOLS },
        });
      }

      if (method === 'tools/call') {
        const { name, arguments: args } = params;
        let result;

        if (name === 'list_objects') {
          result = this.mcpListObjects();
        } else if (name === 'describe_object') {
          result = this.mcpDescribeObject(args.object);
        } else if (name === 'query_records') {
          result = this.mcpQueryRecords(args);
        } else if (name === 'sql_query') {
          result = this.mcpSqlQuery(args.sql);
        } else {
          throw new Error(`未知工具: ${name}`);
        }

        return this.sendJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          },
        });
      }

      // notifications/initialized 等通知不需要响应
      if (method && method.startsWith('notifications/')) {
        return this.sendJson(res, 200, { jsonrpc: '2.0', id, result: {} });
      }

      throw new Error(`未知方法: ${method}`);
    } catch (err) {
      return this.sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: err.message },
      });
    }
  }
}

module.exports = { Api };
