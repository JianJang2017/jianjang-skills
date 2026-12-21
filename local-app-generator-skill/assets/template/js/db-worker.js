/**
 * db-worker.js - SAHPool VFS Worker
 *
 * 在 Web Worker 中运行 SQLite 数据库，使用 SAHPool VFS 实现增量写盘。
 * 主线程通过 postMessage 发送 {id, op, sql, params} 消息。
 *
 * 操作类型：
 * - init: 初始化 SAHPool 并打开数据库
 * - all: 查询多行
 * - get: 查询单行
 * - run: 执行写操作
 * - exec: 执行多条 SQL
 * - begin/commit/rollback: 事务控制
 * - export: 导出数据库字节
 * - import: 导入数据库字节
 * - close: 关闭数据库
 */
'use strict';

let sqlite3 = null;
let db = null;
let dbPath = '/local_app.db';
let txDepth = 0;

// SAHPool VFS 配置
const SAHPool_CONFIG = {
  name: 'local-app',
  // 使用默认池大小
};

/**
 * 初始化 SAHPool VFS 并打开数据库。
 */
async function initSAHPool() {
  if (!self.sqlite3InitModule) {
    throw new Error('sqlite-wasm 未加载');
  }

  sqlite3 = await self.sqlite3InitModule();

  // 安装 SAHPool VFS
  if (sqlite3.installOpfsSAHPoolVfs) {
    const poolUtil = await sqlite3.installOpfsSAHPoolVfs(SAHPool_CONFIG);
    // 使用 SAHPool 打开数据库
    db = new poolUtil.OpfsSAHPoolDb(dbPath);
  } else {
    // 回退：直接用普通方式打开
    db = new sqlite3.oo1.OpfsDb(dbPath);
  }

  db.exec('PRAGMA foreign_keys = ON');
  return { ok: true };
}

/**
 * 查询多行。
 */
function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    if (params.length) stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.get({ rowMode: 'object' }));
    }
    return rows;
  } finally {
    stmt.finalize();
  }
}

/**
 * 查询单行。
 */
function queryGet(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows[0] || null;
}

/**
 * 执行写操作。
 */
function runSql(sql, params = []) {
  db.exec({ sql, bind: params });
  const changes = db.changes();
  const lastId = db.exec('SELECT last_insert_rowid() AS id')[0]?.values[0][0] || 0;
  return { lastId, changes };
}

/**
 * 执行多条 SQL。
 */
function execSql(sql) {
  db.exec(sql);
}

/**
 * 开始事务。
 */
function beginTx() {
  txDepth++;
  if (txDepth === 1) {
    db.exec('BEGIN');
  }
}

/**
 * 提交事务。
 */
function commitTx() {
  txDepth--;
  if (txDepth === 0) {
    db.exec('COMMIT');
  }
}

/**
 * 回滚事务。
 */
function rollbackTx() {
  txDepth = 0;
  try {
    db.exec('ROLLBACK');
  } catch (e) {
    // 已无活动事务
  }
}

/**
 * 导出数据库字节。
 */
function exportDb() {
  // SAHPool 需要通过 poolUtil 导出
  if (sqlite3?.opfs?.poolUtil?.exportDb) {
    return sqlite3.opfs.poolUtil.exportDb(dbPath);
  }
  // 回退：尝试直接导出
  throw new Error('SAHPool 导出不可用');
}

/**
 * 导入数据库字节。
 */
async function importDb(bytes) {
  // SAHPool 需要通过 poolUtil 导入
  if (sqlite3?.opfs?.poolUtil?.importDb) {
    // 先关闭当前数据库
    if (db) {
      db.close();
      db = null;
    }
    await sqlite3.opfs.poolUtil.importDb(dbPath, bytes);
    // 重新打开
    await initSAHPool();
    return { ok: true };
  }
  throw new Error('SAHPool 导入不可用');
}

/**
 * 关闭数据库。
 */
function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
  return { ok: true };
}

/**
 * 检查 SAHPool 是否可用。
 */
function checkAvailability() {
  // 检查 OPFS 和 SyncAccessHandle 支持
  if (!self.navigator?.storage?.getDirectory) {
    return { available: false, reason: '浏览器不支持 OPFS' };
  }
  // 检查 FileSystemSyncAccessHandle（需要 Worker 上下文）
  // 在 Worker 中通常可用
  return { available: true };
}

/**
 * 处理消息。
 */
self.onmessage = async (e) => {
  const { id, op, sql, params, bytes } = e.data;

  try {
    let result;
    switch (op) {
      case 'check':
        result = checkAvailability();
        break;
      case 'init':
        result = await initSAHPool();
        break;
      case 'all':
        result = queryAll(sql, params);
        break;
      case 'get':
        result = queryGet(sql, params);
        break;
      case 'run':
        result = runSql(sql, params);
        break;
      case 'exec':
        execSql(sql);
        result = { ok: true };
        break;
      case 'begin':
        beginTx();
        result = { ok: true };
        break;
      case 'commit':
        commitTx();
        result = { ok: true };
        break;
      case 'rollback':
        rollbackTx();
        result = { ok: true };
        break;
      case 'export':
        result = await exportDb();
        break;
      case 'import':
        result = await importDb(bytes);
        break;
      case 'close':
        result = closeDb();
        break;
      default:
        throw new Error(`未知操作: ${op}`);
    }
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err.message });
  }
};

// 通知主线程 Worker 已就绪
self.postMessage({ ready: true });
