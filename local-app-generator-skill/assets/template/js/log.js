/*
 * 操作日志：所有写入动作统一走 App.Log.add()，日志页按条件查询。
 */
(function () {
  const App = (window.App = window.App || {});

  const TYPES = {
    login: '登录', logout: '退出', create: '新增', update: '修改', delete: '删除',
    import: '导入', migrate: '迁移', export: '导出', meta: '对象模型', menu: '菜单', user: '用户', setting: '设置',
    trigger: '触发器', unlock: '反审核',
  };

  /** 计算新旧对象差异：{字段: {old, new}} */
  function diff(oldObj, newObj) {
    const out = {};
    const keys = new Set([...Object.keys(oldObj || {}), ...Object.keys(newObj || {})]);
    for (const k of keys) {
      // 没有这个字段和值为 null 视为相同，避免未上传附件这类空值被记成“变化”
      const a = oldObj && oldObj[k] !== undefined ? oldObj[k] : null;
      const b = newObj && newObj[k] !== undefined ? newObj[k] : null;
      if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = { old: a, new: b };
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
    // 非管理员只能看自己的日志
    const me = App.Auth.current();
    if (!App.Auth.isAdmin()) {
      where.push('user_id = ?');
      params.push(me ? me.id : -1);
    } else if (username) {
      where.push('username LIKE ?');
      params.push(`%${username}%`);
    }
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
    const isAdmin = App.Auth.isAdmin();
    const state = { page: 1, size: 20 };

    container.innerHTML = `
      <div class="page-header"><h2>操作日志</h2>${!isAdmin ? '<span class="tag tag-muted" style="margin-left:8px;">仅显示我的记录</span>' : ''}</div>
      <div class="toolbar">
        ${isAdmin ? '<input class="input" name="username" placeholder="用户名">' : ''}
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

    container.addEventListener('click', async (e) => {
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
        // 只有数据的增删改才按业务字段翻译；对象模型、菜单等日志的差异是配置属性，原样显示
        const fmt = await diffFormatter(['create', 'update', 'delete'].includes(r.operate_type) ? r.object_key : null);
        let rowsHtml = Object.entries(d).map(async ([k, v]) =>
          `<tr><td>${esc(fmt.label(k))}</td><td>${esc(await fmt.value(k, v.old))}</td><td>${esc(await fmt.value(k, v.new))}</td></tr>`);
        rowsHtml = (await Promise.all(rowsHtml)).join('');
        App.UI.modal({
          title: '变更详情', okText: false, cancelText: '关闭', wide: true,
          body: `<p>${esc(r.content)}</p><table class="table"><thead><tr><th>字段</th><th>旧值</th><th>新值</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="3" class="empty">无字段变化</td></tr>'}</tbody></table>`,
        });
      }
    });
    await load();
  }

  /**
   * 变更详情的展示：字段标识换成字段名称，关联字段的 id 换成被关联记录的显示值，空值显示为“（空）”。
   * 对象或字段已被删除时退回显示原始标识和值。
   */
  async function diffFormatter(objectKey) {
    const row = objectKey ? await App.DB.get('SELECT field_json FROM sys_object_meta WHERE object_key=?', [objectKey]) : null;
    let fields = [];
    try { fields = row ? JSON.parse(row.field_json || '[]') : []; } catch (e) { fields = []; }
    const byKey = Object.fromEntries(fields.map((f) => [f.field_key, f]));
    const refName = async (f, id) => {
      const ref = await App.DB.get('SELECT display_field FROM sys_object_meta WHERE object_key=?', [f.ref_object]);
      const rec = await App.DB.get('SELECT data_json FROM sys_object_data WHERE id=? AND object_key=?', [id, f.ref_object]);
      if (!rec) return `#${id}`;
      const data = JSON.parse(rec.data_json || '{}');
      const key = f.ref_display_field || (ref && ref.display_field);
      return key && data[key] !== undefined && data[key] !== '' ? String(data[key]) : `#${id}`;
    };
    return {
      label: (k) => (byKey[k] ? byKey[k].label : k),
      async value(k, v) {
        if (v === null || v === undefined || v === '') return '（空）';
        const f = byKey[k];
        if (f && f.type === 'reference') return refName(f, v);
        if (f && f.type === 'switch') return v ? '是' : '否';
        if (f && f.type === 'file') return v.name || '（空）';
        return typeof v === 'object' ? JSON.stringify(v) : String(v);
      },
    };
  }

  App.Log = { add, diff, query, renderPage, TYPES };
})();
