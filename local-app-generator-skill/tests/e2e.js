#!/usr/bin/env node
/*
 * 端到端测试（可选）：用主从示例 spec 生成浏览器版，启动本地服务，用 Playwright 驱动真实浏览器验证
 *   示例数据的汇总、明细关联、带出、实时计算、保存、明细对象引导页、对象模型编辑器。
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
