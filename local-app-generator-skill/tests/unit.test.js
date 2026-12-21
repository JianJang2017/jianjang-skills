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

test('校验：菜单分组 key 不能和对象标识重名，对象引用的分组必须存在', () => {
  const groups = (key) => Model.normalizeConfig({ menuGroups: [{ key, name: 'G' }], objects: [{ ...product, menu: { group: key } }] });
  assert.throws(() => Model.checkModel(groups('product')), /与对象标识重名/);
  assert.throws(() => Model.checkModel(groups('object_meta')), /内置页面/);
  assert.doesNotThrow(() => Model.checkModel(groups('product_group')));
  assert.throws(() => Model.checkModel(Model.normalizeConfig({ menuGroups: [], objects: [{ ...product, menu: { group: 'nope' } }] })), /菜单分组「nope」不存在/);
});

test('明细最少行数：默认 0，显式配置生效，主对象没有该属性', () => {
  const cfg = Model.normalizeConfig({ objects: [product, order(), item(), { ...item(), object_key: 'order_note', min_rows: 2 }] });
  assert.equal(cfg.objects[2].min_rows, 0);
  assert.equal(cfg.objects[3].min_rows, 2);
  assert.equal(cfg.objects[0].min_rows, undefined);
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
  for (const f of ['index.html', 'app.config.js', 'spec.json', 'serve.js', 'js/model.js', 'js/formula.js', 'electron/main.js', 'electron/app.config.js']) {
    assert.ok(fs.existsSync(path.join(out, f)), f);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(out, 'electron/package.json'), 'utf8'));
  assert.match(pkg.name, /^lag-test-/);
  // 用应用目录里的 spec.json 原地重新生成也可以
  console.log = () => {};
  try { scaffold(path.join(out, 'spec.json'), out, 'browser'); } finally { console.log = quiet; }
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
  fs.rmSync(out, { recursive: true, force: true });
});

test('scaffold：拒绝写入非空的非生成目录', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lag-test-'));
  fs.writeFileSync(path.join(out, 'mine.txt'), 'keep');
  assert.throws(() => scaffold(path.join(ROOT, 'assets/spec-example.json'), out, 'browser'), /不是空目录/);
  assert.equal(fs.readFileSync(path.join(out, 'mine.txt'), 'utf8'), 'keep');
  fs.rmSync(out, { recursive: true, force: true });
});

/* ---------- 增量迁移、导入、备份 ---------- */
const Zip = require(path.join(ROOT, 'assets/template/js/zip.js'));
const Importer = require(path.join(ROOT, 'assets/template/js/importer.js'));
const { specHash } = require(path.join(ROOT, 'scripts/scaffold.js'));

const fd = (k, t, x = {}) => ({ field_key: k, label: k, type: t, ...x });
const clone = (v) => JSON.parse(JSON.stringify(v));
const findChange = (list, op, fieldKey, prop) => list.find((c) => c.op === op && (!fieldKey || c.field_key === fieldKey) && (!prop || c.prop === prop));

function migrationCase() {
  const base = Model.normalizeConfig({ objects: [{ object_key: 'c', object_name: '客户',
    fields: [fd('name', 'text'), fd('memo', 'text'), fd('old', 'text'), fd('score', 'number'), fd('tel', 'text'), fd('lv', 'select', { options: ['A', 'B'] })] }] });
  const current = clone(base);
  current.objects[0].fields.find((f) => f.field_key === 'tel').label = '手机';
  const next = Model.normalizeConfig({ menuGroups: [{ key: 'g1', name: '分组' }], objects: [
    { object_key: 'c', object_name: '客户档案', menu: { group: 'g1' },
      fields: [fd('name', 'textarea'), fd('memo', 'number'), fd('score', 'text'), fd('tel', 'text', { label: '电话' }), fd('lv', 'text'), fd('email', 'text')] },
    { object_key: 'o', object_name: '订单', fields: [fd('no', 'text')] },
  ] });
  return { base, current, next };
}

test('diffSpec：新增、修改、隐藏、类型兼容判断与三方冲突', () => {
  const { base, current, next } = migrationCase();
  const d = Model.diffSpec(base, next, current);
  assert.equal(findChange(d, 'add_menu_group').status, 'apply');
  assert.equal(findChange(d, 'add_object').object_key, 'o');
  assert.equal(findChange(d, 'update_object', null, 'object_name').status, 'apply');
  assert.equal(findChange(d, 'add_field', 'email').status, 'apply');
  assert.equal(findChange(d, 'deprecate_field', 'old').status, 'apply');
  assert.equal(findChange(d, 'change_type', 'name').status, 'apply'); // text → textarea
  assert.equal(findChange(d, 'change_type', 'score').status, 'apply'); // number → text
  assert.equal(findChange(d, 'change_type', 'lv').status, 'apply'); // select → text
  assert.equal(findChange(d, 'change_type', 'memo').status, 'blocked'); // text → number
  const tel = findChange(d, 'update_field', 'tel', 'label');
  assert.equal(tel.status, 'conflict');
  assert.equal(tel.from, '手机');
  // 没有快照时以 current 为基线；内容相同则没有变更
  assert.equal(Model.diffSpec(null, current, current).length, 0);
  // 删除对象被阻止，隐藏字段重新加回可恢复
  const removed = Model.diffSpec(next, Model.normalizeConfig({ menuGroups: next.menuGroups, objects: [next.objects[0]] }), next);
  assert.equal(findChange(removed, 'remove_object').status, 'blocked');
  const hidden = clone(current);
  hidden.objects[0].fields.find((f) => f.field_key === 'old').deprecated = true;
  const restoreBase = clone(hidden);
  restoreBase.objects[0].fields = restoreBase.objects[0].fields.filter((f) => f.field_key !== 'old');
  assert.equal(findChange(Model.diffSpec(restoreBase, current, hidden), 'restore_field', 'old').status, 'apply');
});

test('mergeSpec：只应用 apply 项，合并结果通过 checkModel，不修改入参', () => {
  const { base, current, next } = migrationCase();
  const snapshot = JSON.stringify(current);
  const merged = Model.mergeSpec(current, Model.diffSpec(base, next, current));
  assert.doesNotThrow(() => Model.checkModel(merged));
  assert.equal(JSON.stringify(current), snapshot);
  const c = merged.objects.find((o) => o.object_key === 'c');
  const f = (k) => c.fields.find((x) => x.field_key === k);
  assert.equal(f('tel').label, '手机'); // 冲突保留当前值
  assert.equal(f('memo').type, 'text'); // 被阻止的类型变更不生效
  assert.equal(f('name').type, 'textarea');
  assert.equal(f('old').deprecated, true);
  assert.equal(f('lv').options, undefined); // select 改 text 后去掉 options
  assert.ok(f('email'));
  assert.deepEqual(merged.objects.map((o) => o.object_key), ['c', 'o']);
  assert.deepEqual(merged.menuGroups.map((g) => g.key), ['g1']);
});

test('checkModel：公式、显示字段、汇总规则不能引用已隐藏字段', () => {
  const cfg = (fields, extra = {}) => Model.normalizeConfig({ objects: [{ object_key: 'p', object_name: '产品', fields, ...extra }] });
  assert.throws(() => Model.checkModel(cfg([fd('price', 'number', { deprecated: true }), fd('total', 'number', { formula: 'price * 2' })])), /已隐藏/);
  assert.throws(() => Model.checkModel(cfg([fd('name', 'text', { deprecated: true }), fd('code', 'text')], { display_field: 'name' })), /已隐藏/);
  assert.doesNotThrow(() => Model.checkModel(cfg([fd('name', 'text'), fd('old', 'text', { deprecated: true })])));
  assert.equal(Model.normalizeField(fd('x', 'text', { deprecated: true })).deprecated, true);
});

test('importer：三级表头匹配与必填检查', () => {
  const fields = [fd('name', 'text', { label: '客户名称', required: true }), fd('amount', 'number', { label: '金额' }),
    fd('vip', 'switch', { label: 'VIP' }), fd('old', 'text', { label: '旧字段', deprecated: true }),
    fd('total', 'number', { label: '合计', formula: 'amount * 2' }), fd('att', 'file', { label: '附件' })];
  const m = Importer.mapHeaders(['客户名称*', 'amount', 'ＶＩＰ', '旧字段', '合计', '附件', '其他'], fields);
  assert.deepEqual(m.mapping, { 0: 'name', 1: 'amount', 2: 'vip' });
  assert.deepEqual(m.unmatched, ['旧字段', '合计', '附件', '其他']);
  assert.equal(m.missingRequired.length, 0);
  assert.deepEqual(Importer.mapHeaders(['金额'], fields).missingRequired.map((f) => f.field_key), ['name']);
  assert.deepEqual(Importer.templateHeaders(fields), ['客户名称*', '金额', 'VIP']);
});

test('importer：行转换（数字、日期、下拉、开关、关联、必填）', () => {
  const fields = [fd('name', 'text', { required: true }), fd('amount', 'number'), fd('day', 'date'),
    fd('lv', 'select', { options: ['A', 'B'] }), fd('vip', 'switch'), fd('owner', 'reference', { ref_object: 'u' })];
  const mapping = { 0: 'name', 1: 'amount', 2: 'day', 3: 'lv', 4: 'vip', 5: 'owner' };
  const refIndex = Importer.buildRefIndex(fields, { label: { u: 'name' }, records: { u: [
    { id: 1, data: { name: '张三' } }, { id: 2, data: { name: '李四' } }, { id: 3, data: { name: '李四' } }] } });
  const ok = Importer.convertRow(['甲公司', '1,200.5', 46023, 'a', '是', '张三'], mapping, fields, refIndex);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.data, { name: '甲公司', amount: 1200.5, day: '2026-01-01', lv: 'A', vip: true, owner: 1 });
  const bad = Importer.convertRow(['', 'abc', '2026年2月30日', 'C', '也许', '李四'], mapping, fields, refIndex);
  assert.equal(bad.errors.length, 6);
  assert.match(bad.errors.join('|'), /必填.*数字.*日期.*可选项.*是.*同名/);
  assert.match(Importer.convertRow(['x', '', '', '', '', '王五'], mapping, fields, refIndex).errors[0], /找不到/);
  assert.equal(Importer.toDate('2026/1/2'), '2026-01-02');
  assert.equal(Importer.toDate('2026.12.16'), '2026-12-16');
  assert.equal(Importer.toDate('2026-13-01'), null);
});

test('zip：STORE 读写往返、CRC32 校验和文件头识别', () => {
  const bin = new Uint8Array(70000).map((_, i) => (i * 7) & 255);
  const z = Zip.write([{ name: 'manifest.json', data: JSON.stringify({ v: 1 }) }, { name: 'attachments/2026-12/附件.bin', data: bin }]);
  assert.ok(Zip.isZip(z));
  const entries = Zip.read(z);
  assert.deepEqual(entries.map((e) => e.name), ['manifest.json', 'attachments/2026-12/附件.bin']);
  assert.equal(new TextDecoder().decode(entries[0].data), '{"v":1}');
  assert.deepEqual(Buffer.from(entries[1].data), Buffer.from(bin));
  assert.equal(Zip.crc32(new TextEncoder().encode('123456789')).toString(16), 'cbf43926');
  const bad = z.slice();
  bad[45] ^= 1; // 第一个条目的数据区
  assert.throws(() => Zip.read(bad), /校验失败/);
  assert.throws(() => Zip.read(new Uint8Array(10)), /不是有效的 zip/);
  assert.equal(Zip.isZip(new TextEncoder().encode('SQLite format 3\0')), false);
});

test('specHash：与属性顺序无关，内容变化时改变，写入生成的配置', () => {
  const a = specHash({ title: 'X', objects: [{ object_key: 'a', fields: [{ field_key: 'f', type: 'text' }] }] });
  const b = specHash({ objects: [{ fields: [{ type: 'text', field_key: 'f' }], object_key: 'a' }], title: 'X' });
  const c = specHash({ title: 'X', objects: [{ object_key: 'a', fields: [{ field_key: 'f', type: 'textarea' }] }] });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^[0-9a-f]{16}$/);
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/spec-example.json'), 'utf8'));
  const cfg1 = loadConfig(generateConfig(spec));
  const cfg2 = loadConfig(generateConfig(clone(spec)));
  assert.match(cfg1.specHash, /^[0-9a-f]{16}$/);
  assert.equal(cfg1.specHash, cfg2.specHash);
});
