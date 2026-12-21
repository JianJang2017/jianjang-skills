#!/usr/bin/env node
/**
 * mcp-server.js - 只读 MCP Server for Claude Code / Cursor
 *
 * 通过 stdio 实现 MCP 协议（JSON-RPC 2.0），提供以下工具：
 * - list_objects: 列出所有启用的业务对象
 * - describe_object: 获取对象详细定义
 * - query_records: 结构化查询记录
 * - sql_query: 执行只读 SQL 查询
 *
 * 数据库以 readOnly: true 打开，任何写操作都会被 SQLite 拒绝。
 * 需要 Node.js >= 22.13。
 *
 * 用法：
 *   node mcp-server.js --db /path/to/local_app.db
 *   node mcp-server.js  # 使用默认路径 data/local_app.db
 *
 * 环境变量：
 *   LOCAL_APP_DB - 数据库文件路径
 */
'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');

// 屏蔽 ExperimentalWarning
const originalEmit = process.emit;
process.emit = function (name, data, ...args) {
  if (name === 'warning' && data && data.name === 'ExperimentalWarning') {
    return false;
  }
  return originalEmit.apply(this, arguments);
};

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (e) {
  console.error('此脚本需要 Node.js 22.13 或更高版本');
  process.exit(1);
}

// 解析命令行参数
function parseArgs() {
  const args = process.argv.slice(2);
  let dbPath = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--db' && args[i + 1]) {
      dbPath = args[i + 1];
      i++;
    }
  }
  return { dbPath };
}

// 查找数据库文件
function findDatabase(argPath) {
  const candidates = [];

  if (argPath) {
    candidates.push({ path: argPath, source: '命令行参数' });
  }

  if (process.env.LOCAL_APP_DB) {
    candidates.push({ path: process.env.LOCAL_APP_DB, source: '环境变量 LOCAL_APP_DB' });
  }

  // 默认路径：当前目录下的 data/local_app.db
  const defaultPath = path.join(process.cwd(), 'data', 'local_app.db');
  candidates.push({ path: defaultPath, source: '默认路径 data/local_app.db' });

  // Electron 默认数据目录
  const electronPath = path.join(process.env.APPDATA || (process.platform === 'darwin' ? process.env.HOME + '/Library/Application Support' : process.env.HOME + '/.config'), 'local-app', 'local_app.db');
  candidates.push({ path: electronPath, source: 'Electron 数据目录' });

  for (const c of candidates) {
    if (fs.existsSync(c.path)) {
      return { path: c.path, source: c.source };
    }
  }

  return null;
}

// MCP Server 类
class McpServer {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
    this.appTitle = '';
    this.rl = null;
  }

  async open() {
    this.db = new DatabaseSync(this.dbPath, { readOnly: true });
    // 读取应用标题
    try {
      const row = this.db.prepare("SELECT setting_value FROM sys_setting WHERE setting_key='app_title'").get();
      this.appTitle = row ? row.setting_value : '';
    } catch (e) {
      this.appTitle = '';
    }
  }

  close() {
    if (this.db) {
      try { this.db.close(); } catch (e) { /* ignore */ }
    }
  }

  // 从查询结果中移除密码列
  removePasswordColumns(rows) {
    if (!Array.isArray(rows)) return rows;
    return rows.map((row) => {
      const clean = { ...row };
      delete clean.pwd_hash;
      delete clean.pwd_salt;
      return clean;
    });
  }

  // 工具：list_objects
  listObjects() {
    const rows = this.db.prepare(`
      SELECT m.object_key, m.object_name, m.description, m.object_type, m.parent_key,
        (SELECT COUNT(*) FROM sys_object_data d WHERE d.object_key = m.object_key) AS record_count
      FROM sys_object_meta m
      WHERE m.enable = 1
      ORDER BY m.object_type, m.object_name
    `).all();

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

  // 工具：describe_object
  describeObject(objectKey) {
    const meta = this.db.prepare('SELECT * FROM sys_object_meta WHERE object_key = ?').get(objectKey);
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

  // 工具：query_records
  queryRecords(params) {
    const { object, filters = [], fields = [], limit = 100, offset = 0 } = params;

    const meta = this.db.prepare('SELECT * FROM sys_object_meta WHERE object_key = ?').get(object);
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

    const rows = this.db.prepare(sql).all(...args);
    return { records: rows, count: rows.length, limit: effectiveLimit };
  }

  // 工具：sql_query
  sqlQuery(sql) {
    // 安全检查：只允许 SELECT 和 WITH
    const trimmed = sql.trim().toUpperCase();
    if (!trimmed.startsWith('SELECT') && !trimmed.startsWith('WITH')) {
      throw new Error('只允许执行 SELECT 或 WITH 语句');
    }

    // 拒绝多语句
    const stmtCount = sql.split(';').filter((s) => s.trim()).length;
    if (stmtCount > 1) {
      throw new Error('不允许执行多条语句');
    }

    const rows = this.db.prepare(sql).all();
    const truncated = rows.length > 1000;
    return {
      rows: this.removePasswordColumns(truncated ? rows.slice(0, 1000) : rows),
      count: rows.length,
      truncated,
    };
  }

  // 处理 JSON-RPC 请求
  async handleRequest(request) {
    const { id, method, params } = request;

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: {
              name: 'local-app-mcp',
              version: '1.0.0',
            },
          },
        };
      }

      if (method === 'notifications/initialized') {
        return null; // 通知，无响应
      }

      if (method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: [
              {
                name: 'list_objects',
                description: `列出应用"${this.appTitle}"中所有启用的业务对象，返回对象标识、名称、类型和记录数。`,
                inputSchema: { type: 'object', properties: {} },
              },
              {
                name: 'describe_object',
                description: `获取应用"${this.appTitle}"中指定对象的详细定义，包括字段列表和汇总规则。`,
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
                description: `结构化查询应用"${this.appTitle}"中的记录。支持筛选、指定返回字段。`,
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
                description: `执行只读 SQL 查询。sys_object_data 表存储业务数据，data_json 字段包含 JSON 格式的记录。使用 json_extract(data_json, '$.字段名') 提取字段值。示例：SELECT id, json_extract(data_json, '$.name') AS name FROM sys_object_data WHERE object_key='customer'`,
                inputSchema: {
                  type: 'object',
                  properties: {
                    sql: { type: 'string', description: 'SELECT 或 WITH 语句' },
                  },
                  required: ['sql'],
                },
              },
            ],
          },
        };
      }

      if (method === 'tools/call') {
        const { name, arguments: args } = params;
        let result;

        if (name === 'list_objects') {
          result = this.listObjects();
        } else if (name === 'describe_object') {
          result = this.describeObject(args.object);
        } else if (name === 'query_records') {
          result = this.queryRecords(args);
        } else if (name === 'sql_query') {
          result = this.sqlQuery(args.sql);
        } else {
          throw new Error(`未知工具: ${name}`);
        }

        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          },
        };
      }

      throw new Error(`未知方法: ${method}`);
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32000,
          message: err.message,
        },
      };
    }
  }

  // 启动 stdio 服务
  async serve() {
    this.rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });

    this.rl.on('line', async (line) => {
      try {
        const request = JSON.parse(line);
        const response = await this.handleRequest(request);
        if (response) {
          process.stdout.write(JSON.stringify(response) + '\n');
        }
      } catch (err) {
        const errorResponse = {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: '解析错误' },
        };
        process.stdout.write(JSON.stringify(errorResponse) + '\n');
      }
    });

    this.rl.on('close', () => {
      this.close();
    });
  }
}

// 主函数
async function main() {
  const { dbPath: argPath } = parseArgs();
  const found = findDatabase(argPath);

  if (!found) {
    console.error('找不到数据库文件。');
    console.error('浏览器单机版的数据在浏览器内部，请先导出备份，然后用 --db 参数指定解压出的 local_app.db 文件路径。');
    process.exit(1);
  }

  const server = new McpServer(found.path);
  await server.open();
  await server.serve();
}

main().catch((err) => {
  console.error('启动失败:', err.message);
  process.exit(1);
});
