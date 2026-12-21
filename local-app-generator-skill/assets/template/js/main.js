/*
 * 总调度：启动建库 → 登录 → 布局（顶栏 + 侧边菜单 + 内容区）→ 按 hash 路由切换页面。
 * 内置页面用 menu_key 路由；绑定自定义对象的菜单交给 App.Crud.renderPage。
 */
(function () {
  const App = (window.App = window.App || {});
  const root = () => document.getElementById('app');
  let activeKey = null;

  async function appTitle() {
    // 局域网模式：优先用配置，避免登录前查询数据库
    if (App.DB.isLan()) {
      return (window.APP_CONFIG && window.APP_CONFIG.title) || '本地应用';
    }
    const r = await App.DB.get("SELECT setting_value FROM sys_setting WHERE setting_key='app_title'");
    return (r && r.setting_value) || (window.APP_CONFIG && window.APP_CONFIG.title) || '本地应用';
  }

  /* ---------- 系统设置页：应用标题、数据库备份/恢复 ---------- */
  async function renderSettingPage(container) {
    const { esc, toast, download, pickFile, confirm } = App.UI;
    const info = await App.DB.storageInfo();
    const fmtBytes = (n) => {
      n = Number(n) || 0;
      if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
      if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
      return `${(n / 1024).toFixed(1)} KB`;
    };
    async function drawAttachInfo() {
      const box = container.querySelector('[data-role=attach-info]');
      if (!box) return;
      try {
        const a = await App.Files.storageInfo();
        const free = a.quota != null ? fmtBytes(Math.max(0, a.quota - (a.usage || 0))) : '';
        box.innerHTML = `
          <tr><th>附件数量</th><td>${a.count} 个</td></tr>
          <tr><th>附件总大小</th><td>${esc(fmtBytes(a.size))}</td></tr>
          ${free ? `<tr><th>浏览器剩余空间</th><td>${esc(free)}（已用 ${esc(fmtBytes(a.usage))} / 配额 ${esc(fmtBytes(a.quota))}）</td></tr>` : ''}`;
      } catch (err) {
        box.innerHTML = `<tr><td colspan="2" class="muted">附件统计读取失败：${esc(err.message)}</td></tr>`;
      }
    }

    const company = await App.Print.companyInfo();
    container.innerHTML = `
      <div class="page-header"><h2>系统设置</h2></div>
      <div class="card">
        <h3>基础设置</h3>
        <form class="form form-inline" data-form="title">
          <label>应用标题<input class="input" name="title" value="${esc(await appTitle())}" maxlength="40"></label>
          <button class="btn btn-primary" type="submit">保存</button>
        </form>
      </div>
      <div class="card">
        <h3>单位信息</h3>
        <p class="hint">打印单据时使用：单位名称作为默认抬头，地址和联系电话打印在单据底部。电话留空时打印一条空线，可手写。</p>
        <form class="form form-inline" data-form="company">
          <label>单位名称<input class="input" name="name" value="${esc(company.name)}" maxlength="60"></label>
          <label>联系地址<input class="input" name="address" value="${esc(company.address)}" maxlength="120" style="min-width:320px"></label>
          <label>联系电话<input class="input" name="phone" value="${esc(company.phone)}" maxlength="60"></label>
          <button class="btn btn-primary" type="submit">保存</button>
        </form>
      </div>
      <div class="card">
        <h3>数据存储信息</h3>
        <table class="info-table">
          <tr><th>存储类型</th><td>${esc(info.type)}</td></tr>
          <tr><th>存储位置</th><td><code style="font-size:12px;word-break:break-all;">${esc(info.location)}</code></td></tr>
          <tr><th>数据库引擎</th><td>${esc(info.engine)}</td></tr>
          ${info.size ? `<tr><th>数据库大小</th><td>${esc(info.size)}</td></tr>` : ''}
          ${info.description ? `<tr><td colspan="2" style="padding-top:8px;color:#667085;font-size:13px;">${esc(info.description)}</td></tr>` : ''}
        </table>
      </div>
      <div class="card">
        <h3>🤖 AI 查询（MCP Server）</h3>
        <p class="hint">让 Claude Code / Cursor 用自然语言查询应用数据（只读，不修改数据）。需要 Node.js >= 22.13。</p>
        <div id="mcp-config-section">
          <p class="muted">检测中…</p>
        </div>
      </div>
      <div class="card">
        <h3>附件存储</h3>
        <table class="info-table" data-role="attach-info"><tr><td class="muted">统计中…</td></tr></table>
        <div style="display:flex;gap:12px;margin:16px 0 0;">
          <button class="btn" data-act="clean-orphans">🧹 清理未引用附件</button>
        </div>
        <p class="hint" style="margin-top:8px;">删除附件存储中没有被任何记录引用的文件（例如保存中断留下的文件），不会影响已有记录。</p>
      </div>
      <div class="card">
        <h3>迁移前备份</h3>
        <p class="hint">每次按新配置迁移元数据前自动保存，最多保留 5 份。还原会用该备份覆盖当前数据库（附件文件保留）。</p>
        <div data-role="backup-list"><p class="muted">读取中…</p></div>
      </div>
      <div class="card">
        <h3>数据备份与恢复</h3>
        <div style="display:flex;gap:12px;margin:16px 0;">
          <button class="btn" data-act="export">📥 导出完整备份（含附件）</button>
          <button class="btn btn-danger" data-act="import">⚠️ 导入恢复</button>
        </div>
        <div style="padding:12px;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;margin-top:12px;">
          <p style="color:#991b1b;font-size:13px;margin:0;"><strong>⚠️ 危险操作：</strong>导入会<strong>覆盖当前全部数据</strong>，包括所有业务数据、用户账号、操作日志。此操作<strong>不可撤销</strong>，请务必先导出备份！</p>
        </div>
      </div>`;

    container.querySelector('[data-form=title]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = new FormData(e.target).get('title').trim();
      if (!title) return toast('标题不能为空', 'error');
      await App.DB.tx(async () => {
        await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)', ['app_title', title]);
        await App.Log.add('setting', { content: `应用标题改为「${title}」` });
      });
      document.title = title;
      const h = document.querySelector('.topbar .app-title');
      if (h) h.textContent = title;
      toast('已保存', 'success');
    });

    container.querySelector('[data-form=company]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const vals = Object.fromEntries(['name', 'address', 'phone'].map((k) => [k, String(fd.get(k) || '').trim()]));
      await App.DB.tx(async () => {
        for (const [k, v] of Object.entries(vals)) {
          await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)', [`company_${k}`, v]);
        }
        await App.Log.add('setting', { content: `单位信息改为「${vals.name}」${vals.address} ${vals.phone}` });
      });
      toast('已保存', 'success');
    });

    drawAttachInfo();

    async function drawBackups() {
      const box = container.querySelector('[data-role=backup-list]');
      if (!box) return;
      try {
        const list = await App.Backups.list();
        box.innerHTML = list.length
          ? `<table class="table"><thead><tr><th>备份文件</th><th>大小</th><th style="width:100px">操作</th></tr></thead><tbody>${list.map((b) => `
              <tr><td><code>${esc(b.name)}</code></td><td>${esc(fmtBytes(b.size))}</td>
              <td><button class="link link-danger" data-act="restore-backup" data-name="${esc(b.name)}">还原</button></td></tr>`).join('')}</tbody></table>`
          : '<p class="muted">暂无迁移前备份</p>';
      } catch (err) {
        box.innerHTML = `<p class="muted">备份列表读取失败：${esc(err.message)}</p>`;
      }
    }
    drawBackups();

    // MCP 配置检测与展示
    async function drawMcpConfig() {
      const box = container.querySelector('#mcp-config-section');
      if (!box) return;

      // 检测运行模式
      const isLan = App.DB.isLan();
      const isElectron = !!window.nativeStore;
      const storeName = App.DB.storeName();

      // 获取应用标题作为 MCP 服务名
      const title = await appTitle();
      const appName = title.toLowerCase().replace(/[^a-z0-9一-龥]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'local-app';

      let dbPath = '';
      let configHtml = '';

      if (isLan) {
        // 局域网模式：直接使用 HTTP MCP 端点
        const mcpUrl = `${location.origin}/mcp`;
        configHtml = `
          <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:12px;margin:12px 0;">
            <p style="margin:0 0 8px;font-weight:500;">✅ 局域网模式已内置 MCP</p>
            <p style="margin:0;font-size:13px;color:#166534;">直接在 Claude Code / Cursor 中添加以下配置：</p>
          </div>
          <p style="margin:12px 0 8px;font-weight:500;">配置示例（点击复制）：</p>
          <div style="position:relative;">
            <pre id="mcp-config-code" style="background:#1e293b;color:#e2e8f0;padding:12px;border-radius:6px;overflow-x:auto;font-size:12px;margin:0;">${esc(JSON.stringify({
              mcpServers: {
                [appName]: {
                  url: mcpUrl
                }
              }
            }, null, 2))}</pre>
            <button class="btn btn-sm" data-act="copy-mcp-config" style="position:absolute;top:8px;right:8px;">复制</button>
          </div>
          <p class="hint" style="margin-top:8px;">在 Claude Code 中执行：<code>/mcp add ${esc(appName)} --transport http ${esc(mcpUrl)}</code></p>
          <p class="hint">💡 MCP 端点已内置在应用中，无需单独启动服务。</p>
        `;
      } else if (isElectron) {
        // Electron 模式：MCP 服务器随应用自动启动
        const mcpUrl = `http://127.0.0.1:7799/mcp`;
        configHtml = `
          <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:12px;margin:12px 0;">
            <p style="margin:0 0 8px;font-weight:500;">✅ Electron 版已内置 MCP</p>
            <p style="margin:0;font-size:13px;color:#166534;">MCP 服务器随应用自动启动，无需额外操作。</p>
          </div>
          <p style="margin:12px 0 8px;font-weight:500;">配置示例（点击复制）：</p>
          <div style="position:relative;">
            <pre id="mcp-config-code" style="background:#1e293b;color:#e2e8f0;padding:12px;border-radius:6px;overflow-x:auto;font-size:12px;margin:0;">${esc(JSON.stringify({
              mcpServers: {
                [appName]: {
                  url: mcpUrl
                }
              }
            }, null, 2))}</pre>
            <button class="btn btn-sm" data-act="copy-mcp-config" style="position:absolute;top:8px;right:8px;">复制</button>
          </div>
          <p class="hint" style="margin-top:8px;">在 Claude Code 中执行：<code>/mcp add ${esc(appName)} --transport http ${esc(mcpUrl)}</code></p>
          <p class="hint">💡 应用运行时，MCP 服务器自动在 <code>127.0.0.1:7799</code> 上监听。</p>
        `;
      } else if (storeName === 'SAHPool' || storeName === 'OPFS' || storeName === 'IndexedDB') {
        // 浏览器单机模式：数据在浏览器内部，无法直接访问
        configHtml = `
          <div style="background:#fefce8;border:1px solid #fde047;border-radius:6px;padding:12px;margin:12px 0;">
            <p style="margin:0 0 8px;font-weight:500;">⚠️ 浏览器单机版不支持直接 MCP 查询</p>
            <p style="margin:0;font-size:13px;color:#854d0e;">数据存储在浏览器内部（${esc(storeName)}），Node.js 无法直接访问。</p>
          </div>
          <p style="margin:12px 0 8px;font-weight:500;">解决方案：</p>
          <ol style="margin:0;padding-left:20px;font-size:13px;">
            <li>在「数据备份与恢复」中导出完整备份（.zip）</li>
            <li>解压备份，取出 <code>local_app.db</code> 文件</li>
            <li>运行 MCP Server 时指定该文件路径：<br>
              <code style="background:#f1f5f9;padding:2px 6px;border-radius:3px;">node mcp-server.js --db /path/to/local_app.db</code>
            </li>
          </ol>
          <p class="hint" style="margin-top:12px;">💡 如需频繁使用 AI 查询，建议切换到局域网模式或 Electron 版。</p>
        `;
      } else {
        configHtml = '<p class="muted">无法检测当前存储模式</p>';
      }

      box.innerHTML = configHtml;
    }
    drawMcpConfig();

    /** 完整备份：manifest.json + local_app.db + attachments/YYYY-MM/<file_id>（zip，STORE 方式） */
    async function exportBackup() {
      const LIMIT = 500 * 1024 * 1024;
      const atts = await App.DB.all('SELECT file_id, name, size, mime, path FROM sys_attachment ORDER BY file_id');
      const total = atts.reduce((n, a) => n + (Number(a.size) || 0), 0);
      if (total > LIMIT) {
        const tip = App.DB.storeName() === 'file'
          ? `直接复制数据目录（${info.location}）作为备份更可靠。`
          : '浏览器一次性生成过大的文件可能失败，建议先清理附件或改用桌面版并备份数据目录。';
        const ok = await confirm(`附件总量约 ${fmtBytes(total)}，超过 500 MB。

${tip}

仍要导出 zip 备份吗？`, '备份文件较大');
        if (!ok) return;
      }
      toast('正在生成备份…', 'info');
      await App.Log.add('export', { content: `导出完整备份（附件 ${atts.length} 个，${fmtBytes(total)}）` });
      const db = await App.DB.exportBytes();
      const entries = [];
      const files = [];
      const missing = [];
      for (const a of atts) {
        const blob = await App.Files.get(a.file_id);
        if (!blob) { missing.push(a.file_id); continue; }
        const path = App.Files.pathOf(a.file_id);
        entries.push({ name: path, data: new Uint8Array(await blob.arrayBuffer()) });
        files.push({ file_id: a.file_id, path, size: blob.size, name: a.name, mime: a.mime });
      }
      const userVersion = Number((await App.DB.get('PRAGMA user_version')).user_version) || 0;
      const manifest = {
        format: 'local-app-backup',
        version: 1,
        created_at: new Date().toISOString(),
        app_title: await appTitle(),
        spec_hash: (window.APP_CONFIG && window.APP_CONFIG.specHash) || '',
        schema_version: userVersion,
        db: 'local_app.db',
        attachments: files,
        missing,
      };
      const zip = App.Zip.write([
        { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
        { name: 'local_app.db', data: db },
        ...entries,
      ]);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
      download(`local_app_backup_${stamp}.zip`, new Blob([zip], { type: 'application/zip' }));
      if (missing.length) toast(`备份已导出，但有 ${missing.length} 个附件文件已不存在，已跳过`, 'error');
      else toast(`备份已导出（附件 ${files.length} 个）`, 'success');
    }

    container.addEventListener('click', async (e) => {
      const act = e.target.dataset.act;
      if (act === 'clean-orphans') {
        if (!(await confirm('确定清理所有未被记录引用的附件文件？此操作不可撤销。', '清理未引用附件'))) return;
        try {
          const r = await App.Files.cleanOrphans();
          await App.Log.add('setting', { content: `清理未引用附件 ${r.count} 个（${fmtBytes(r.size)}）` });
          toast(r.count ? `已清理 ${r.count} 个附件，释放 ${fmtBytes(r.size)}` : '没有需要清理的附件', 'success');
          await drawAttachInfo();
        } catch (err) {
          toast('清理失败：' + err.message, 'error');
        }
        return;
      }
      if (act === 'copy-mcp-config') {
        const code = container.querySelector('#mcp-config-code');
        if (code) {
          try {
            await navigator.clipboard.writeText(code.textContent);
            toast('配置已复制到剪贴板', 'success');
          } catch (err) {
            // 回退方案：选中代码让用户手动复制
            const range = document.createRange();
            range.selectNodeContents(code);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
            toast('请手动复制选中的配置', 'info');
          }
        }
        return;
      }
      if (act === 'restore-backup') {
        const name = e.target.dataset.name;
        if (!(await confirm(`确定用迁移前备份「${name}」覆盖当前数据库？

备份之后新增或修改的数据都会丢失，此操作不可撤销。建议先导出完整备份。`, '⚠️ 还原迁移前备份'))) return;
        try {
          const bytes = await App.Backups.load(name);
          if (!bytes || !bytes.length) throw new Error('备份文件不存在或已损坏');
          await App.DB.importBytes(bytes);
          await App.Schema.migrate();
          await App.Log.add('setting', { content: `还原迁移前备份 ${name}` });
          toast('已还原，页面即将刷新', 'success');
          setTimeout(() => location.reload(), 1200);
        } catch (err) {
          toast('还原失败：' + err.message, 'error');
        }
        return;
      }
      if (act === 'export') {
        try {
          await exportBackup();
        } catch (err) {
          toast('导出失败：' + err.message, 'error');
        }
      }
      if (act === 'import') {
        const file = await pickFile('.zip,.db,.sqlite,.sqlite3');
        if (!file) return;
        const bytes = new Uint8Array(await file.arrayBuffer());
        const SQLITE_HEAD = 'SQLite format 3\0';
        const isSqlite = bytes.length >= 16 && String.fromCharCode(...bytes.subarray(0, 16)) === SQLITE_HEAD;
        const isZip = App.Zip.isZip(bytes);
        if (!isZip && !isSqlite) return toast('无法识别的备份文件：请选择本应用导出的 .zip 备份或 .db 数据库文件', 'error');
        const msg = `⚠️ 危险操作确认

您即将用「${file.name}」${isZip ? '（完整备份，含附件）' : '（旧版数据库文件）'}覆盖当前数据。

此操作将：
• 删除所有现有业务数据和附件
• 删除所有用户账号（需重新登录）
• 删除所有操作日志
• 此操作不可撤销

建议先导出当前备份！

确定要继续吗？`;
        if (!(await confirm(msg, '⚠️ 数据导入警告'))) return;
        try {
          if (isZip) await importZipBackup(bytes);
          else {
            await App.DB.importBytes(bytes);
            await App.Schema.migrate();
            const moved = await App.Files.migrateLegacy(({ done, total }) => toast(`正在迁移旧版附件…（${done} / ${total}）`, 'info'));
            if (moved) toast(`已迁移 ${moved} 个旧版附件`, 'success');
          }
          toast('导入成功，页面即将刷新', 'success');
          setTimeout(() => start(), 1500);
        } catch (err) {
          toast('导入失败：' + err.message, 'error');
        }
      }
    });

    /** 还原 zip 备份：先按原 file_id 写回附件，再替换数据库，最后清掉旧库遗留的未引用附件 */
    async function importZipBackup(bytes) {
      const entries = App.Zip.read(bytes);
      const byName = new Map(entries.map((e) => [e.name, e.data]));
      const mf = byName.get('manifest.json');
      if (!mf) throw new Error('备份中缺少 manifest.json');
      let manifest;
      try { manifest = JSON.parse(new TextDecoder().decode(mf)); } catch (e) { throw new Error('manifest.json 格式错误'); }
      if (manifest.format !== 'local-app-backup') throw new Error('不是本应用导出的备份');
      if (Number(manifest.version) > 1) throw new Error(`备份格式版本 ${manifest.version} 过新，请升级应用后再导入`);
      const db = byName.get(manifest.db || 'local_app.db');
      if (!db) throw new Error('备份中缺少数据库文件');
      const ATT_RE = /^attachments\/\d{4}-\d{2}\/(\d{6}-[0-9a-f]{32})$/;
      const atts = entries.filter((e) => ATT_RE.test(e.name));
      let i = 0;
      for (const e of atts) {
        const id = ATT_RE.exec(e.name)[1];
        if (App.Files.pathOf(id) !== e.name) throw new Error(`附件路径与标识不一致：${e.name}`);
        await App.Files.put(e.data, { name: id }, id);
        if (++i % 20 === 0) toast(`正在还原附件…（${i} / ${atts.length}）`, 'info');
      }
      await App.DB.importBytes(db);
      await App.Schema.migrate();
      await App.Files.migrateLegacy();
      try { await App.Files.cleanOrphans(); } catch (e) { console.warn('清理旧附件失败', e); }
    }
  }

  const BUILTIN = {
    dashboard: (c) => App.Dashboard.renderPage(c),
    object_meta: (c) => App.Meta.renderPage(c),
    menu_setting: (c) => App.Menu.renderPage(c),
    user_setting: (c) => App.Users.renderPage(c),
    system_setting: renderSettingPage,
    operation_log: (c) => App.Log.renderPage(c),
  };

  // 非管理员不能访问的系统管理页面
  const ADMIN_ONLY_PAGES = ['object_meta', 'menu_setting', 'user_setting', 'system_setting'];

  /* ---------- 路由 ---------- */
  async function navigate(key) {
    if (location.hash !== '#' + key) {
      location.hash = key; // 触发 hashchange → render
      return;
    }
    await render(key);
  }

  async function render(key) {
    const content = document.getElementById('content');
    if (!content) return;
    activeKey = key;

    // 换一个新节点，避免上一页绑定的事件监听残留
    const page = document.createElement('div');
    page.className = 'page';

    // 添加面包屑导航
    const breadcrumb = document.createElement('div');
    breadcrumb.className = 'breadcrumb';

    // 获取菜单路径
    const menuPath = await App.Menu.getMenuPath(key);
    if (menuPath.length > 0) {
      const pathHtml = menuPath.map((m, i) => {
        const isLast = i === menuPath.length - 1;
        return isLast
          ? `<span class="breadcrumb-current">${App.UI.esc(m.menu_name)}</span>`
          : `<span class="breadcrumb-item">${App.UI.esc(m.menu_name)}</span>`;
      }).join('<span class="breadcrumb-separator">/</span>');
      breadcrumb.innerHTML = `<span class="breadcrumb-label">当前位置：</span>${pathHtml}`;
    }

    content.replaceChildren(breadcrumb, page);
    await refreshSidebar();
    try {
      // 非管理员访问系统管理页面时显示无权限提示
      if (!App.Auth.isAdmin() && ADMIN_ONLY_PAGES.includes(key)) {
        page.innerHTML = '<div class="empty">⚠️ 您没有权限访问此页面</div>';
        return;
      }
      if (BUILTIN[key]) return await BUILTIN[key](page);
      const menu = await App.DB.get('SELECT * FROM sys_menu WHERE menu_key=?', [key]);
      if (menu && Number(menu.enable) === 1 && Number(menu.is_custom_object) === 1) return await App.Crud.renderPage(page, key);
      // 没挂菜单的对象（从“对象模型管理”点“数据”进来、明细对象）也交给 CRUD 引擎；
      // 菜单被停用的仍按停用处理。对象停用和明细对象的提示由 Crud.renderPage 负责
      const meta = !menu && (await App.DB.get('SELECT id FROM sys_object_meta WHERE object_key=?', [key]));
      if (meta) return await App.Crud.renderPage(page, key);
      page.innerHTML = '<div class="empty">页面不存在或已被禁用</div>';
    } catch (err) {
      console.error(err);
      page.innerHTML = `<div class="empty">页面加载失败：${App.UI.esc(err.message)}</div>`;
    }
  }

  async function refreshSidebar() {
    const side = document.getElementById('sidebar');
    if (side) await App.Menu.renderSidebar(side, activeKey, navigate);
  }

  async function firstPage() {
    // 如果配置了看板，看板作为首页
    const cfg = window.APP_CONFIG || {};
    if (cfg.dashboard && (cfg.dashboard.cards || cfg.dashboard.charts)) return 'dashboard';
    const rows = (await App.Menu.all()).filter((r) => Number(r.enable) === 1);
    const custom = rows.find((r) => Number(r.is_custom_object) === 1);
    return (custom || rows[0] || { menu_key: 'object_meta' }).menu_key;
  }

  /* ---------- 布局 ---------- */
  async function renderLayout() {
    const { esc } = App.UI;
    const u = App.Auth.current();
    const title = await appTitle();
    document.title = title;

    // 恢复保存的主题
    const savedTheme = localStorage.getItem('app_theme') || 'blue';
    const isGreen = savedTheme === 'green';
    if (isGreen) {
      document.body.classList.add('theme-green');
    }

    // 初始化水印
    await App.Watermark.init();

    // 有待迁移的配置变更时，布局渲染完成后弹出预览（每次启动只弹一次）
    setTimeout(() => App.Migrate.prompt().catch((err) => console.error(err)), 0);

    root().innerHTML = `
      <header class="topbar">
        <div style="display:flex;align-items:center;gap:12px;">
          <button class="icon-btn" data-act="toggle-sidebar" title="收缩侧边栏" style="color:#fff;background:rgba(255,255,255,0.15);border:none;">☰</button>
          <span class="app-title">${esc(title)}</span>
        </div>
        <span class="topbar-right">
          <button class="icon-btn" data-act="fullscreen" title="全屏" style="color:#fff;background:rgba(255,255,255,0.15);border:none;">⛶</button>

          <div class="theme-menu">
            <button class="theme-menu-trigger" data-act="toggle-theme-menu">
              <span class="theme-icon">🎨</span>
              <span class="theme-text">${isGreen ? '绿色主题' : '蓝色主题'}</span>
              <span class="dropdown-arrow">▼</span>
            </button>
            <div class="theme-menu-dropdown" style="display:none;">
              <button class="theme-menu-item ${isGreen ? '' : 'active'}" data-theme="blue">
                蓝色主题
              </button>
              <button class="theme-menu-item ${isGreen ? 'active' : ''}" data-theme="green">
                绿色主题
              </button>
            </div>
          </div>

          <div class="user-menu">
            <button class="user-menu-trigger" data-act="toggle-user-menu">
              <span class="user-icon">👤</span>
              <span class="user-name">${esc(u.nickname || u.username)}</span>
              <span class="dropdown-arrow">▼</span>
            </button>
            <div class="user-menu-dropdown" style="display:none;">
              <div class="user-menu-header">
                <div class="user-menu-name">${esc(u.nickname || u.username)}</div>
                <div class="user-menu-username">系统账号：${esc(u.username)}</div>
              </div>
              <div class="user-menu-divider"></div>
              <button class="user-menu-item" data-act="toggle-watermark">
                <span>💧</span> <span class="watermark-status">水印：开启</span>
              </button>
              <button class="user-menu-item" data-act="pwd">
                <span>🔒</span> 修改密码
              </button>
              <div class="user-menu-divider"></div>
              <button class="user-menu-item" data-act="logout">
                <span>←</span> 退出
              </button>
            </div>
          </div>
        </span>
      </header>
      <div class="layout"><nav id="sidebar"></nav><main id="content"></main></div>`;

    // 点击外部关闭所有下拉菜单
    document.addEventListener('click', (e) => {
      const userMenu = root().querySelector('.user-menu');
      const userDropdown = root().querySelector('.user-menu-dropdown');
      const themeMenu = root().querySelector('.theme-menu');
      const themeDropdown = root().querySelector('.theme-menu-dropdown');

      if (userMenu && userDropdown && !userMenu.contains(e.target)) {
        userDropdown.style.display = 'none';
      }
      if (themeMenu && themeDropdown && !themeMenu.contains(e.target)) {
        themeDropdown.style.display = 'none';
      }
    });

    root().querySelector('.topbar').addEventListener('click', async (e) => {
      // 主题菜单切换
      if (e.target.dataset.act === 'toggle-theme-menu' || e.target.closest('[data-act="toggle-theme-menu"]')) {
        e.stopPropagation();
        const dropdown = root().querySelector('.theme-menu-dropdown');
        const userDropdown = root().querySelector('.user-menu-dropdown');
        userDropdown.style.display = 'none'; // 关闭用户菜单
        dropdown.style.display = dropdown.style.display === 'none' ? 'block' : 'none';
        return;
      }

      // 主题选择
      if (e.target.dataset.theme) {
        const theme = e.target.dataset.theme;
        const isGreen = theme === 'green';
        document.body.classList.toggle('theme-green', isGreen);
        localStorage.setItem('app_theme', theme);

        // 更新按钮文字和激活状态
        const themeText = root().querySelector('.theme-text');
        if (themeText) themeText.textContent = isGreen ? '绿色主题' : '蓝色主题';

        root().querySelectorAll('.theme-menu-item').forEach(item => {
          item.classList.toggle('active', item.dataset.theme === theme);
        });

        root().querySelector('.theme-menu-dropdown').style.display = 'none';
        App.UI.toast(isGreen ? '已切换到绿色主题' : '已切换到蓝色主题', 'success');
        return;
      }

      // 用户菜单切换
      if (e.target.dataset.act === 'toggle-user-menu' || e.target.closest('[data-act="toggle-user-menu"]')) {
        e.stopPropagation();
        const dropdown = root().querySelector('.user-menu-dropdown');
        const themeDropdown = root().querySelector('.theme-menu-dropdown');
        themeDropdown.style.display = 'none'; // 关闭主题菜单

        // 更新水印状态显示
        const watermarkEnabled = await App.Watermark.isEnabled();
        const watermarkStatus = root().querySelector('.watermark-status');
        if (watermarkStatus) {
          watermarkStatus.textContent = watermarkEnabled ? '水印：开启' : '水印：关闭';
        }

        dropdown.style.display = dropdown.style.display === 'none' ? 'block' : 'none';
        return;
      }

      if (e.target.dataset.act === 'toggle-watermark' || e.target.closest('[data-act="toggle-watermark"]')) {
        const enabled = await App.Watermark.isEnabled();
        await App.Watermark.setEnabled(!enabled);
        const watermarkStatus = root().querySelector('.watermark-status');
        if (watermarkStatus) {
          watermarkStatus.textContent = !enabled ? '水印：开启' : '水印：关闭';
        }
        App.UI.toast(!enabled ? '水印已开启' : '水印已关闭', 'success');
        return;
      }

      if (e.target.dataset.act === 'pwd') {
        root().querySelector('.user-menu-dropdown').style.display = 'none';
        App.Auth.openChangePassword();
      }
      if (e.target.dataset.act === 'logout') {
        root().querySelector('.user-menu-dropdown').style.display = 'none';
        await App.Auth.logout();
        await start();
      }
      if (e.target.dataset.act === 'toggle-sidebar') {
        const sidebar = document.getElementById('sidebar');
        const layout = document.querySelector('.layout');
        sidebar.classList.toggle('collapsed');
        layout.classList.toggle('sidebar-collapsed');
      }
      if (e.target.dataset.act === 'fullscreen') {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(err => {
            App.UI.toast('全屏失败：' + err.message, 'error');
          });
        } else {
          document.exitFullscreen();
        }
      }
    });
    const key = location.hash.slice(1) || (await firstPage());
    await navigate(key);
  }

  /* ---------- 启动 ---------- */
  async function start() {
    if (!(await App.Auth.restore())) {
      document.title = await appTitle();
      return App.Auth.renderLogin(root(), await appTitle(), async () => {
        // 登录后，局域网模式需要种子数据
        if (App.DB.isLan()) {
          try {
            const objCount = await App.DB.get('SELECT COUNT(*) AS c FROM sys_object_meta');
            if (!objCount || objCount.c === 0) {
              await App.Schema.seed();
            }
          } catch (e) { console.warn('种子数据写入失败', e); }
        }
        await renderLayout();
      });
    }
    await renderLayout();
  }

  async function boot() {
    try {
      const { isNew } = await App.DB.init();
      // 局域网模式：表结构由服务端初始化，前端跳过 migrate/seed
      if (!App.DB.isLan()) {
        await App.Schema.migrate();
        if (isNew) await App.Schema.seed();
        // 旧版 Base64 附件迁到附件存储；中断后下次启动会从剩余记录继续
        const moved = await App.Files.migrateLegacy(({ done, total }) => {
          root().innerHTML = `<div class="boot-progress">正在迁移旧版附件…（${done} / ${total} 条记录）</div>`;
        });
        if (moved) console.info(`已迁移 ${moved} 个旧版附件`);
        // 重新生成后的 spec 增量迁移：这里只计算变更，登录后再弹出预览由用户确认
        try {
          await App.Migrate.check();
        } catch (err) {
          console.error('迁移检查失败', err);
        }
      }
      window.addEventListener('hashchange', () => {
        if (App.Auth.current()) render(location.hash.slice(1));
      });
      await start();
    } catch (err) {
      console.error(err);
      root().innerHTML = `<div class="boot-error"><h2>启动失败</h2><pre>${App.UI.esc(err.stack || err.message)}</pre></div>`;
    }
  }

  App.Main = { navigate, refreshSidebar, boot };
  document.addEventListener('DOMContentLoaded', boot);
})();
