/*
 * 菜单：侧边栏动态渲染 + 菜单配置页（多级、绑定自定义对象、拖拽排序、启用/禁用）。
 */
(function () {
  const App = (window.App = window.App || {});

  async function all() {
    return App.DB.all('SELECT * FROM sys_menu ORDER BY parent_id, sort, id');
  }

  /** 获取菜单路径（面包屑） */
  async function getMenuPath(menuKey) {
    const rows = await all();
    const byKey = new Map(rows.map((r) => [r.menu_key, r]));
    const menu = byKey.get(menuKey);
    if (!menu) return [];

    const path = [menu];
    let current = menu;
    while (current.parent_id) {
      const parent = rows.find(r => r.id === current.parent_id);
      if (!parent) break;
      path.unshift(parent);
      current = parent;
    }
    return path;
  }

  /** 把扁平列表组装成树，children 按 sort 排序 */
  function toTree(rows) {
    const byId = new Map(rows.map((r) => [r.id, { ...r, children: [] }]));
    const roots = [];
    for (const n of byId.values()) {
      const p = byId.get(n.parent_id);
      (p ? p.children : roots).push(n);
    }
    const sortFn = (a, b) => a.sort - b.sort || a.id - b.id;
    const walk = (list) => { list.sort(sortFn); list.forEach((n) => walk(n.children)); return list; };
    return walk(roots);
  }

  /** 渲染侧边栏；点击叶子菜单回调 onNavigate(menuKey) */
  async function renderSidebar(container, activeKey, onNavigate) {
    const { esc, icon } = App.UI;
    const isAdmin = App.Auth.isAdmin();
    // 非管理员隐藏系统管理类页面
    const ADMIN_ONLY_PAGES = ['object_meta', 'menu_setting', 'user_setting', 'system_setting'];
    const rows = (await all()).filter((r) => {
      if (Number(r.enable) !== 1) return false;
      if (!isAdmin && ADMIN_ONLY_PAGES.includes(r.menu_key)) return false;
      return true;
    });
    const tree = toTree(rows);

    // 找出当前活动菜单的所有父级ID
    const activeParents = new Set();
    const findParents = (nodes, targetKey, parents = []) => {
      for (const n of nodes) {
        if (n.menu_key === targetKey) {
          parents.forEach(p => activeParents.add(p.id));
          return true;
        }
        if (n.children.length > 0 && findParents(n.children, targetKey, [...parents, n])) {
          return true;
        }
      }
      return false;
    };
    findParents(tree, activeKey);

    const html = (nodes, depth) => nodes.map((n) => {
      const hasChildren = n.children.length > 0;
      const shouldExpand = activeParents.has(n.id);
      return `<li ${shouldExpand ? '' : 'class="collapsed"'}>
        <a class="nav-item ${n.menu_key === activeKey ? 'active' : ''} ${hasChildren ? 'nav-group' : ''}"
           style="padding-left:${12 + depth * 16}px" data-key="${esc(n.menu_key)}" data-group="${hasChildren ? 1 : 0}">
          <span class="nav-icon">${icon(n.icon)}</span><span>${esc(n.menu_name)}</span>
        </a>
        ${hasChildren ? `<ul class="nav-sub">${html(n.children, depth + 1)}</ul>` : ''}
      </li>`;
    }).join('');
    container.innerHTML = `<ul class="nav">${html(tree, 0)}</ul>`;
    container.onclick = (e) => {
      const a = e.target.closest('.nav-item');
      if (!a) return;

      // 如果是菜单组，切换展开/收缩
      if (a.dataset.group === '1') {
        const parentLi = a.parentElement;
        const wasCollapsed = parentLi.classList.contains('collapsed');

        // 收缩同级的其他菜单组
        const parentUl = parentLi.parentElement;
        const siblings = Array.from(parentUl.children);
        siblings.forEach(sibling => {
          if (sibling !== parentLi && sibling.querySelector('.nav-group')) {
            sibling.classList.add('collapsed');
          }
        });

        // 切换当前菜单组
        parentLi.classList.toggle('collapsed', !wasCollapsed);
        return;
      }

      // 如果是叶子菜单，导航到该页面
      onNavigate(a.dataset.key);
    };
    return rows;
  }

  async function save(data, id) {
    const name = String(data.menu_name || '').trim();
    const key = String(data.menu_key || '').trim();
    if (!name) throw new Error('请填写菜单名称');
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) throw new Error('菜单标识只能用小写字母开头，包含小写字母、数字、下划线');
    const parentId = Number(data.parent_id) || 0;
    const isObj = data.is_custom_object ? 1 : 0;
    if (isObj && !(await App.Meta.get(key))) throw new Error(`绑定对象时，菜单标识必须是已存在的对象标识：${key}`);
    const fields = [parentId, name, key, data.icon || '', Number(data.sort) || 0, isObj, data.enable ? 1 : 0];

    if (id) {
      const old = await App.DB.get('SELECT * FROM sys_menu WHERE id=?', [id]);
      if (!old) throw new Error('菜单不存在');
      if (App.Schema.BUILTIN_PAGES.includes(old.menu_key) && old.menu_key !== key) throw new Error('内置菜单的标识不能修改');
      if (parentId === Number(id) || (await descendantIds(id)).includes(parentId)) throw new Error('上级菜单不能是自己或自己的子菜单');
      await App.DB.tx(async () => {
        await App.DB.run('UPDATE sys_menu SET parent_id=?,menu_name=?,menu_key=?,icon=?,sort=?,is_custom_object=?,enable=? WHERE id=?', [...fields, id]);
        await App.Log.add('menu', { recordId: Number(id), content: `修改菜单「${name}」`, diff: App.Log.diff(pick(old), pick(rowOf(fields))) });
      });
    } else {
      if (await App.DB.get('SELECT id FROM sys_menu WHERE menu_key=?', [key])) throw new Error(`菜单标识已存在：${key}`);
      await App.DB.tx(async () => {
        const r = await App.DB.run('INSERT INTO sys_menu(parent_id,menu_name,menu_key,icon,sort,is_custom_object,enable) VALUES(?,?,?,?,?,?,?)', fields);
        await App.Log.add('menu', { recordId: r.lastId, content: `新增菜单「${name}」` });
      });
    }
  }

  function rowOf(f) {
    return { parent_id: f[0], menu_name: f[1], menu_key: f[2], icon: f[3], sort: f[4], is_custom_object: f[5], enable: f[6] };
  }
  function pick(r) {
    const o = {};
    ['parent_id', 'menu_name', 'menu_key', 'icon', 'sort', 'is_custom_object', 'enable'].forEach((k) => (o[k] = r[k] === null ? '' : r[k]));
    o.parent_id = Number(o.parent_id) || 0; o.sort = Number(o.sort) || 0;
    o.is_custom_object = Number(o.is_custom_object) || 0; o.enable = Number(o.enable) || 0;
    return o;
  }

  async function descendantIds(id) {
    const rows = await all();
    const out = [];
    const walk = (pid) => rows.filter((r) => r.parent_id === Number(pid)).forEach((r) => { out.push(r.id); walk(r.id); });
    walk(id);
    return out;
  }

  async function remove(id) {
    const m = await App.DB.get('SELECT * FROM sys_menu WHERE id=?', [id]);
    if (!m) return;
    if (App.Schema.BUILTIN_PAGES.includes(m.menu_key)) throw new Error('内置菜单不能删除，可以禁用');
    const child = await App.DB.get('SELECT COUNT(*) AS c FROM sys_menu WHERE parent_id=?', [id]);
    if (Number(child.c) > 0) throw new Error('请先删除或移走子菜单');
    await App.DB.tx(async () => {
      await App.DB.run('DELETE FROM sys_menu WHERE id=?', [id]);
      await App.Log.add('menu', { recordId: Number(id), content: `删除菜单「${m.menu_name}」` });
    });
  }

  /** 同级拖拽后，按新顺序重写 sort */
  async function reorder(ids) {
    await App.DB.tx(async () => {
      for (let i = 0; i < ids.length; i++) await App.DB.run('UPDATE sys_menu SET sort=? WHERE id=?', [(i + 1) * 10, ids[i]]);
      await App.Log.add('menu', { content: `调整菜单排序（${ids.length} 项）` });
    });
  }

  function openForm(menu, rows, objects, onSaved) {
    const { esc, ICONS } = App.UI;
    const m = menu || { parent_id: 0, enable: 1, sort: 10, icon: 'table', is_custom_object: 0 };
    const parents = rows.filter((r) => !menu || r.id !== menu.id);
    const body = `
      <div class="form">
        <label>菜单名称 *<input class="input" name="menu_name" value="${esc(m.menu_name)}"></label>
        <label>菜单标识 *<input class="input" name="menu_key" value="${esc(m.menu_key)}" placeholder="小写字母/数字/下划线" list="obj-keys"></label>
        <datalist id="obj-keys">${objects.map((o) => `<option value="${esc(o.object_key)}">${esc(o.object_name)}</option>`).join('')}</datalist>
        <label>上级菜单<select class="input" name="parent_id"><option value="0">（顶级）</option>
          ${parents.map((r) => `<option value="${r.id}" ${r.id === Number(m.parent_id) ? 'selected' : ''}>${esc(r.menu_name)}</option>`).join('')}</select></label>
        <label>图标<select class="input" name="icon">${Object.keys(ICONS).map((k) =>
          `<option value="${k}" ${k === m.icon ? 'selected' : ''}>${ICONS[k]} ${k}</option>`).join('')}</select></label>
        <label>排序<input class="input" type="number" name="sort" value="${esc(m.sort)}"></label>
        <label class="check"><input type="checkbox" name="is_custom_object" ${Number(m.is_custom_object) ? 'checked' : ''}> 绑定自定义对象（标识需等于对象标识）</label>
        <label class="check"><input type="checkbox" name="enable" ${Number(m.enable) ? 'checked' : ''}> 启用</label>
      </div>`;
    App.UI.modal({
      title: menu ? '编辑菜单' : '新增菜单',
      body,
      onOk: async (el) => {
        const v = {};
        el.querySelectorAll('[name]').forEach((i) => (v[i.name] = i.type === 'checkbox' ? i.checked : i.value));
        await save(v, menu && menu.id);
        App.UI.toast('已保存', 'success');
        onSaved();
      },
    });
  }

  async function renderPage(container) {
    const { esc, icon } = App.UI;
    container.innerHTML = `
      <div class="page-header"><h2>菜单配置</h2>
        <div><button class="btn btn-primary" data-act="add">新增菜单</button></div></div>
      <p class="hint">拖动行可在同级之间调整顺序。内置菜单不能删除，可以禁用。</p>
      <div class="table-wrap"><table class="table"><thead><tr>
        <th></th><th>菜单名称</th><th>标识</th><th>类型</th><th>排序</th><th>状态</th><th>操作</th>
      </tr></thead><tbody></tbody></table></div>`;
    const tbody = container.querySelector('tbody');
    let rows = [];
    let objects = [];

    async function load() {
      rows = await all();
      objects = await App.Meta.list();
      const flat = [];
      const walk = (nodes, depth) => nodes.forEach((n) => { flat.push({ ...n, depth }); walk(n.children, depth + 1); });
      walk(toTree(rows), 0);
      tbody.innerHTML = flat.map((n) => `
        <tr draggable="true" data-id="${n.id}" data-parent="${n.parent_id}">
          <td class="drag-handle" title="拖动排序">⋮⋮</td>
          <td style="padding-left:${8 + n.depth * 20}px">${icon(n.icon)} ${esc(n.menu_name)}</td>
          <td><code>${esc(n.menu_key)}</code></td>
          <td>${App.Schema.BUILTIN_PAGES.includes(n.menu_key) ? '内置页面' : Number(n.is_custom_object) ? '自定义对象' : '分组'}</td>
          <td>${esc(n.sort)}</td>
          <td>${Number(n.enable) ? '<span class="tag tag-success">启用</span>' : '<span class="tag">禁用</span>'}</td>
          <td><button class="link" data-edit="${n.id}">编辑</button>
            ${App.Schema.BUILTIN_PAGES.includes(n.menu_key) ? '' : `<button class="link link-danger" data-del="${n.id}">删除</button>`}</td>
        </tr>`).join('');
    }

    async function refresh() {
      await load();
      if (App.Main) await App.Main.refreshSidebar();
    }

    container.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (t.dataset.act === 'add') openForm(null, rows, objects, refresh);
        if (t.dataset.edit) openForm(rows.find((r) => r.id === Number(t.dataset.edit)), rows, objects, refresh);
        if (t.dataset.del) {
          const m = rows.find((r) => r.id === Number(t.dataset.del));
          if (await App.UI.confirm(`确定删除菜单「${m.menu_name}」？`)) {
            await remove(m.id);
            App.UI.toast('已删除', 'success');
            await refresh();
          }
        }
      } catch (err) {
        App.UI.toast(err.message, 'error');
      }
    });

    // 同级拖拽排序
    let dragId = null;
    tbody.addEventListener('dragstart', (e) => {
      const tr = e.target.closest('tr');
      dragId = tr && tr.dataset.id;
      if (tr) tr.classList.add('dragging');
    });
    tbody.addEventListener('dragend', (e) => {
      const tr = e.target.closest('tr');
      if (tr) tr.classList.remove('dragging');
    });
    tbody.addEventListener('dragover', (e) => e.preventDefault());
    tbody.addEventListener('drop', async (e) => {
      e.preventDefault();
      const target = e.target.closest('tr');
      if (!target || !dragId || target.dataset.id === dragId) return;
      const src = rows.find((r) => r.id === Number(dragId));
      const dst = rows.find((r) => r.id === Number(target.dataset.id));
      if (src.parent_id !== dst.parent_id) { App.UI.toast('只能在同级菜单之间拖动，跨级请用“编辑”修改上级', 'error'); return; }
      const siblings = rows.filter((r) => r.parent_id === src.parent_id).sort((a, b) => a.sort - b.sort || a.id - b.id).map((r) => r.id);
      siblings.splice(siblings.indexOf(src.id), 1);
      siblings.splice(siblings.indexOf(dst.id), 0, src.id);
      try {
        await reorder(siblings);
        await refresh();
      } catch (err) {
        App.UI.toast(err.message, 'error');
      }
    });

    await load();
  }

  App.Menu = { all, toTree, renderSidebar, getMenuPath, save, remove, reorder, renderPage };
})();
