/*
 * Electron 主进程：负责窗口、数据库文件、附件和迁移前备份的读写。
 * SQLite 在渲染进程里用 sql.js(wasm) 运行，与浏览器版共用同一套代码，
 * 主进程不含任何原生模块，因此三个系统都无需 C++ 编译工具即可安装和打包。
 *
 * 同时提供本地 MCP HTTP 服务器（127.0.0.1:7799），供 Claude Code 等 AI 工具查询数据。
 */
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');

const DB_FILE = 'local_app.db';
const MCP_PORT = 7799; // MCP 服务器端口
let mainWindow = null;
let mcpServer = null;

// 展开 ~ 为用户主目录（--data-dir=~/x 这种写法 shell 不会自动展开）
function expandHome(p) {
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(1));
  return p;
}

// 数据目录优先级：--data-dir 参数 > DATA_DIR 环境变量 > 系统用户数据目录
//   默认：macOS ~/Library/Application Support/<app>，Windows %APPDATA%\<app>，Linux ~/.config/<app>
function getDataDir() {
  const argv = process.argv;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--data-dir=')) return path.resolve(expandHome(arg.slice('--data-dir='.length)));
    if (arg === '--data-dir' && argv[i + 1]) return path.resolve(expandHome(argv[i + 1]));
  }
  if (process.env.DATA_DIR) return path.resolve(expandHome(process.env.DATA_DIR));
  return app.getPath('userData');
}

let dataDir = null;
let dbPath = null;

// 原子写入：先写临时文件再改名替换，写到一半断电也不会损坏原数据库
function atomicWrite(file, buf) {
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, buf);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

ipcMain.handle('store:info', () => ({ dbPath, dataDir }));

ipcMain.handle('store:load', () => {
  if (!fs.existsSync(dbPath)) return null;
  const buf = fs.readFileSync(dbPath);
  return buf.length ? new Uint8Array(buf) : null;
});

ipcMain.handle('store:save', (event, bytes) => {
  if (!(bytes instanceof Uint8Array)) throw new Error('无效的数据');
  atomicWrite(dbPath, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
});

ipcMain.handle('store:openDir', () => shell.openPath(dataDir));

/* ---------- 附件与迁移前备份：渲染进程只能传 file_id / 备份文件名，路径由主进程计算 ---------- */
const FILE_ID_RE = /^\d{6}-[0-9a-f]{32}$/;
const BACKUP_RE = /^pre-migrate-\d{8}-\d{6}\.db$/;

/** 计算的路径必须仍在 base 目录内，防止 ../ 越界 */
function inside(base, file) {
  const resolved = path.resolve(file);
  const root = path.resolve(base) + path.sep;
  if (!resolved.startsWith(root)) throw new Error('路径越界');
  return resolved;
}
function attachmentPath(id) {
  if (typeof id !== 'string' || !FILE_ID_RE.test(id)) throw new Error('无效的附件标识');
  const base = path.join(dataDir, 'attachments');
  return inside(base, path.join(base, `${id.slice(0, 4)}-${id.slice(4, 6)}`, id));
}
function backupPath(name) {
  if (typeof name !== 'string' || !BACKUP_RE.test(name)) throw new Error('无效的备份文件名');
  const base = path.join(dataDir, 'backups');
  return inside(base, path.join(base, name));
}
function toBuffer(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error('无效的数据');
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
function writeIn(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, toBuffer(bytes));
}
function readOrNull(file) {
  return fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : null;
}

ipcMain.handle('file:save', (event, id, bytes) => writeIn(attachmentPath(id), bytes));
ipcMain.handle('file:load', (event, id) => readOrNull(attachmentPath(id)));
ipcMain.handle('file:remove', (event, id) => fs.rmSync(attachmentPath(id), { force: true }));
ipcMain.handle('file:list', () => {
  const base = path.join(dataDir, 'attachments');
  if (!fs.existsSync(base)) return [];
  const out = [];
  for (const month of fs.readdirSync(base)) {
    const dir = path.join(base, month);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const name of fs.readdirSync(dir)) {
      if (FILE_ID_RE.test(name)) out.push({ file_id: name, size: fs.statSync(path.join(dir, name)).size });
    }
  }
  return out;
});

ipcMain.handle('backup:save', (event, name, bytes) => writeIn(backupPath(name), bytes));
ipcMain.handle('backup:load', (event, name) => readOrNull(backupPath(name)));
ipcMain.handle('backup:remove', (event, name) => fs.rmSync(backupPath(name), { force: true }));
ipcMain.handle('backup:list', () => {
  const base = path.join(dataDir, 'backups');
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).filter((n) => BACKUP_RE.test(n)).map((name) => ({ name, size: fs.statSync(path.join(base, name)).size }));
});

/* ---------- MCP HTTP 服务器（只读，供 Claude Code 等 AI 工具查询） ---------- */
let mcpDb = null;

// MCP 工具定义
const MCP_TOOLS = [
  { name: 'list_objects', description: '列出应用中所有启用的业务对象', inputSchema: { type: 'object', properties: {} } },
  { name: 'describe_object', description: '获取对象详细定义（字段、规则）', inputSchema: { type: 'object', properties: { object: { type: 'string' } }, required: ['object'] } },
  { name: 'query_records', description: '结构化查询记录', inputSchema: { type: 'object', properties: { object: { type: 'string' }, filters: { type: 'array' }, fields: { type: 'array' }, limit: { type: 'number' }, offset: { type: 'number' } }, required: ['object'] } },
  { name: 'sql_query', description: "执行只读 SQL。用 json_extract(data_json, '$.字段') 提取字段", inputSchema: { type: 'object', properties: { sql: { type: 'string' } }, required: ['sql'] } },
];

function openMcpDb() {
  if (mcpDb) return mcpDb;
  try {
    const { DatabaseSync } = require('node:sqlite');
    mcpDb = new DatabaseSync(dbPath, { readOnly: true });
    return mcpDb;
  } catch (e) {
    console.warn('MCP: node:sqlite 不可用，需要 Node.js >= 22.13');
    return null;
  }
}

function mcpQuery(sql, params = []) {
  const db = openMcpDb();
  if (!db) throw new Error('数据库未就绪');
  const stmt = db.prepare(sql);
  return params.length ? stmt.all(...params) : stmt.all();
}

function mcpQueryOne(sql, params = []) {
  const db = openMcpDb();
  if (!db) throw new Error('数据库未就绪');
  const stmt = db.prepare(sql);
  return params.length ? stmt.get(...params) : stmt.get();
}

function mcpRemovePasswordColumns(rows) {
  return rows.map(r => { const c = { ...r }; delete c.pwd_hash; delete c.pwd_salt; return c; });
}

function handleMcpRequest(body) {
  const { id, method, params } = body;
  try {
    if (method === 'initialize') {
      return { jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'local-app-electron-mcp', version: '1.0.0' } } };
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
    }
    if (method === 'tools/call') {
      const { name, arguments: args } = params;
      let result;
      if (name === 'list_objects') {
        const rows = mcpQuery("SELECT m.object_key, m.object_name, m.description, m.object_type, m.parent_key, (SELECT COUNT(*) FROM sys_object_data d WHERE d.object_key = m.object_key) AS record_count FROM sys_object_meta m WHERE m.enable = 1 ORDER BY m.object_type, m.object_name");
        result = { objects: rows.map(r => ({ key: r.object_key, name: r.object_name, description: r.description || '', type: r.object_type, parent: r.parent_key, recordCount: r.record_count })) };
      } else if (name === 'describe_object') {
        const meta = mcpQueryOne('SELECT * FROM sys_object_meta WHERE object_key = ?', [args.object]);
        if (!meta) throw new Error(`对象 "${args.object}" 不存在`);
        result = { key: meta.object_key, name: meta.object_name, fields: JSON.parse(meta.field_json || '[]'), rules: JSON.parse(meta.rules_json || '[]') };
      } else if (name === 'query_records') {
        const { object, filters = [], fields = [], limit = 100, offset = 0 } = args;
        const meta = mcpQueryOne('SELECT * FROM sys_object_meta WHERE object_key = ?', [object]);
        if (!meta) throw new Error(`对象 "${object}" 不存在`);
        const allFields = JSON.parse(meta.field_json || '[]');
        const sel = fields.length ? fields.map(f => `json_extract(data_json, '$.${f}') AS "${f}"`) : allFields.filter(f => !f.deprecated).map(f => `json_extract(data_json, '$.${f.field_key}') AS "${f.field_key}"`);
        let sql = `SELECT id, ${sel.join(', ')} FROM sys_object_data WHERE object_key = ?`;
        const sqlArgs = [object];
        for (const f of filters) {
          const v = `json_extract(data_json, '$.${f.field}')`;
          if (f.op === 'eq') { sql += ` AND ${v} = ?`; sqlArgs.push(f.value); }
          else if (f.op === 'contains') { sql += ` AND ${v} LIKE ?`; sqlArgs.push(`%${f.value}%`); }
          else if (f.op === 'gt') { sql += ` AND ${v} > ?`; sqlArgs.push(f.value); }
          else if (f.op === 'lt') { sql += ` AND ${v} < ?`; sqlArgs.push(f.value); }
        }
        sql += ` LIMIT ? OFFSET ?`;
        sqlArgs.push(Math.min(limit, 1000), offset);
        result = { records: mcpQuery(sql, sqlArgs) };
      } else if (name === 'sql_query') {
        const trimmed = args.sql.trim().toUpperCase();
        if (!trimmed.startsWith('SELECT') && !trimmed.startsWith('WITH')) throw new Error('只允许 SELECT 或 WITH');
        if (args.sql.split(';').filter(s => s.trim()).length > 1) throw new Error('不允许多条语句');
        const rows = mcpQuery(args.sql);
        result = { rows: mcpRemovePasswordColumns(rows.slice(0, 1000)), truncated: rows.length > 1000 };
      } else {
        throw new Error(`未知工具: ${name}`);
      }
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } };
    }
    if (method && method.startsWith('notifications/')) {
      return { jsonrpc: '2.0', id, result: {} };
    }
    throw new Error(`未知方法: ${method}`);
  } catch (err) {
    return { jsonrpc: '2.0', id, error: { code: -32000, message: err.message } };
  }
}

function startMcpServer() {
  if (mcpServer) return;
  mcpServer = http.createServer((req, res) => {
    // 只接受本地请求
    const remoteIp = req.socket.remoteAddress;
    if (remoteIp !== '127.0.0.1' && remoteIp !== '::1' && remoteIp !== '::ffff:127.0.0.1') {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    if (req.method !== 'POST' || req.url !== '/mcp') {
      res.writeHead(404); res.end('Not Found'); return;
    }
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const json = JSON.parse(body);
        const response = handleMcpRequest(json);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(response));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: '解析错误' } }));
      }
    });
  });
  mcpServer.listen(MCP_PORT, '127.0.0.1', () => {
    console.log(`MCP Server 已启动: http://127.0.0.1:${MCP_PORT}/mcp`);
  });
  mcpServer.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`MCP: 端口 ${MCP_PORT} 被占用，AI 查询功能不可用`);
    } else {
      console.warn('MCP Server 启动失败:', err.message);
    }
  });
}

function stopMcpServer() {
  if (mcpDb) { try { mcpDb.close(); } catch (e) {} mcpDb = null; }
  if (mcpServer) { mcpServer.close(); mcpServer = null; }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.removeMenu();
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  // 外部链接用系统浏览器打开，不在应用窗口里跳转
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

// 同一时间只允许运行一个实例，避免两个窗口同时写同一个数据库文件
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    dataDir = getDataDir();
    fs.mkdirSync(dataDir, { recursive: true });
    dbPath = path.join(dataDir, DB_FILE);
    createWindow();
    // 启动 MCP 服务器（供 Claude Code 等 AI 工具查询数据）
    startMcpServer();
  });

  app.on('window-all-closed', () => {
    stopMcpServer();
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    stopMcpServer();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}
