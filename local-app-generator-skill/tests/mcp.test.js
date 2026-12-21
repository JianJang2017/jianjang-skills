/**
 * tests/mcp.test.js - MCP Server 测试
 *
 * 测试覆盖：
 * - initialize / tools/list
 * - 四个工具：list_objects, describe_object, query_records, sql_query
 * - 写语句被拒
 * - 密码列被移除
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

let tempDir;
let dbPath;
let mcpProcess;
let requestId = 0;
let pendingRequests = new Map();
let buffer = '';

// 处理 stdout 数据
function handleStdoutData(data) {
  buffer += data.toString();
  const lines = buffer.split('\n');
  buffer = lines.pop() || ''; // 保留未完成的行

  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const response = JSON.parse(line);
      const pending = pendingRequests.get(response.id);
      if (pending) {
        pendingRequests.delete(response.id);
        clearTimeout(pending.timer);
        pending.resolve(response);
      }
    } catch (e) {
      // 忽略解析错误
    }
  }
}

// 发送 JSON-RPC 请求并等待响应
function sendRequest(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const request = { jsonrpc: '2.0', id, method, params };

    const timer = setTimeout(() => {
      pendingRequests.delete(id);
      reject(new Error(`Request timeout: ${method}`));
    }, 5000);

    pendingRequests.set(id, { resolve, reject, timer });
    mcpProcess.stdin.write(JSON.stringify(request) + '\n');
  });
}

before(async () => {
  // 创建临时目录和测试数据库
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-test-'));
  dbPath = path.join(tempDir, 'test.db');

  // 使用 node:sqlite 创建测试数据库
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath);

  // 创建必要的表
  db.exec(`
    CREATE TABLE sys_object_meta (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      object_key TEXT NOT NULL UNIQUE,
      object_name TEXT NOT NULL,
      description TEXT,
      field_json TEXT NOT NULL,
      object_type TEXT DEFAULT 'main',
      parent_key TEXT,
      display_field TEXT,
      rules_json TEXT DEFAULT '[]',
      min_rows INTEGER DEFAULT 0,
      enable INTEGER DEFAULT 1
    );
    CREATE TABLE sys_object_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      object_key TEXT NOT NULL,
      data_json TEXT NOT NULL,
      parent_id INTEGER
    );
    CREATE TABLE sys_user (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT,
      pwd_hash TEXT,
      pwd_salt TEXT,
      nickname TEXT
    );
    CREATE TABLE sys_setting (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT
    );
  `);

  // 插入测试数据
  db.prepare("INSERT INTO sys_setting(setting_key, setting_value) VALUES('app_title', '测试应用')").run();
  db.prepare("INSERT INTO sys_object_meta(object_key, object_name, description, field_json, enable) VALUES('customer', '客户', '客户档案', ?, 1)")
    .run(JSON.stringify([
      { field_key: 'name', label: '客户名称', type: 'text' },
      { field_key: 'phone', label: '电话', type: 'text' },
      { field_key: 'level', label: '等级', type: 'select', options: ['普通', 'VIP'] },
    ]));
  db.prepare("INSERT INTO sys_object_data(object_key, data_json) VALUES('customer', ?)")
    .run(JSON.stringify({ name: '张三', phone: '13800138000', level: 'VIP' }));
  db.prepare("INSERT INTO sys_object_data(object_key, data_json) VALUES('customer', ?)")
    .run(JSON.stringify({ name: '李四', phone: '13900139000', level: '普通' }));
  db.prepare("INSERT INTO sys_user(username, pwd_hash, pwd_salt, nickname) VALUES('admin', 'secret_hash', 'salt123', '管理员')").run();

  db.close();

  // 启动 MCP Server
  const mcpServerPath = path.join(__dirname, '..', 'assets', 'template', 'mcp-server.js');
  mcpProcess = spawn('node', [mcpServerPath, '--db', dbPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  // 设置 stdout 处理
  mcpProcess.stdout.on('data', handleStdoutData);
  mcpProcess.stderr.on('data', () => {}); // 忽略 stderr

  // 等待启动
  await new Promise((resolve) => setTimeout(resolve, 1000));

  // 初始化（initialize 需要响应）
  await sendRequest('initialize', {});
  // notifications/initialized 是通知，不需要响应
  mcpProcess.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n');
  await new Promise((resolve) => setTimeout(resolve, 100));
});

after(async () => {
  if (mcpProcess) {
    mcpProcess.kill();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('tools/list: 返回四个工具', async () => {
  const res = await sendRequest('tools/list', {});
  assert.ok(res.result);
  assert.ok(res.result.tools);
  assert.strictEqual(res.result.tools.length, 4);

  const toolNames = res.result.tools.map((t) => t.name);
  assert.ok(toolNames.includes('list_objects'));
  assert.ok(toolNames.includes('describe_object'));
  assert.ok(toolNames.includes('query_records'));
  assert.ok(toolNames.includes('sql_query'));
});

test('list_objects: 返回对象列表', async () => {
  const res = await sendRequest('tools/call', {
    name: 'list_objects',
    arguments: {},
  });
  assert.ok(res.result);
  const content = JSON.parse(res.result.content[0].text);
  assert.ok(content.objects);
  assert.strictEqual(content.objects.length, 1);
  assert.strictEqual(content.objects[0].key, 'customer');
  assert.strictEqual(content.objects[0].name, '客户');
  assert.strictEqual(content.objects[0].recordCount, 2);
});

test('describe_object: 返回对象详情', async () => {
  const res = await sendRequest('tools/call', {
    name: 'describe_object',
    arguments: { object: 'customer' },
  });
  assert.ok(res.result);
  const content = JSON.parse(res.result.content[0].text);
  assert.strictEqual(content.key, 'customer');
  assert.strictEqual(content.name, '客户');
  assert.strictEqual(content.fields.length, 3);
  assert.strictEqual(content.fields[0].key, 'name');
  assert.strictEqual(content.fields[0].label, '客户名称');
});

test('query_records: 结构化查询', async () => {
  const res = await sendRequest('tools/call', {
    name: 'query_records',
    arguments: {
      object: 'customer',
      filters: [{ field: 'level', op: 'eq', value: 'VIP' }],
    },
  });
  assert.ok(res.result);
  const content = JSON.parse(res.result.content[0].text);
  assert.strictEqual(content.records.length, 1);
  assert.strictEqual(content.records[0].name, '张三');
});

test('sql_query: 只读查询', async () => {
  const res = await sendRequest('tools/call', {
    name: 'sql_query',
    arguments: {
      sql: "SELECT id, json_extract(data_json, '$.name') AS name FROM sys_object_data WHERE object_key='customer'",
    },
  });
  assert.ok(res.result);
  const content = JSON.parse(res.result.content[0].text);
  assert.strictEqual(content.rows.length, 2);
});

test('sql_query: 拒绝写语句', async () => {
  const res = await sendRequest('tools/call', {
    name: 'sql_query',
    arguments: {
      sql: "DELETE FROM sys_object_data WHERE object_key='customer'",
    },
  });
  assert.ok(res.error);
  assert.ok(res.error.message.includes('SELECT') || res.error.message.includes('只允许'));
});

test('sql_query: 移除密码列', async () => {
  const res = await sendRequest('tools/call', {
    name: 'sql_query',
    arguments: {
      sql: 'SELECT * FROM sys_user',
    },
  });
  assert.ok(res.result);
  const content = JSON.parse(res.result.content[0].text);
  assert.ok(content.rows.length > 0);
  // 密码列应该被移除
  const row = content.rows[0];
  assert.strictEqual(row.pwd_hash, undefined);
  assert.strictEqual(row.pwd_salt, undefined);
  // 但其他列应该存在
  assert.ok(row.username);
});

test('describe_object: 不存在的对象返回错误', async () => {
  const res = await sendRequest('tools/call', {
    name: 'describe_object',
    arguments: { object: 'nonexistent' },
  });
  assert.ok(res.error);
  assert.ok(res.error.message.includes('不存在'));
});
