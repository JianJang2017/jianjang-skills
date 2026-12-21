/*
 * 3.6 性能测试：生成 10 万条工单数据，测量带索引筛选首页耗时。
 * 用法：node scripts/perf-test.js [N]
 *   N 默认 100000
 *
 * 目标：首页（20 条）筛选耗时 ≤ 500 ms
 */
const path = require('path');
const fs = require('fs');

// 加载 sql-wasm-binary.js 的 base64 wasm
const binSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'template', 'lib', 'sql-wasm-binary.js'), 'utf8');
const m = /window\.SQL_WASM_BASE64="([^"]+)"/.exec(binSrc);
const wasmBase64 = m[1];
const wasmBinary = Uint8Array.from(atob(wasmBase64), (c) => c.charCodeAt(0));

const initSqlJs = require(path.join(__dirname, '..', 'assets', 'template', 'lib', 'sql-wasm.js'));
const { buildListQuery } = require(path.join(__dirname, '..', 'assets', 'template', 'js', 'query.js'));
const Model = require(path.join(__dirname, '..', 'assets', 'template', 'js', 'model.js'));

const N = parseInt(process.argv[2], 10) || 100000;
const BATCH = 2000;

async function main() {
  const SQL = await initSqlJs({ wasmBinary });
  const db = new SQL.Database();

  // 建表
  db.exec(`
    CREATE TABLE sys_object_meta (
      id INTEGER PRIMARY KEY, object_key TEXT UNIQUE, object_name TEXT,
      description TEXT, field_json TEXT, object_type TEXT, parent_key TEXT,
      display_field TEXT, rules_json TEXT, min_rows INTEGER, enable INTEGER
    );
    CREATE TABLE sys_object_data (
      id INTEGER PRIMARY KEY, object_key TEXT, data_json TEXT,
      parent_id INTEGER, creator INTEGER, created_at TEXT, updated_at TEXT
    );
    CREATE INDEX idx_od_key ON sys_object_data(object_key);
  `);

  // 写元数据（模拟工单对象，status 字段 indexed）
  const fields = [
    { field_key: 'title', label: '标题', type: 'text', show_table: true },
    { field_key: 'status', label: '状态', type: 'select', options: ['待处理', '处理中', '已关闭'], show_table: true, indexed: true },
    { field_key: 'priority', label: '优先级', type: 'select', options: ['低', '中', '高'], show_table: true, indexed: true },
    { field_key: 'assignee', label: '负责人', type: 'text', show_table: true },
    { field_key: 'amount', label: '金额', type: 'number', show_table: true },
    { field_key: 'created_date', label: '创建日期', type: 'date', show_table: true },
  ];
  const meta = {
    object_key: 'ticket', object_name: '工单', object_type: 'main',
    fields, rules: [], min_rows: 0, enable: true,
  };
  db.run(
    'INSERT INTO sys_object_meta(object_key,object_name,description,field_json,object_type,parent_key,display_field,rules_json,min_rows,enable) VALUES(?,?,?,?,?,?,?,?,?,?)',
    ['ticket', '工单', '', JSON.stringify(fields), 'main', null, 'title', '[]', 0, 1]
  );

  // 批量插入数据
  console.log(`插入 ${N} 条工单数据…`);
  const t0 = Date.now();
  const statuses = ['待处理', '处理中', '已关闭'];
  const priorities = ['低', '中', '高'];
  db.exec('BEGIN');
  for (let i = 1; i <= N; i++) {
    const data = {
      title: `工单 #${i}`,
      status: statuses[i % 3],
      priority: priorities[i % 3],
      assignee: `user_${i % 50}`,
      amount: Math.round(Math.random() * 10000 * 100) / 100,
      created_date: `2024-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
    };
    const ts = `2024-01-01 00:00:00`;
    db.run(
      'INSERT INTO sys_object_data(object_key,data_json,created_at,updated_at) VALUES(?,?,?,?)',
      ['ticket', JSON.stringify(data), ts, ts]
    );
    if (i % BATCH === 0) {
      db.exec('COMMIT');
      db.exec('BEGIN');
      if (i % 20000 === 0) process.stdout.write(`  ${i}/${N}\n`);
    }
  }
  db.exec('COMMIT');
  const insertMs = Date.now() - t0;
  console.log(`插入完成：${insertMs} ms`);

  // 创建表达式索引
  const idxStart = Date.now();
  db.exec(`CREATE INDEX idx_od_ticket_status ON sys_object_data(json_extract(data_json,'$.status')) WHERE object_key='ticket'`);
  db.exec(`CREATE INDEX idx_od_ticket_priority ON sys_object_data(json_extract(data_json,'$.priority')) WHERE object_key='ticket'`);
  const idxMs = Date.now() - idxStart;
  console.log(`索引创建：${idxMs} ms`);

  // 测试 1：筛选状态=已关闭
  const q1 = buildListQuery(meta, { filters: { status: '已关闭' }, page: 1, size: 20 }, {});
  const r1t0 = Date.now();
  const stmt1 = db.prepare(q1.countSql);
  stmt1.bind(q1.countParams);
  stmt1.step();
  const count1Val = stmt1.getAsObject({}).c;
  stmt1.free();
  const stmt1b = db.prepare(q1.sql);
  stmt1b.bind(q1.params);
  stmt1b.step();
  stmt1b.free();
  const r1Ms = Date.now() - r1t0;

  // 测试 2：关键字搜索
  const q2 = buildListQuery(meta, { keyword: '工单 #50000', page: 1, size: 20 }, {});
  const r2t0 = Date.now();
  const stmt2 = db.prepare(q2.sql);
  stmt2.bind(q2.params);
  stmt2.step();
  stmt2.free();
  const r2Ms = Date.now() - r2t0;

  // 测试 3：筛选 + 排序 + 分页（第 1000 页）
  const q3 = buildListQuery(meta, { filters: { status: '处理中' }, sort: { field: 'amount', order: 'desc' }, page: 1000, size: 20 }, {});
  const r3t0 = Date.now();
  const stmt3 = db.prepare(q3.sql);
  stmt3.bind(q3.params);
  stmt3.step();
  stmt3.free();
  const r3Ms = Date.now() - r3t0;

  // 输出结果
  console.log('');
  console.log('=== 性能测试结果 ===');
  console.log(`数据量：${N} 条`);
  console.log(`筛选 status=已关闭：首页 ${r1Ms} ms（共 ${count1Val} 条）`);
  console.log(`关键字搜索：首页 ${r2Ms} ms`);
  console.log(`筛选+排序+深分页：第 1000 页 ${r3Ms} ms`);
  console.log('');
  const pass = r1Ms <= 500;
  console.log(`首页筛选 ≤ 500 ms：${pass ? '✅ 通过' : '❌ 失败'}（${r1Ms} ms）`);
  process.exit(pass ? 0 : 1);
}

main().catch((err) => { console.error(err); process.exit(1); });
