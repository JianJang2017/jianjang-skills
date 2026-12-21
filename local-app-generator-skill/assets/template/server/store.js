/**
 * server/store.js - 数据库连接与事务管理
 *
 * 使用 node:sqlite 打开 data/local_app.db，提供：
 * - writer: 写连接（唯一）
 * - reader: 只读连接（WAL 模式下读已提交快照）
 * - 全局写锁（Promise 队列）
 * - 交互式事务支持（tx_id）
 * - 15 秒空闲回滚、10 秒排队超时
 */
'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

class Store {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.writer = null;
    this.reader = null;
    this.txMap = new Map(); // tx_id -> { writer, createdAt, lastUsed, timer }
    this.writeQueue = []; // Promise 队列
    this.writeLock = null;
    this.idleTimeout = 15000; // 15 秒空闲回滚
    this.queueTimeout = 10000; // 10 秒排队超时
  }

  async open() {
    // 确保 data 目录存在
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    // 写连接
    this.writer = new DatabaseSync(this.dbPath);
    this.writer.exec('PRAGMA journal_mode=WAL');
    this.writer.exec('PRAGMA busy_timeout=5000');
    this.writer.exec('PRAGMA foreign_keys=ON');

    // 只读连接
    this.reader = new DatabaseSync(this.dbPath, { readOnly: true });
    this.reader.exec('PRAGMA busy_timeout=5000');

    // 初始化表结构（如果不存在）
    this._initTables();

    return this;
  }

  /** 创建基础表（与前端 schema.js 的 v1 迁移一致） */
  _initTables() {
    this.writer.exec(`
      CREATE TABLE IF NOT EXISTS sys_user (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        pwd_hash TEXT NOT NULL,
        pwd_salt TEXT NOT NULL,
        nickname TEXT,
        enable INTEGER DEFAULT 1,
        role TEXT DEFAULT 'admin',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS sys_menu (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        parent_id INTEGER DEFAULT 0,
        menu_name TEXT NOT NULL,
        menu_key TEXT NOT NULL UNIQUE,
        icon TEXT,
        sort INTEGER DEFAULT 0,
        is_custom_object INTEGER DEFAULT 0,
        enable INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS sys_object_meta (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        object_key TEXT NOT NULL UNIQUE,
        object_name TEXT NOT NULL,
        description TEXT,
        field_json TEXT NOT NULL,
        object_type TEXT DEFAULT 'main',
        parent_key TEXT DEFAULT NULL,
        display_field TEXT DEFAULT '',
        rules_json TEXT DEFAULT '[]',
        min_rows INTEGER DEFAULT 0,
        enable INTEGER DEFAULT 1,
        lock_when TEXT,
        triggers TEXT,
        print TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS sys_object_data (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        object_key TEXT NOT NULL,
        data_json TEXT NOT NULL,
        parent_id INTEGER DEFAULT NULL,
        creator INTEGER,
        version INTEGER NOT NULL DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(object_key) REFERENCES sys_object_meta(object_key)
      );
      CREATE INDEX IF NOT EXISTS idx_object_data_key ON sys_object_data(object_key);
      CREATE INDEX IF NOT EXISTS idx_object_data_parent ON sys_object_data(parent_id);
      CREATE TABLE IF NOT EXISTS sys_operation_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        username TEXT,
        operate_type TEXT NOT NULL,
        object_key TEXT,
        record_id INTEGER,
        content TEXT,
        diff_json TEXT,
        ip_info TEXT,
        operate_time DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_log_time ON sys_operation_log(operate_time);
      CREATE TABLE IF NOT EXISTS sys_setting (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT
      );
      CREATE TABLE IF NOT EXISTS sys_attachment (
        file_id TEXT PRIMARY KEY,
        object_key TEXT NOT NULL,
        record_id INTEGER,
        field_key TEXT NOT NULL,
        name TEXT,
        size INTEGER,
        mime TEXT,
        path TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_attachment_record ON sys_attachment(object_key, record_id);
    `);

    // 插入默认菜单（如果不存在）
    const menuCount = this.writer.prepare('SELECT COUNT(*) AS c FROM sys_menu').get().c;
    if (menuCount === 0) {
      this.writer.exec(`
        INSERT INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES
          (0,'统计看板','dashboard','chart',0,1),
          (0,'对象模型管理','object_meta','table',0,10),
          (0,'菜单配置','menu_setting','list',0,20),
          (0,'用户管理','user_setting','user',0,30),
          (0,'系统设置','system_setting','setting',0,98),
          (0,'操作日志','operation_log','file-text',0,99);
      `);
    }
  }

  close() {
    // 回滚所有未提交的事务
    for (const [txId, tx] of this.txMap) {
      try {
        tx.writer.exec('ROLLBACK');
      } catch (e) { /* ignore */ }
      clearTimeout(tx.timer);
    }
    this.txMap.clear();

    if (this.reader) {
      try { this.reader.close(); } catch (e) { /* ignore */ }
    }
    if (this.writer) {
      try { this.writer.close(); } catch (e) { /* ignore */ }
    }
  }

  /**
   * 获取写锁。返回一个 release 函数。
   * 超时返回 null。
   */
  async acquireWriteLock() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        // 超时
        const idx = this.writeQueue.indexOf(entry);
        if (idx >= 0) this.writeQueue.splice(idx, 1);
        resolve(null);
      }, this.queueTimeout);

      const entry = { resolve, timer };
      this.writeQueue.push(entry);
      this._processQueue();
    });
  }

  _processQueue() {
    if (this.writeLock || this.writeQueue.length === 0) return;
    const entry = this.writeQueue.shift();
    clearTimeout(entry.timer);

    this.writeLock = entry;
    entry.resolve(() => {
      this.writeLock = null;
      this._processQueue();
    });
  }

  /**
   * 开始事务。获取写锁并返回 tx_id。
   */
  async beginTx() {
    const release = await this.acquireWriteLock();
    if (!release) {
      const err = new Error('系统繁忙，请重试');
      err.code = 'BUSY';
      throw err;
    }

    this.writer.exec('BEGIN IMMEDIATE');
    const txId = crypto.randomBytes(16).toString('hex');

    const tx = {
      writer: this.writer,
      release,
      createdAt: Date.now(),
      lastUsed: Date.now(),
      timer: null,
    };

    // 设置空闲回滚定时器
    tx.timer = setTimeout(() => this._rollbackIdleTx(txId), this.idleTimeout);
    this.txMap.set(txId, tx);

    return txId;
  }

  _rollbackIdleTx(txId) {
    const tx = this.txMap.get(txId);
    if (!tx) return;
    try {
      tx.writer.exec('ROLLBACK');
    } catch (e) { /* ignore */ }
    tx.release();
    clearTimeout(tx.timer);
    this.txMap.delete(txId);
  }

  /**
   * 在事务中执行语句。
   * 如果没有 txId，自动获取写锁执行单条语句。
   */
  async execInTx(txId, sql, params) {
    let tx = null;
    let autoRelease = null;

    if (txId) {
      tx = this.txMap.get(txId);
      if (!tx) {
        const err = new Error('事务不存在或已超时');
        err.code = 'TX_NOT_FOUND';
        throw err;
      }
      // 刷新空闲定时器
      tx.lastUsed = Date.now();
      clearTimeout(tx.timer);
      tx.timer = setTimeout(() => this._rollbackIdleTx(txId), this.idleTimeout);
    } else {
      // 单条语句，自动获取锁
      const release = await this.acquireWriteLock();
      if (!release) {
        const err = new Error('系统繁忙，请重试');
        err.code = 'BUSY';
        throw err;
      }
      autoRelease = release;
      tx = { writer: this.writer };
    }

    try {
      const stmt = tx.writer.prepare(sql);
      if (params && params.length) {
        stmt.run(...params);
      } else {
        stmt.run();
      }
      return {
        changes: tx.writer.changes,
        lastId: tx.writer.lastInsertRowid,
      };
    } finally {
      if (autoRelease) autoRelease();
    }
  }

  /**
   * 在只读连接上执行查询。
   */
  query(sql, params) {
    const stmt = this.reader.prepare(sql);
    if (params && params.length) {
      return stmt.all(...params);
    }
    return stmt.all();
  }

  /**
   * 在只读连接上查询单条。
   */
  queryOne(sql, params) {
    const stmt = this.reader.prepare(sql);
    if (params && params.length) {
      return stmt.get(...params);
    }
    return stmt.get();
  }

  /**
   * 在事务中查询（可以读到未提交的数据）。
   */
  queryInTx(txId, sql, params) {
    const tx = this.txMap.get(txId);
    if (!tx) {
      const err = new Error('事务不存在或已超时');
      err.code = 'TX_NOT_FOUND';
      throw err;
    }
    // 刷新空闲定时器
    tx.lastUsed = Date.now();
    clearTimeout(tx.timer);
    tx.timer = setTimeout(() => this._rollbackIdleTx(txId), this.idleTimeout);

    const stmt = tx.writer.prepare(sql);
    if (params && params.length) {
      return stmt.all(...params);
    }
    return stmt.all();
  }

  /**
   * 提交事务。
   */
  async commitTx(txId) {
    const tx = this.txMap.get(txId);
    if (!tx) {
      const err = new Error('事务不存在或已超时');
      err.code = 'TX_NOT_FOUND';
      throw err;
    }

    try {
      tx.writer.exec('COMMIT');
    } finally {
      tx.release();
      clearTimeout(tx.timer);
      this.txMap.delete(txId);
    }
  }

  /**
   * 回滚事务。
   */
  async rollbackTx(txId) {
    const tx = this.txMap.get(txId);
    if (!tx) return;

    try {
      tx.writer.exec('ROLLBACK');
    } catch (e) { /* ignore */ }
    tx.release();
    clearTimeout(tx.timer);
    this.txMap.delete(txId);
  }

  /**
   * 检查数据库是否为空（没有任何表）。
   */
  isNew() {
    const row = this.queryOne("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1");
    return !row;
  }
}

module.exports = { Store };
