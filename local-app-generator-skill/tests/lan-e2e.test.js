/**
 * tests/lan-e2e.test.js - 局域网模式端到端测试
 *
 * 覆盖从零启动到完整使用的流程：
 * 1. 空库启动 → /api/info 返回 isNew: true
 * 2. /api/setup 创建管理员
 * 3. /api/login 登录获取 token
 * 4. 种子数据写入（对象、菜单、示例数据）
 * 5. 查询业务数据
 * 6. MCP 端点可用
 */
'use strict';

const { test, before, after } = require('node:test');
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

let tempDir, store, auth, api, server, baseUrl;

function request(method, urlPath, body, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const req = http.request(url, { method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: data ? JSON.parse(data) : null }); }
        catch (e) { resolve({ status: res.statusCode, data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lan-e2e-'));
  const dbPath = path.join(tempDir, 'data', 'local_app.db');
  store = new Store(dbPath);
  await store.open();
  auth = new Auth(store);
  api = new Api(store, auth, tempDir);
  server = http.createServer(async (req, res) => {
    await api.handle(req, res, req.url.split('?')[0]);
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (auth) auth.close();
  if (store) store.close();
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

/* ---------- 流程测试 ---------- */

test('1. 空库启动: /api/info 返回 isNew: true', async () => {
  const res = await request('GET', '/api/info');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.data.mode, 'lan');
  assert.strictEqual(res.data.isNew, true, '空库应该返回 isNew: true');
});

test('2. /api/setup 创建管理员', async () => {
  const res = await request('POST', '/api/setup', {
    username: 'admin',
    password: 'admin123',
    nickname: '管理员',
  });
  assert.strictEqual(res.status, 200);
  assert.ok(res.data.token, '应返回 token');
  assert.strictEqual(res.data.user.role, 'admin');
});

test('3. 创建后 /api/info 返回 isNew: false', async () => {
  const res = await request('GET', '/api/info');
  assert.strictEqual(res.data.isNew, false);
});

test('4. /api/setup 重复调用返回 403', async () => {
  const res = await request('POST', '/api/setup', {
    username: 'admin2',
    password: 'admin123',
  });
  assert.strictEqual(res.status, 403);
});

test('5. /api/login 正确密码返回 token', async () => {
  const res = await request('POST', '/api/login', {
    username: 'admin',
    password: 'admin123',
  });
  assert.strictEqual(res.status, 200);
  assert.ok(res.data.token);
});

test('6. /api/login 错误密码返回 401', async () => {
  const res = await request('POST', '/api/login', {
    username: 'admin',
    password: 'wrong',
  });
  assert.strictEqual(res.status, 401);
});

test('7. 种子数据：写入对象和菜单', async () => {
  const loginRes = await request('POST', '/api/login', { username: 'admin', password: 'admin123' });
  const token = loginRes.data.token;

  // 写入业务对象
  const res = await request('POST', '/api/exec', {
    sql: "INSERT INTO sys_object_meta(object_key,object_name,field_json,object_type,enable) VALUES(?,?,?,?,?)",
    params: ['ticket', '工单', JSON.stringify([
      { field_key: 'title', label: '标题', type: 'text', required: true },
      { field_key: 'status', label: '状态', type: 'select', options: ['待处理', '已完成'], indexed: true },
    ]), 'main', 1],
  }, token);
  assert.strictEqual(res.status, 200);

  // 写入菜单
  const menuRes = await request('POST', '/api/exec', {
    sql: "INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,sort) VALUES(?,?,?,?,?)",
    params: [0, '工单列表', 'ticket', 'file-text', 10],
  }, token);
  assert.strictEqual(menuRes.status, 200);
});

test('8. 查询业务对象', async () => {
  const loginRes = await request('POST', '/api/login', { username: 'admin', password: 'admin123' });
  const res = await request('POST', '/api/query', {
    sql: 'SELECT object_key, object_name FROM sys_object_meta WHERE enable=1',
  }, loginRes.data.token);
  assert.strictEqual(res.status, 200);
  assert.ok(res.data.rows.length >= 1);
  assert.strictEqual(res.data.rows[0].object_key, 'ticket');
});

test('9. MCP 端点: tools/list', async () => {
  const res = await request('POST', '/mcp', {
    jsonrpc: '2.0', id: 1, method: 'tools/list', params: {},
  });
  assert.strictEqual(res.status, 200);
  assert.ok(res.data.result.tools.length >= 4);
});

test('10. MCP 端点: sql_query 只读', async () => {
  // 先插入测试数据
  const loginRes = await request('POST', '/api/login', { username: 'admin', password: 'admin123' });
  await request('POST', '/api/exec', {
    sql: "INSERT INTO sys_object_data(object_key,data_json) VALUES(?,?)",
    params: ['ticket', JSON.stringify({ title: '测试工单', status: '待处理' })],
  }, loginRes.data.token);

  // MCP 查询
  const res = await request('POST', '/mcp', {
    jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'sql_query', arguments: { sql: "SELECT id, json_extract(data_json,'$.title') AS title FROM sys_object_data WHERE object_key='ticket'" } },
  });
  assert.strictEqual(res.status, 200);
  const content = JSON.parse(res.data.result.content[0].text);
  assert.ok(content.rows.length >= 1);
});

test('11. MCP 端点: 拒绝写语句', async () => {
  const res = await request('POST', '/mcp', {
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'sql_query', arguments: { sql: "DELETE FROM sys_object_data" } },
  });
  assert.strictEqual(res.status, 200);
  // MCP 写语句被拒时返回 error 字段
  assert.ok(res.data.error || (res.data.result && res.data.result.content && JSON.parse(res.data.result.content[0].text).error),
    '应拒绝写语句');
});

test('12. MCP 端点: 移除密码列', async () => {
  const res = await request('POST', '/mcp', {
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: { name: 'sql_query', arguments: { sql: 'SELECT * FROM sys_user' } },
  });
  assert.strictEqual(res.status, 200);
  const content = JSON.parse(res.data.result.content[0].text);
  if (content.rows.length > 0) {
    assert.strictEqual(content.rows[0].pwd_hash, undefined, '密码列应被移除');
    assert.strictEqual(content.rows[0].pwd_salt, undefined, '盐值列应被移除');
  }
});
