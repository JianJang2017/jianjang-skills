/*
 * 单元测试：公式解析、配置规范化与校验、汇总计算、scaffold 参数解析和生成结果。
 * 运行：npm test（需要 Node.js 18+，不依赖第三方包）
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const Formula = require(path.join(ROOT, 'assets/template/js/formula.js'));
const Model = require(path.join(ROOT, 'assets/template/js/model.js'));
const { scaffold, generateConfig, parseArgs } = require(path.join(ROOT, 'scripts/scaffold.js'));

/** 执行生成的 app.config.js，拿到 window.APP_CONFIG */
function loadConfig(js) {
  const window = {};
  new Function('window', js)(window);
  return window.APP_CONFIG;
}

const product = {
  object_key: 'product', object_name: '产品',
  fields: [{ field_key: 'name', label: '名称', type: 'text' }, { field_key: 'price', label: '单价', type: 'number' }],
};
const order = (extra = {}) => ({
  object_key: 'order', object_name: '订单',
  fields: [{ field_key: 'order_no', label: '单号', type: 'text' }, { field_key: 'total', label: '总额', type: 'number' }],
  rules: [{ type: 'sum', target: 'total', detail: 'order_item', field: 'subtotal' }],
  ...extra,
});
const item = (fields) => ({
  object_key: 'order_item', object_type: 'detail', object_name: '明细', parent_key: 'order',
  fields: fields || [
    { field_key: 'product_id', label: '产品', type: 'reference', ref_object: 'product', cascade_fields: { price: 'unit_price' } },
    { field_key: 'quantity', label: '数量', type: 'number' },
    { field_key: 'unit_price', label: '单价', type: 'number' },
    { field_key: 'subtotal', label: '小计', type: 'number', formula: 'quantity * unit_price' },
  ],
});
const check = (objects) => Model.checkModel(Model.normalizeConfig({ objects }));

test('公式：四则运算、括号、两位小数、缺值', () => {
  assert.equal(Formula.evaluate('quantity * unit_price', { quantity: 3, unit_price: 2.5 }), 7.5);
  assert.equal(Formula.evaluate('(a + b) * 2 - c / 4', { a: 1, b: 2, c: 8 }), 4);
  assert.equal(Formula.evaluate('a / 3', { a: 1 }), 0.33);
  assert.equal(Formula.evaluate('a / b', { a: 1, b: 0 }), null);
  assert.deepEqual([...Formula.fieldsOf('quantity * unit_price + quantity')].sort(), ['quantity', 'unit_price']);
});

test('公式：拒绝非法表达式（不走 eval）', () => {
  for (const bad of ['alert(1)', 'a; b', 'a ** b', 'constructor.constructor', '1 +']) {
    assert.throws(() => Formula.parse(bad), undefined, bad);
  }
});

test('校验：合法的主从配置通过', () => {
  assert.doesNotThrow(() => check([product, order(), item()]));
});

test('校验：常见错误配置被拒绝', () => {
  const cases = [
    [[{ ...product, object_key: 'Bad' }], /不合法/],
    [[product, order(), item(), { ...product, object_key: 'object_meta' }], /内置页面/],
    [[product, order({ rules: [{ type: 'sum', target: 'total', detail: 'order_item', field: 'nope' }] }), item()], /明细字段/],
    [[product, order({ rules: [{ type: 'avg', target: 'total', detail: 'order_item', field: 'subtotal' }] }), item()], /规则类型/],
    [[product, order(), { ...item(), parent_key: 'missing' }], /父对象/],
    [[product, order({ rules: [] }), item([{ field_key: 'p', label: '产品', type: 'reference', ref_object: 'order_item' }])], /不能关联明细对象/],
    [[product, order({ rules: [] }), item([{ field_key: 'p', label: '产品', type: 'reference', ref_object: 'product', cascade_fields: { nope: 'p' } }])], /带出字段/],
    [[product, order({ rules: [] }), item([{ field_key: 'x', label: 'X', type: 'number', formula: 'y * 2' }])], /引用的字段/],
    [[product, order({ rules: [] }), item([{ field_key: 'f', label: '附件', type: 'file' }])], /附件/],
    [[product, product], /重复/],
  ];
  for (const [objects, re] of cases) assert.throws(() => check(objects), re, re.source);
});

test('计算：明细公式 → 汇总规则 → 主对象公式', () => {
  const cfg = Model.normalizeConfig({ objects: [product, order({ fields: [...order().fields, { field_key: 'tax', label: '税', type: 'number', formula: 'total * 0.1' }] }), item()] });
  const [, o, d] = cfg.objects;
  const rows = [{ quantity: 1, unit_price: 5000 }, { quantity: 2, unit_price: 200 }];
  rows.forEach((r) => Model.computeFormulas(d.fields, r));
  assert.deepEqual(rows.map((r) => r.subtotal), [5000, 400]);
  const main = {};
  Model.applyRules(o, main, { order_item: rows });
  Model.computeFormulas(o.fields, main);
  assert.equal(main.total, 5400);
  assert.equal(main.tax, 540);
  assert.deepEqual([...Model.computedKeys(o)].sort(), ['tax', 'total']);
});

test('计算：没有传入的明细对象（如已停用）不参与汇总，目标字段保留原值', () => {
  const cfg = Model.normalizeConfig({ objects: [product, order(), item()] });
  const main = { total: 99 };
  Model.applyRules(cfg.objects[1], main, {});
  assert.equal(main.total, 99);
  Model.applyRules(cfg.objects[1], main, { order_item: [] });
  assert.equal(main.total, 0);
});

test('兼容：旧格式 subModel + computed_fields 自动转为明细对象和汇总规则', () => {
  const cfg = Model.normalizeConfig({ objects: [product, {
    object_key: 'order', object_name: '订单',
    fields: [{ field_key: 'total', label: '总额', type: 'number', computed: true }],
    subModel: { name: '明细', fields: [
      { field_key: 'quantity', label: '数量', type: 'number' },
      { field_key: 'unit_price', label: '单价', type: 'number' },
      { field_key: 'subtotal', label: '小计', type: 'number', computed: true }] },
    computed_fields: { total: { type: 'sum', source: 'subModel', field: 'subtotal' } },
    sampleData: [{ _details: [{ quantity: 2, unit_price: 3 }] }],
  }] });
  Model.checkModel(cfg);
  const detail = cfg.objects.find((o) => o.object_key === 'order_detail');
  assert.equal(detail.object_type, 'detail');
  assert.equal(detail.fields.find((f) => f.field_key === 'subtotal').formula, 'quantity * unit_price');
  assert.deepEqual(cfg.objects[1].rules, [{ type: 'sum', target: 'total', detail: 'order_detail', field: 'subtotal' }]);
  assert.deepEqual(Object.keys(cfg.objects[1].sampleData[0]._details), ['order_detail']);
});

test('scaffold 参数：位置参数、--mode、--mode= 和错误输入', () => {
  assert.equal(parseArgs(['s.json', 'out']).mode, 'both');
  assert.equal(parseArgs(['s.json', 'out', 'browser']).mode, 'browser');
  assert.equal(parseArgs(['s.json', 'out', '--mode', 'electron']).mode, 'electron');
  assert.equal(parseArgs(['--mode=browser', 's.json', 'out']).mode, 'browser');
  assert.throws(() => parseArgs(['s.json', 'out', '--mode', 'web']), /模式只能是/);
  assert.throws(() => parseArgs(['s.json', 'out', '--foo']), /未知参数/);
  assert.throws(() => parseArgs(['s.json', 'out', 'electron', '--mode', 'browser']), /参数过多/);
});

test('scaffold：assets 下所有示例 spec 都能生成，明细对象不挂菜单', () => {
  const specs = fs.readdirSync(path.join(ROOT, 'assets')).filter((f) => /^spec.*\.json$/.test(f));
  assert.ok(specs.length >= 3);
  for (const f of specs) {
    const cfg = loadConfig(generateConfig(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', f), 'utf8'))));
    assert.ok(cfg.objects.length, f);
    cfg.objects.filter((o) => o.object_type === 'detail').forEach((o) => assert.equal(o.menu, false, `${f}: ${o.object_key}`));
  }
});

test('scaffold：重新生成会清掉残留文件，保留数据库和 node_modules', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lag-test-'));
  const spec = path.join(ROOT, 'assets/spec-master-detail-example.json');
  const quiet = console.log;
  console.log = () => {};
  try {
    scaffold(spec, out, 'both');
    fs.writeFileSync(path.join(out, 'js/stale.js'), '');
    fs.writeFileSync(path.join(out, 'electron/js/stale.js'), '');
    fs.writeFileSync(path.join(out, 'local_app.db'), 'data');
    fs.mkdirSync(path.join(out, 'electron/node_modules/x'), { recursive: true });
    scaffold(spec, out, 'both');
  } finally {
    console.log = quiet;
  }
  assert.ok(!fs.existsSync(path.join(out, 'js/stale.js')));
  assert.ok(!fs.existsSync(path.join(out, 'electron/js/stale.js')));
  assert.equal(fs.readFileSync(path.join(out, 'local_app.db'), 'utf8'), 'data');
  assert.ok(fs.existsSync(path.join(out, 'electron/node_modules/x')));
  for (const f of ['index.html', 'app.config.js', 'serve.js', 'js/model.js', 'js/formula.js', 'electron/main.js', 'electron/app.config.js']) {
    assert.ok(fs.existsSync(path.join(out, f)), f);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(out, 'electron/package.json'), 'utf8'));
  assert.match(pkg.name, /^lag-test-/);
  fs.rmSync(out, { recursive: true, force: true });
});

test('scaffold：拒绝写入非空的非生成目录', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lag-test-'));
  fs.writeFileSync(path.join(out, 'mine.txt'), 'keep');
  assert.throws(() => scaffold(path.join(ROOT, 'assets/spec-example.json'), out, 'browser'), /不是空目录/);
  assert.equal(fs.readFileSync(path.join(out, 'mine.txt'), 'utf8'), 'keep');
  fs.rmSync(out, { recursive: true, force: true });
});
