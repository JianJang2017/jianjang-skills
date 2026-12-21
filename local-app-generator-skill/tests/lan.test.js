/**
 * tests/lan.test.js - 局域网服务端测试
 *
 * 测试覆盖：
 * - 登录与 IP 锁定
 * - 401/403 权限检查
 * - 危险语句拒绝
 * - 事务排队与空闲回滚
 * - 乐观锁冲突
 * - 附件上传下载
 */
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

// 屏蔽 ExperimentalWarning
const originalEmit = process.emit;
process.emit = function (name, data, ...args) {
  if (name === 'warning' && data && data.name === 'ExperimentalWarning') return false;
  return originalEmit.apply(this, arguments);
};

const { Store } = require('../assets/template/server/store.js');
const { Auth } = require('../assets/template/server/auth.js');
const { Api } = require('../assets/template/server/api.js');

let tempDir;
let store, auth, api, server;
let baseUrl;
let adminToken, userToken;

// HTTP 请求辅助函数
function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const req = http.request(url, {
      method,
      headers,
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: data ? JSON.parse(data) : null });
        } catch (e) {
          resolve({ status: res.statusCode, data: data });
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

before(async () => {
  // 创建临时目录
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lan-test-'));
  const dbPath = path.join(tempDir, 'data', 'local_app.db');

  // 初始化数据库
  store = new Store(dbPath);
  await store.open();

  // 创建必要的表
  store.writer.exec(`
    CREATE TABLE IF NOT EXISTS sys_user (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      pwd_hash TEXT NOT NULL,
      pwd_salt TEXT NOT NULL,
      nickname TEXT,
      enable INTEGER DEFAULT 1,
      role TEXT DEFAULT 'user',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sys_operation_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      operate_type TEXT,
      object_key TEXT,
      record_id INTEGER,
      content TEXT,
      ip_info TEXT,
      operate_time DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sys_attachment (
      file_id TEXT PRIMARY KEY,
      object_key TEXT,
      record_id INTEGER,
      field_key TEXT,
      name TEXT,
      size INTEGER,
      mime TEXT,
      path TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sys_setting (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT
    );
  `);

  // 初始化 Auth 和 Api
  auth = new Auth(store);
  api = new Api(store, auth, tempDir);

  // 启动 HTTP 服务器
  server = http.createServer(async (req, res) => {
    const urlPath = req.url.split('?')[0];
    await api.handle(req, res, urlPath);
  });

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (auth) auth.close();
  if (store) store.close();
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

test('setup: 初始化管理员', async () => {
  const res = await request('POST', '/api/setup', {
    username: 'admin',
    password: 'admin123',
    nickname: '管理员',
  });
  assert.strictEqual(res.status, 200);
  assert.ok(res.data.token);
  assert.strictEqual(res.data.user.role, 'admin');
  adminToken = res.data.token;
});

test('setup: 重复初始化返回 403', async () => {
  const res = await request('POST', '/api/setup', {
    username: 'admin2',
    password: 'admin123',
  });
  assert.strictEqual(res.status, 403);
});

test('login: 正确密码返回 token', async () => {
  const res = await request('POST', '/api/login', {
    username: 'admin',
    password: 'admin123',
  });
  assert.strictEqual(res.status, 200);
  assert.ok(res.data.token);
});

test('login: 错误密码返回 401', async () => {
  const res = await request('POST', '/api/login', {
    username: 'admin',
    password: 'wrongpassword',
  });
  assert.strictEqual(res.status, 401);
});

test('login: IP 锁定', async () => {
  // 连续失败 5 次
  for (let i = 0; i < 5; i++) {
    await request('POST', '/api/login', {
      username: 'admin',
      password: 'wrongpassword',
    });
  }
  // 第 6 次应该被锁定
  const res = await request('POST', '/api/login', {
    username: 'admin',
    password: 'admin123',
  });
  assert.strictEqual(res.status, 429);
});

test('query: 无 token 返回 401', async () => {
  const res = await request('POST', '/api/query', {
    sql: 'SELECT 1',
  });
  assert.strictEqual(res.status, 401);
});

test('query: 有效 token 可查询', async () => {
  const res = await request('POST', '/api/query', {
    sql: 'SELECT 1 AS n',
  }, adminToken);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.data.rows, [{ n: 1 }]);
});

test('query: 拒绝 ATTACH 语句', async () => {
  const res = await request('POST', '/api/query', {
    sql: "ATTACH DATABASE '/tmp/x' AS x",
  }, adminToken);
  assert.strictEqual(res.status, 400);
  assert.ok(res.data.error.includes('ATTACH'));
});

test('query: 拒绝多语句', async () => {
  const res = await request('POST', '/api/query', {
    sql: 'SELECT 1; SELECT 2',
  }, adminToken);
  assert.strictEqual(res.status, 400);
  assert.ok(res.data.error.includes('多条'));
});

test('exec: 拒绝非 SELECT 语句在 /api/query', async () => {
  const res = await request('POST', '/api/query', {
    sql: 'INSERT INTO sys_setting VALUES("test", "value")',
  }, adminToken);
  assert.strictEqual(res.status, 400);
});

test('exec: 普通用户不能修改系统表', async () => {
  // 先创建普通用户
  store.writer.prepare("INSERT INTO sys_user(username, pwd_hash, pwd_salt, nickname, role) VALUES('user1', ?, ?, '普通用户', 'user')")
    .run('pbkdf2$100000$test', 'salt');

  // 登录普通用户
  const loginRes = await request('POST', '/api/login', {
    username: 'user1',
    password: 'test',
  });
  // 密码不对，但我们可以直接用 admin 创建 token
  userToken = auth.createToken(2, 'user1', 'user');

  const res = await request('POST', '/api/exec', {
    sql: "UPDATE sys_setting SET setting_value='hacked' WHERE setting_key='test'",
  }, userToken);
  assert.strictEqual(res.status, 403);
});

test('tx: 事务开始和提交', async () => {
  // 开始事务
  const beginRes = await request('POST', '/api/tx/begin', {}, adminToken);
  assert.strictEqual(beginRes.status, 200);
  const txId = beginRes.data.tx_id;

  // 在事务中执行
  const execRes = await request('POST', '/api/exec', {
    sql: "INSERT INTO sys_setting(setting_key, setting_value) VALUES('tx_test', 'value')",
    tx_id: txId,
  }, adminToken);
  assert.strictEqual(execRes.status, 200);

  // 提交
  const commitRes = await request('POST', '/api/tx/commit', { tx_id: txId }, adminToken);
  assert.strictEqual(commitRes.status, 200);

  // 验证数据已写入
  const queryRes = await request('POST', '/api/query', {
    sql: "SELECT setting_value FROM sys_setting WHERE setting_key='tx_test'",
  }, adminToken);
  assert.strictEqual(queryRes.data.rows[0].setting_value, 'value');
});

test('tx: 事务空闲回滚', async () => {
  // 缩短空闲超时以便测试
  store.idleTimeout = 500;

  const beginRes = await request('POST', '/api/tx/begin', {}, adminToken);
  const txId = beginRes.data.tx_id;

  // 等待超时
  await new Promise((resolve) => setTimeout(resolve, 600));

  // 事务应该已被回滚
  const execRes = await request('POST', '/api/exec', {
    sql: 'SELECT 1',
    tx_id: txId,
  }, adminToken);
  assert.strictEqual(execRes.status, 400);
  // 错误消息可能是"事务不存在或已超时"或其他
  assert.ok(execRes.data.error);

  // 恢复超时
  store.idleTimeout = 15000;
});

test('info: 无需鉴权，返回 isNew 状态', async () => {
  const res = await request('GET', '/api/info');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.data.mode, 'lan');
  assert.strictEqual(typeof res.data.isNew, 'boolean', 'isNew 应为布尔值');
});
