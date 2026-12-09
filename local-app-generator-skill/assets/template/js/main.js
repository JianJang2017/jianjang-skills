/*
 * 总调度：启动建库 → 登录 → 布局（顶栏 + 侧边菜单 + 内容区）→ 按 hash 路由切换页面。
 * 内置页面用 menu_key 路由；绑定自定义对象的菜单交给 App.Crud.renderPage。
 */
(function () {
  const App = (window.App = window.App || {});
  const root = () => document.getElementById('app');
  let activeKey = null;

  async function appTitle() {
    const r = await App.DB.get("SELECT setting_value FROM sys_setting WHERE setting_key='app_title'");
    return (r && r.setting_value) || (window.APP_CONFIG && window.APP_CONFIG.title) || '本地应用';
  }

  /* ---------- 系统设置页：应用标题、数据库备份/恢复 ---------- */
  async function renderSettingPage(container) {
    const { esc, toast, download, pickFile, confirm } = App.UI;
    const info = await App.DB.storageInfo();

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
        <h3>数据备份与恢复</h3>
        <div style="display:flex;gap:12px;margin:16px 0;">
          <button class="btn" data-act="export">📥 导出数据库备份</button>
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

    container.addEventListener('click', async (e) => {
      const act = e.target.dataset.act;
      if (act === 'export') {
        await App.Log.add('export', { content: '导出数据库备份' });
        const bytes = await App.DB.exportBytes();
        const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
        download(`local_app_${stamp}.db`, bytes);
      }
      if (act === 'import') {
        const file = await pickFile('.db,.sqlite,.sqlite3');
        if (!file) return;
        const msg = `⚠️ 危险操作确认

您即将用「${file.name}」覆盖当前数据库。

此操作将：
• 删除所有现有业务数据
• 删除所有用户账号（需重新登录）
• 删除所有操作日志
• 此操作不可撤销

建议先导出当前数据库备份！

确定要继续吗？`;
        if (!(await confirm(msg, '⚠️ 数据导入警告'))) return;
        try {
          await App.DB.importBytes(new Uint8Array(await file.arrayBuffer()));
          await App.Schema.migrate();
          toast('导入成功，页面即将刷新', 'success');
          setTimeout(() => start(), 1500);
        } catch (err) {
          toast('导入失败：' + err.message, 'error');
        }
      }
    });
  }

  const BUILTIN = {
    object_meta: (c) => App.Meta.renderPage(c),
    menu_setting: (c) => App.Menu.renderPage(c),
    user_setting: (c) => App.Users.renderPage(c),
    system_setting: renderSettingPage,
    operation_log: (c) => App.Log.renderPage(c),
  };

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
      return App.Auth.renderLogin(root(), await appTitle(), renderLayout);
    }
    await renderLayout();
  }

  async function boot() {
    try {
      const { isNew } = await App.DB.init();
      await App.Schema.migrate();
      if (isNew) await App.Schema.seed();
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
