/**
 * server/auth.js - 服务端鉴权
 *
 * - PBKDF2-SHA256 密码校验（与前端 auth.js 共享参数）
 * - 内存 Token 管理（8 小时过期）
 * - IP 失败计数与锁定
 */
'use strict';

const crypto = require('crypto');

// PBKDF2 参数（与前端 auth.js 保持一致）
const ITERATIONS = 100000;
const KEY_LENGTH = 32; // 256 bits
const SALT_LENGTH = 16;
const MIN_PWD_LEN = 6;

// Token 配置
const TOKEN_EXPIRY = 8 * 60 * 60 * 1000; // 8 小时
const TOKEN_CLEANUP_INTERVAL = 60 * 60 * 1000; // 1 小时清理一次

// IP 锁定配置
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION = 5 * 60 * 1000; // 5 分钟

class Auth {
  constructor(store) {
    this.store = store;
    this.tokens = new Map(); // token -> { userId, username, role, lastUsed }
    this.failedAttempts = new Map(); // ip -> { count, lockedUntil }

    // 定期清理过期 Token
    this.cleanupTimer = setInterval(() => this._cleanupTokens(), TOKEN_CLEANUP_INTERVAL);
  }

  close() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.tokens.clear();
    this.failedAttempts.clear();
  }

  _cleanupTokens() {
    const now = Date.now();
    for (const [token, data] of this.tokens) {
      if (now - data.lastUsed > TOKEN_EXPIRY) {
        this.tokens.delete(token);
      }
    }
  }

  /**
   * 生成随机盐（hex 编码）。
   */
  generateSalt() {
    return crypto.randomBytes(SALT_LENGTH).toString('hex');
  }

  /**
   * PBKDF2-SHA256 哈希密码。
   */
  hashPassword(password, salt) {
    const hash = crypto.pbkdf2Sync(password, salt, ITERATIONS, KEY_LENGTH, 'sha256');
    return `pbkdf2$${ITERATIONS}$${hash.toString('hex')}`;
  }

  /**
   * 验证密码。
   */
  verifyPassword(password, user) {
    const stored = user.pwd_hash || '';
    if (!stored.startsWith('pbkdf2$')) return false;
    const [, iter, hex] = stored.split('$');
    const hash = crypto.pbkdf2Sync(password, user.pwd_salt, Number(iter), KEY_LENGTH, 'sha256');
    return crypto.timingSafeEqual(Buffer.from(hash.toString('hex')), Buffer.from(hex));
  }

  /**
   * 生成随机 Token。
   */
  generateToken() {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * 检查 IP 是否被锁定。
   */
  checkIpLock(ip) {
    const data = this.failedAttempts.get(ip);
    if (!data) return false;
    if (data.lockedUntil && Date.now() < data.lockedUntil) {
      return true;
    }
    // 锁定已过期
    if (data.lockedUntil) {
      this.failedAttempts.delete(ip);
    }
    return false;
  }

  /**
   * 记录登录失败。
   */
  recordFailedAttempt(ip) {
    let data = this.failedAttempts.get(ip);
    if (!data) {
      data = { count: 0, lockedUntil: null };
      this.failedAttempts.set(ip, data);
    }
    data.count++;
    if (data.count >= MAX_LOGIN_ATTEMPTS) {
      data.lockedUntil = Date.now() + LOCKOUT_DURATION;
    }
  }

  /**
   * 登录成功后清除失败计数。
   */
  clearFailedAttempts(ip) {
    this.failedAttempts.delete(ip);
  }

  /**
   * 创建 Token。
   */
  createToken(userId, username, role) {
    const token = this.generateToken();
    this.tokens.set(token, {
      userId,
      username,
      role: role || 'user',
      lastUsed: Date.now(),
    });
    return token;
  }

  /**
   * 验证 Token，返回用户信息或 null。
   */
  validateToken(token) {
    if (!token) return null;
    const data = this.tokens.get(token);
    if (!data) return null;
    if (Date.now() - data.lastUsed > TOKEN_EXPIRY) {
      this.tokens.delete(token);
      return null;
    }
    // 刷新最后使用时间
    data.lastUsed = Date.now();
    return { id: data.userId, username: data.username, role: data.role };
  }

  /**
   * 销毁 Token。
   */
  destroyToken(token) {
    this.tokens.delete(token);
  }

  /**
   * 获取首个管理员（用于 setup）。
   */
  async getUser(username) {
    return this.store.queryOne('SELECT * FROM sys_user WHERE username=?', [username]);
  }

  /**
   * 获取用户 ID。
   */
  async getUserById(id) {
    return this.store.queryOne('SELECT * FROM sys_user WHERE id=?', [id]);
  }

  /**
   * 检查是否有任何启用的用户。
   */
  async hasActiveUsers() {
    const row = this.store.queryOne("SELECT COUNT(*) AS c FROM sys_user WHERE enable = 1 AND pwd_hash <> ''");
    return Number(row.c) > 0;
  }

  /**
   * 更新密码。
   */
  async updatePassword(userId, password) {
    if (!password || password.length < MIN_PWD_LEN) {
      throw new Error(`密码至少 ${MIN_PWD_LEN} 位`);
    }
    const salt = this.generateSalt();
    const hash = this.hashPassword(password, salt);
    this.store.writer.prepare('UPDATE sys_user SET pwd_hash=?, pwd_salt=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
      .run(hash, salt, userId);
  }

  /**
   * 创建首个管理员。
   */
  async createAdmin(username, password, nickname) {
    if (!password || password.length < MIN_PWD_LEN) {
      throw new Error(`密码至少 ${MIN_PWD_LEN} 位`);
    }
    if (await this.hasActiveUsers()) {
      throw new Error('管理员已存在');
    }
    const salt = this.generateSalt();
    const hash = this.hashPassword(password, salt);

    // 检查用户是否已存在（可能被禁用）
    const existing = this.store.queryOne('SELECT id FROM sys_user WHERE username=?', [username]);
    if (existing) {
      this.store.writer.prepare('UPDATE sys_user SET pwd_hash=?, pwd_salt=?, nickname=?, enable=1, role=? WHERE id=?')
        .run(hash, salt, nickname || username, 'admin', existing.id);
      return existing.id;
    } else {
      const result = this.store.writer.prepare('INSERT INTO sys_user(username, pwd_hash, pwd_salt, nickname, role) VALUES(?, ?, ?, ?, ?)')
        .run(username, hash, salt, nickname || username, 'admin');
      return result.lastInsertRowid;
    }
  }
}

module.exports = { Auth, ITERATIONS, MIN_PWD_LEN };
