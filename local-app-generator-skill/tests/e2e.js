#!/usr/bin/env node
/*
 * 端到端测试（可选）：用主从示例 spec 生成浏览器版，启动本地服务，用 Playwright 驱动真实浏览器验证
 *   示例数据的汇总、明细关联、带出、实时计算、保存、明细对象引导页、对象模型编辑器。
 *   以及附件存储与旧附件迁移、xlsx 导入向导、zip 备份导出/导入、修改 spec 重新生成后的增量迁移。
 * 运行：npm run test:e2e
 * 依赖：playwright（npm i -D playwright 或全局安装），以及 Playwright 自带的 Chromium 或本机 Chrome。
 *       找不到 playwright 时打印提示并跳过（退出码 0），不影响 npm test。
 */
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  console.log('跳过端到端测试：没有找到 playwright。安装后重试：npm i -D playwright && npx playwright install chromium');
  process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const { scaffold } = require(path.join(ROOT, 'scripts/scaffold.js'));

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function launch() {
  try { return await chromium.launch(); } catch (e) { return chromium.launch({ channel: 'chrome' }); } // 没下载 Chromium 时用本机 Chrome
}

(async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lag-e2e-'));
  const log = console.log;
  console.log = () => {};
  scaffold(path.join(ROOT, 'assets/spec-master-detail-example.json'), out, 'browser');
  console.log = log;
  const port = await freePort();
  const server = spawn(process.execPath, [path.join(out, 'serve.js'), String(port)], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 500));

  let failed = 0;
  const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failed++; };
  const browser = await launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.fill('[name=pwd]', 'Admin@123');
    await page.fill('[name=pwd2]', 'Admin@123');
    await page.click('button[type=submit]');
    await page.waitForFunction(() => window.App && document.querySelector('#content .page'));

    const seed = await page.evaluate(async () => ({
      orders: (await App.DB.all("SELECT id, data_json FROM sys_object_data WHERE object_key='order' ORDER BY id")).map((r) => JSON.parse(r.data_json).total_amount),
      items: (await App.DB.all("SELECT parent_id, data_json FROM sys_object_data WHERE object_key='order_item'")).map((r) => ({ p: r.parent_id, ...JSON.parse(r.data_json) })),
      menus: (await App.DB.all('SELECT menu_key FROM sys_menu')).map((m) => m.menu_key),
    }));
    ok(seed.orders.join() === '377,419', `示例订单总额按明细汇总：${seed.orders.join(', ')}`);
    ok(seed.items.length === 4 && seed.items.every((r) => r.p && r.subtotal === r.quantity * r.unit_price), '示例明细关联到订单，小计按公式计算');
    ok(!seed.menus.includes('order_item'), '明细对象没有菜单');

    // 订单明细配置了 min_rows: 1，不填明细不能保存
    await page.evaluate(() => App.Main.navigate('order'));
    await page.click('[data-act=add]');
    const m0 = page.locator('.modal-mask').last();
    await m0.locator('[name=order_no]').fill('ORD-EMPTY');
    await m0.locator('.form [name=customer_id]').selectOption({ index: 1 });
    await m0.locator('[name=order_date]').fill('2026-01-01');
    await m0.locator('[data-act=ok]').click();
    await page.waitForTimeout(200);
    ok(await page.locator('.modal-mask').count() === 1 && /请至少添加一条订单明细/.test(await page.locator('.toast').last().innerText()), 'min_rows=1 时不填明细不能保存');
    await m0.locator('[data-act=close]').click();

    await page.click('[data-act=add]');
    const modal = page.locator('.modal-mask').last();
    await modal.locator('[name=order_no]').fill('ORD-E2E');
    await modal.locator('.form [name=customer_id]').selectOption({ index: 1 });
    await modal.locator('[name=order_date]').fill('2026-01-01');
    const row = modal.locator('[data-detail=order_item] tr').first();
    await row.locator('[name=product_id]').selectOption('1');
    await row.locator('[name=quantity]').fill('3');
    ok(await row.locator('[name=unit_price]').inputValue() === '89', '选产品后带出单价');
    ok(await row.locator('[name=subtotal]').inputValue() === '267', '小计实时计算');
    await modal.locator('[data-add-detail=order_item]').click();
    const row2 = modal.locator('[data-detail=order_item] tr').nth(1);
    await row2.locator('[name=product_id]').selectOption('4');
    await row2.locator('[name=quantity]').fill('2');
    ok(await modal.locator('.form [name=total_amount]').inputValue() === '291', '总金额实时汇总');
    await modal.locator('[data-act=ok]').click();
    await page.waitForTimeout(300);
    const saved = await page.evaluate(async () => {
      const o = await App.DB.get("SELECT id, data_json FROM sys_object_data WHERE object_key='order' AND data_json LIKE '%ORD-E2E%'");
      const n = (await App.DB.get('SELECT COUNT(*) AS c FROM sys_object_data WHERE parent_id=?', [o.id])).c;
      return { total: JSON.parse(o.data_json).total_amount, n };
    });
    ok(saved.total === 291 && saved.n === 2, `保存后总额 ${saved.total}，明细 ${saved.n} 条`);

    await page.locator('[data-view]').first().click();
    ok(/订单明细（\d+ 条）/.test(await page.locator('.modal-mask').last().innerText()), '“查看”详情显示明细列表');
    await page.locator('.modal-mask [data-act=ok]').last().click();

    await page.evaluate(() => App.Main.navigate('order_item'));
    await page.waitForTimeout(200);
    ok((await page.textContent('#content')).includes('是明细对象'), '直接打开明细对象显示引导');

    await page.evaluate(() => App.Main.navigate('object_meta'));
    await page.click('[data-act=add]');
    const ed = page.locator('.modal-mask').last();
    await ed.locator('[name=object_name]').fill('订单备注');
    await ed.locator('[name=object_key]').fill('order_note');
    await ed.locator('[name=object_type]').selectOption('detail');
    await ed.locator('[name=parent_key]').selectOption('order');
    await ed.locator('.fields-tbody tr [name=label]').first().fill('内容');
    await ed.locator('.fields-tbody tr [name=field_key]').first().fill('content');
    await ed.locator('[data-act=ok]').click();
    await page.waitForTimeout(300);
    const details = await page.evaluate(async () => (await App.Meta.get('order')).details.map((d) => d.object_key).join());
    ok(details === 'order_item,order_note', '对象模型管理里新建明细对象');

    // 没挂菜单的主对象：从对象模型管理点“数据”能打开
    await page.evaluate(() => App.Meta.save({ object_key: 'memo', object_name: '备忘', fields: [{ field_key: 'title', label: '标题', type: 'text' }], enable: true, createMenu: false }));
    await page.evaluate(() => App.Main.navigate('object_meta'));
    await page.locator('[data-open=memo]').click();
    await page.waitForTimeout(300);
    ok(await page.locator('#content [data-act=add]').count() === 1, '没挂菜单的主对象点“数据”能打开列表');

    // 停用明细对象：表单里不再出现，已有订单的总额不被清零
    await page.evaluate(async () => { await App.DB.run("UPDATE sys_object_meta SET enable=0 WHERE object_key='order_note'"); await App.DB.run("UPDATE sys_object_meta SET enable=0 WHERE object_key='order_item'"); });
    await page.evaluate(() => App.Main.navigate('order'));
    await page.locator('[data-edit]').first().click();
    const ed3 = page.locator('.modal-mask').last();
    ok(await ed3.locator('[data-detail]').count() === 0, '停用的明细对象不在表单里出现');
    await ed3.locator('[name=notes]').fill('改备注');
    await ed3.locator('[data-act=ok]').click();
    await page.waitForTimeout(300);
    const kept = await page.evaluate(async () => JSON.parse((await App.DB.get("SELECT data_json FROM sys_object_data WHERE data_json LIKE '%改备注%'")).data_json).total_amount);
    ok(kept === 291, `停用明细后编辑订单，总额保持 ${kept}`);

    // 已有账号登录：正确密码能登录，错误密码被拒绝
    const auth = await page.evaluate(async () => {
      await App.Auth.logout();
      let wrong = '';
      try { await App.Auth.login('admin', 'wrong-pwd'); } catch (e) { wrong = e.message; }
      const s = await App.Auth.login('admin', 'Admin@123');
      return { wrong, user: s && s.username };
    });
    ok(auth.user === 'admin' && /用户名或密码错误/.test(auth.wrong), `退出后重新登录：${auth.user}；错误密码：${auth.wrong}`);

    /* ---------- 附件存储：上传后数据库不含 Base64，可预览 ---------- */
    await page.evaluate(() => App.Meta.save({ object_key: 'doc', object_name: '文档', fields: [{ field_key: 'title', label: '标题', type: 'text' }, { field_key: 'att', label: '附件', type: 'file' }], enable: true, createMenu: false }));
    const att = await page.evaluate(async () => {
      const meta = await App.Meta.get('doc');
      const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
      const id = await App.Crud.create(meta, { title: '带附件', att: new File([png], 'a.png', { type: 'image/png' }) });
      const row = await App.DB.get('SELECT data_json FROM sys_object_data WHERE id=?', [id]);
      const v = JSON.parse(row.data_json).att;
      const blob = await App.Files.get(v.file_id);
      const reg = await App.DB.get('SELECT COUNT(*) AS c FROM sys_attachment WHERE file_id=?', [v.file_id]);
      return { noB64: !row.data_json.includes('"data":'), idOk: App.Files.ID_RE.test(v.file_id), size: blob && blob.size, expect: png.length, reg: reg.c };
    });
    ok(att.noB64 && att.idOk && att.size === att.expect && att.reg === 1, `附件存入附件存储，data_json 只有元信息（${att.size}/${att.expect} 字节，登记 ${att.reg}）`);
    await page.evaluate(() => App.Main.navigate('doc'));
    await page.waitForTimeout(300);
    await page.locator('[data-file-act=preview]').first().click();
    await page.waitForTimeout(300);
    ok(await page.locator('.modal-mask .file-preview-img').count() === 1, '列表中点击附件可以预览图片');
    await page.locator('.modal-mask [data-act=close]').last().click();

    /* ---------- 旧版 Base64 附件迁移 ---------- */
    const legacy = await page.evaluate(async () => {
      const r = await App.DB.run('INSERT INTO sys_object_data(object_key,data_json) VALUES(?,?)',
        ['doc', JSON.stringify({ title: '旧附件', att: { name: 'old.md', size: 5, type: 'text/markdown', data: btoa('hello') } })]);
      const moved = await App.Files.migrateLegacy();
      const v = JSON.parse((await App.DB.get('SELECT data_json FROM sys_object_data WHERE id=?', [r.lastId])).data_json).att;
      const text = v.file_id ? await (await App.Files.get(v.file_id)).text() : '';
      return { moved, hasData: 'data' in v, text };
    });
    ok(legacy.moved === 1 && !legacy.hasData && legacy.text === 'hello', `旧版 Base64 附件迁移到附件存储（迁移 ${legacy.moved} 个）`);

    /* ---------- 导入 xlsx ---------- */
    const XLSX = require(path.join(ROOT, 'assets/template/lib/xlsx.full.min.js'));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['标题'], ['导入一'], [''], ['导入二']]), '备忘');
    const xlsxBuf = Buffer.from(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
    await page.evaluate(() => App.Main.navigate('memo'));
    await page.waitForTimeout(300);
    ok(await page.locator('#content [data-act=import]').count() === 1 && await page.locator('#content [data-act=import-template]').count() === 1, '主对象列表有“导入”和“下载模板”按钮');
    await page.click('#content [data-act=import]');
    const wiz = page.locator('.modal-mask').last();
    await wiz.locator('[data-role=file]').setInputFiles({ name: 'memo.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsxBuf });
    await wiz.locator('[data-act=ok]').click();
    await page.waitForTimeout(800); // 首次打开时动态加载 SheetJS
    ok(await wiz.locator('[data-col="0"]').inputValue() === 'title', '导入向导自动匹配表头');
    await wiz.locator('[data-act=ok]').click();
    await page.waitForTimeout(300);
    ok(/可导入 2 行/.test(await wiz.innerText()), '错误预览：空行跳过，2 行可导入');
    await wiz.locator('[data-act=ok]').click();
    await page.waitForTimeout(400);
    const imported = await page.evaluate(async () => ({
      n: (await App.DB.get("SELECT COUNT(*) AS c FROM sys_object_data WHERE object_key='memo' AND data_json LIKE '%导入%'")).c,
      log: (await App.DB.get("SELECT COUNT(*) AS c FROM sys_operation_log WHERE operate_type='import'")).c,
    }));
    ok(imported.n === 2 && imported.log === 1, `导入 xlsx 写入 ${imported.n} 条并记录导入日志`);

    /* ---------- 导出 zip 备份后再导入 ---------- */
    await page.evaluate(() => App.Main.navigate('system_setting'));
    await page.waitForTimeout(300);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#content [data-act=export]')]);
    const zipPath = await dl.path();
    const zipHead = fs.readFileSync(zipPath).subarray(0, 4).toString('latin1');
    ok(/\.zip$/.test(dl.suggestedFilename()) && zipHead === 'PK\u0003\u0004', `导出完整备份为 zip：${dl.suggestedFilename()}`);
    await page.evaluate(async () => {
      const meta = await App.Meta.get('doc');
      const ids = (await App.DB.all("SELECT id FROM sys_object_data WHERE object_key='doc'")).map((r) => r.id);
      await App.Crud.removeMany(meta, ids); // 同时删掉附件文件，验证还原能写回
    });
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#content [data-act=import]')]);
    await fc.setFiles(zipPath);
    await page.locator('.modal-mask [data-act=ok]').last().click();
    await page.waitForTimeout(2500);
    const restored = await page.evaluate(async () => {
      const rows = await App.DB.all("SELECT data_json FROM sys_object_data WHERE object_key='doc'");
      const blobs = await Promise.all(rows.map((r) => App.Files.get(JSON.parse(r.data_json).att.file_id)));
      return { n: rows.length, files: blobs.filter(Boolean).length };
    });
    ok(restored.n === 2 && restored.files === 2, `导入 zip 备份还原记录 ${restored.n} 条、附件 ${restored.files} 个`);

    /* ---------- 修改 spec 重新生成：迁移预览与执行（会刷新页面，放在最后） ---------- */
    const spec2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/spec-master-detail-example.json'), 'utf8'));
    const target = spec2.objects.find((o) => o.object_type !== 'detail');
    target.fields.push({ field_key: 'e2e_extra', label: 'E2E新增', type: 'text' });
    const spec2Path = path.join(os.tmpdir(), `lag-e2e-spec-${process.pid}.json`);
    fs.writeFileSync(spec2Path, JSON.stringify(spec2));
    console.log = () => {};
    try { scaffold(spec2Path, out, 'browser'); } finally { console.log = log; fs.rmSync(spec2Path, { force: true }); }
    await page.reload();
    await page.waitForSelector('.modal-mask', { timeout: 10000 });
    const preview = await page.locator('.modal-mask').last().innerText();
    ok(/迁移预览/.test(preview) && /E2E新增/.test(preview), '重新生成后登录弹出迁移预览，列出新增字段');
    await page.locator('.modal-mask [data-act=ok]').last().click();
    await page.waitForTimeout(2500); // 迁移成功后约 1 秒自动刷新
    await page.waitForFunction(() => window.App && App.DB && document.querySelector('#content .page'));
    const mig = await page.evaluate(async (key) => {
      const meta = await App.Meta.get(key);
      const h = await App.DB.get("SELECT setting_value FROM sys_setting WHERE setting_key='applied_spec_hash'");
      return { field: meta.fields.some((f) => f.field_key === 'e2e_extra'), hash: h && h.setting_value === APP_CONFIG.specHash,
        backups: (await App.Backups.list()).length, log: (await App.DB.get("SELECT COUNT(*) AS c FROM sys_operation_log WHERE operate_type='migrate'")).c };
    }, target.object_key);
    ok(mig.field && mig.hash && mig.backups >= 1 && mig.log === 1, `执行迁移：新增字段 ${mig.field}，快照对齐 ${mig.hash}，迁移前备份 ${mig.backups} 份`);

    /* ---------- 旧库首次启动不覆盖界面修改 ---------- */
    // 模拟旧库：删除 spec 快照，用 SQL 直接改字段标签（绕过 Meta.save 的校验）
    await page.evaluate(async () => {
      await App.DB.run("DELETE FROM sys_setting WHERE setting_key='applied_spec_json'");
      await App.DB.run("DELETE FROM sys_setting WHERE setting_key='applied_spec_hash'");
      await App.DB.run("UPDATE sys_object_meta SET field_json=replace(field_json, '\"label\":\"订单号\"', '\"label\":\"订单编号\"') WHERE object_key='order'");
    });
    // 重新加载页面，模拟重新打开应用
    await page.reload();
    await page.waitForFunction(() => window.App && App.DB && document.querySelector('#content .page'));
    // 登录后不应弹出迁移预览（旧库首次启动直接以新 spec 为基线）
    const legacyCheck = await page.evaluate(async () => ({
      snapshot: await App.DB.get("SELECT setting_value FROM sys_setting WHERE setting_key='applied_spec_json'"),
      hash: await App.DB.get("SELECT setting_value FROM sys_setting WHERE setting_key='applied_spec_hash'"),
      field: JSON.parse((await App.DB.get("SELECT field_json FROM sys_object_meta WHERE object_key='order'")).field_json).find((f) => f.field_key === 'order_no').label,
      specHash: window.APP_CONFIG && window.APP_CONFIG.specHash,
    }));
    const hasSnapshot = !!legacyCheck.snapshot;
    const hasHash = legacyCheck.hash && legacyCheck.hash.setting_value === legacyCheck.specHash;
    ok(hasSnapshot && hasHash && legacyCheck.field === '订单编号', `旧库首次启动：快照已写入 ${hasSnapshot}，hash 对齐 ${hasHash}，界面修改保留 "${legacyCheck.field}"`);
    // 页面不应有迁移预览弹窗
    const previewCount = await page.locator('.modal-mask').count();
    ok(previewCount === 0, `旧库首次启动不弹出迁移预览（弹窗数 ${previewCount}）`);

    ok(!errors.length, `页面无报错${errors.length ? '：' + errors.join('; ') : ''}`);
  } catch (e) {
    ok(false, '测试中断：' + e.message.split('\n')[0]);
  } finally {
    await browser.close();
    server.kill();
    fs.rmSync(out, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed} 项失败` : '\n端到端测试全部通过');
  process.exit(failed ? 1 : 0);
})();
