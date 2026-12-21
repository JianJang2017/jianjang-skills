/*
 * 操作日志：所有写入动作统一走 App.Log.add()，日志页按条件查询。
 */
(function () {
  const App = (window.App = window.App || {});

  const TYPES = {
    login: '登录', logout: '退出', create: '新增', update: '修改', delete: '删除',
    import: '导入', export: '导出', meta: '对象模型', menu: '菜单', user: '用户', setting: '设置',
  };

  /** 计算新旧对象差异：{字段: {old, new}} */
  function diff(oldObj, newObj) {
    const out = {};
    const keys = new Set([...Object.keys(oldObj || {}), ...Object.keys(newObj || {})]);
    for (const k of keys) {
      const a = oldObj ? oldObj[k] : undefined;
      const b = newObj ? newObj[k] : undefined;
      if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = { old: a === undefined ? null : a, new: b === undefined ? null : b };
    }
    return out;
  }

  async function add(type, { objectKey = null, recordId = null, content = '', diff: d = null } = {}) {
    const u = App.Auth && App.Auth.current();
    await App.DB.run(
      'INSERT INTO sys_operation_log(user_id,username,operate_type,object_key,record_id,content,diff_json,ip_info) VALUES(?,?,?,?,?,?,?,?)',
      [u ? u.id : null, u ? u.username : null, type, objectKey, recordId, content, d ? JSON.stringify(d) : null, 'local']
    );
  }

  async function query({ username, type, objectKey, from, to, page = 1, size = 20 } = {}) {
    const where = [];
    const params = [];
    if (username) { where.push('username LIKE ?'); params.push(`%${username}%`); }
    if (type) { where.push('operate_type = ?'); params.push(type); }
    if (objectKey) { where.push('object_key = ?'); params.push(objectKey); }
    // 页面传入本地日期，库里存 UTC，转换后比较
    if (from) { where.push('operate_time >= ?'); params.push(toUtc(from + 'T00:00:00')); }
    if (to) { where.push('operate_time <= ?'); params.push(toUtc(to + 'T23:59:59')); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = (await App.DB.get(`SELECT COUNT(*) AS c FROM sys_operation_log ${w}`, params)).c;
    const rows = await App.DB.all(
      `SELECT * FROM sys_operation_log ${w} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, size, (page - 1) * size]
    );
    return { total, rows };
  }

  function toUtc(local) {
    const d = new Date(local);
    return d.toISOString().slice(0, 19).replace('T', ' ');
  }

  async function renderPage(container) {
    const { esc, fmtTime } = App.UI;
    const objects = await App.DB.all('SELECT object_key, object_name FROM sys_object_meta ORDER BY id');
    const state = { page: 1, size: 20 };

    container.innerHTML = `
      <div class="page-header"><h2>操作日志</h2></div>
      <div class="toolbar">
        <input class="input" name="username" placeholder="用户名">
        <select class="input" name="type"><option value="">全部类型</option>
          ${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
        <select class="input" name="objectKey"><option value="">全部对象</option>
          ${objects.map((o) => `<option value="${esc(o.object_key)}">${esc(o.object_name)}</option>`).join('')}</select>
        <input class="input" type="date" name="from" title="开始日期">
        <input class="input" type="date" name="to" title="结束日期">
        <button class="btn btn-primary" data-act="search">查询</button>
        <button class="btn" data-act="reset">重置</button>
      </div>
      <div class="table-wrap"><table class="table"><thead><tr>
        <th>时间</th><th>用户</th><th>类型</th><th>对象</th><th>记录ID</th><th>内容</th><th>操作</th>
      </tr></thead><tbody></tbody></table></div>
      <div class="pager"></div>`;

    const objName = Object.fromEntries(objects.map((o) => [o.object_key, o.object_name]));
    const tbody = container.querySelector('tbody');
    const pager = container.querySelector('.pager');
    let rowsCache = [];

    async function load() {
      const f = {};
      container.querySelectorAll('.toolbar [name]').forEach((el) => (f[el.name] = el.value.trim()));
      const { total, rows } = await query({ ...f, page: state.page, size: state.size });
      rowsCache = rows;
      tbody.innerHTML = rows.length
        ? rows.map((r, i) => `<tr>
            <td>${esc(fmtTime(r.operate_time))}</td><td>${esc(r.username || '-')}</td>
            <td><span class="tag">${esc(TYPES[r.operate_type] || r.operate_type)}</span></td>
            <td>${esc(objName[r.object_key] || r.object_key || '')}</td><td>${esc(r.record_id ?? '')}</td>
            <td class="cell-ellipsis" title="${esc(r.content)}">${esc(r.content)}</td>
            <td>${r.diff_json ? `<button class="link" data-detail="${i}">详情</button>` : ''}</td></tr>`).join('')
        : '<tr><td colspan="7" class="empty">暂无日志</td></tr>';
      const pages = Math.max(1, Math.ceil(total / state.size));
      pager.innerHTML = `共 ${total} 条
        <button class="btn btn-sm" data-page="${state.page - 1}" ${state.page <= 1 ? 'disabled' : ''}>上一页</button>
        ${state.page} / ${pages}
        <button class="btn btn-sm" data-page="${state.page + 1}" ${state.page >= pages ? 'disabled' : ''}>下一页</button>`;
    }

    container.addEventListener('click', (e) => {
      const t = e.target;
      if (t.dataset.act === 'search') { state.page = 1; load(); }
      if (t.dataset.act === 'reset') {
        container.querySelectorAll('.toolbar [name]').forEach((el) => (el.value = ''));
        state.page = 1; load();
      }
      if (t.dataset.page) { state.page = Number(t.dataset.page); load(); }
      if (t.dataset.detail !== undefined) {
        const r = rowsCache[Number(t.dataset.detail)];
        const d = JSON.parse(r.diff_json || '{}');
        const rowsHtml = Object.entries(d).map(([k, v]) =>
          `<tr><td>${esc(k)}</td><td>${esc(JSON.stringify(v.old))}</td><td>${esc(JSON.stringify(v.new))}</td></tr>`).join('');
        App.UI.modal({
          title: '变更详情', okText: false, cancelText: '关闭', wide: true,
          body: `<p>${esc(r.content)}</p><table class="table"><thead><tr><th>字段</th><th>旧值</th><th>新值</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="3" class="empty">无字段变化</td></tr>'}</tbody></table>`,
        });
      }
    });
    await load();
  }

  App.Log = { add, diff, query, renderPage, TYPES };
})();
