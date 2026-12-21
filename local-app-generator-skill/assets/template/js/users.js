/*
 * 用户管理：列表、新增、编辑昵称/启停/角色、重置密码、删除。
 * 不允许停用或删除当前登录账号，也不允许删除最后一个启用账号。
 * 不允许禁用或降级最后一个启用的管理员。
 */
(function () {
  const App = (window.App = window.App || {});

  async function list() {
    return App.DB.all('SELECT id,username,nickname,enable,role,created_at,updated_at FROM sys_user WHERE pwd_hash <> \'\' ORDER BY id');
  }

  async function enabledCount() {
    return Number((await App.DB.get("SELECT COUNT(*) AS c FROM sys_user WHERE enable=1 AND pwd_hash <> ''")).c);
  }

  async function enabledAdminCount() {
    return Number((await App.DB.get("SELECT COUNT(*) AS c FROM sys_user WHERE enable=1 AND role='admin' AND pwd_hash <> ''")).c);
  }

  async function create({ username, nickname, pwd, role }) {
    username = String(username || '').trim();
    if (!/^[A-Za-z0-9_.-]{2,32}$/.test(username)) throw new Error('用户名为 2-32 位字母、数字、下划线、点或横线');
    App.Auth.checkStrength(pwd);
    if (await App.DB.get('SELECT id FROM sys_user WHERE username=?', [username])) throw new Error('用户名已存在');
    const salt = App.Auth.generateSalt();
    const hash = await App.Auth.hashPassword(pwd, salt);
    const r = role === 'admin' ? 'admin' : 'user';
    return App.DB.tx(async () => {
      const res = await App.DB.run('INSERT INTO sys_user(username,pwd_hash,pwd_salt,nickname,role) VALUES(?,?,?,?,?)',
        [username, hash, salt, String(nickname || '').trim() || username, r]);
      await App.Log.add('user', { recordId: res.lastId, content: `新增用户 ${username}，角色 ${r}` });
      return res.lastId;
    });
  }

  async function update(id, { nickname, enable, role }) {
    const old = await App.DB.get('SELECT * FROM sys_user WHERE id=?', [id]);
    if (!old) throw new Error('用户不存在');
    const me = App.Auth.current();
    enable = enable ? 1 : 0;
    const newRole = role === 'admin' ? 'admin' : 'user';
    const oldRole = old.role || 'user';
    const oldEnable = Number(old.enable);
    // 检查是否禁用或降级最后一个管理员
    if (oldRole === 'admin') {
      const wasAdmin = oldRole === 'admin';
      const willBeAdmin = newRole === 'admin';
      const willBeEnabled = enable === 1;
      if ((oldEnable === 1 && enable === 0 && wasAdmin) || (wasAdmin && !willBeAdmin && oldEnable === 1)) {
        if ((await enabledAdminCount()) <= 1) throw new Error('至少保留一个启用的管理员');
      }
    }
    if (!enable && oldEnable === 1) {
      if (me && me.id === old.id) throw new Error('不能停用当前登录账号');
      if ((await enabledCount()) <= 1) throw new Error('至少保留一个启用账号');
    }
    nickname = String(nickname || '').trim() || old.username;
    await App.DB.tx(async () => {
      await App.DB.run('UPDATE sys_user SET nickname=?,enable=?,role=?,updated_at=CURRENT_TIMESTAMP WHERE id=?', [nickname, enable, newRole, id]);
      await App.Log.add('user', {
        recordId: id, content: `修改用户 ${old.username}`,
        diff: App.Log.diff({ nickname: old.nickname, enable: oldEnable, role: oldRole }, { nickname, enable, role: newRole }),
      });
    });
  }

  async function resetPassword(id, pwd) {
    const u = await App.DB.get('SELECT username FROM sys_user WHERE id=?', [id]);
    if (!u) throw new Error('用户不存在');
    await App.DB.tx(async () => {
      await App.Auth.setPassword(id, pwd);
      await App.Log.add('user', { recordId: id, content: `重置用户 ${u.username} 的密码` });
    });
  }

  async function remove(id) {
    const u = await App.DB.get('SELECT * FROM sys_user WHERE id=?', [id]);
    if (!u) return;
    const me = App.Auth.current();
    if (me && me.id === u.id) throw new Error('不能删除当前登录账号');
    if (Number(u.enable) === 1 && (await enabledCount()) <= 1) throw new Error('至少保留一个启用账号');
    await App.DB.tx(async () => {
      await App.DB.run('DELETE FROM sys_user WHERE id=?', [id]);
      await App.Log.add('user', { recordId: id, content: `删除用户 ${u.username}` });
    });
  }

  function openForm(user, onSaved) {
    const { esc, modal, toast } = App.UI;
    const isNew = !user;
    const currentRole = (user && user.role) || 'user';
    modal({
      title: isNew ? '新增用户' : `编辑用户 ${user.username}`,
      body: `<form class="form">
        <label>用户名<input class="input" name="username" value="${esc(user ? user.username : '')}" ${isNew ? '' : 'disabled'}></label>
        <label>昵称<input class="input" name="nickname" value="${esc(user ? user.nickname : '')}"></label>
        <label>角色
          <select class="input" name="role">
            <option value="user" ${currentRole === 'user' ? 'selected' : ''}>普通用户</option>
            <option value="admin" ${currentRole === 'admin' ? 'selected' : ''}>管理员</option>
          </select>
        </label>
        ${isNew ? '<label>初始密码<input class="input" type="password" name="pwd"></label>' : ''}
        ${isNew ? '' : `<label class="checkbox"><input type="checkbox" name="enable" ${Number(user.enable) ? 'checked' : ''}> 启用</label>`}
      </form>`,
      onOk: async (body) => {
        const form = body.querySelector('form');
        const f = Object.fromEntries(new FormData(form));
        if (isNew) await create({ ...f, role: f.role });
        else await update(user.id, { nickname: f.nickname, enable: form.enable.checked, role: f.role });
        toast('已保存', 'success');
        await onSaved();
      },
    });
  }

  function openReset(user) {
    App.UI.modal({
      title: `重置密码：${user.username}`,
      body: `<form class="form">
        <label>新密码<input class="input" type="password" name="pwd"></label>
        <label>确认新密码<input class="input" type="password" name="pwd2"></label></form>`,
      onOk: async (body) => {
        const f = Object.fromEntries(new FormData(body.querySelector('form')));
        if (f.pwd !== f.pwd2) throw new Error('两次输入的密码不一致');
        await resetPassword(user.id, f.pwd);
        App.UI.toast('密码已重置', 'success');
      },
    });
  }

  async function renderPage(container) {
    const { esc, fmtTime, toast, confirm } = App.UI;
    container.innerHTML = `
      <div class="page-header"><h2>用户管理</h2><button class="btn btn-primary" data-act="add">新增用户</button></div>
      <div class="table-wrap"><table class="table"><thead><tr>
        <th>ID</th><th>用户名</th><th>昵称</th><th>角色</th><th>状态</th><th>创建时间</th><th>操作</th>
      </tr></thead><tbody></tbody></table></div>`;
    const tbody = container.querySelector('tbody');
    let users = [];

    async function load() {
      users = await list();
      const me = App.Auth.current();
      tbody.innerHTML = users.map((u, i) => `<tr>
        <td>${u.id}</td><td>${esc(u.username)}${me && me.id === u.id ? ' <span class="tag">当前</span>' : ''}</td>
        <td>${esc(u.nickname)}</td>
        <td>${u.role === 'admin' ? '<span class="tag tag-warning">管理员</span>' : '<span class="tag">普通用户</span>'}</td>
        <td>${Number(u.enable) ? '<span class="tag tag-success">启用</span>' : '<span class="tag tag-muted">停用</span>'}</td>
        <td>${esc(fmtTime(u.created_at))}</td>
        <td><button class="link" data-edit="${i}">编辑</button>
            <button class="link" data-reset="${i}">重置密码</button>
            <button class="link link-danger" data-del="${i}">删除</button></td></tr>`).join('');
    }

    container.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (t.dataset.act === 'add') openForm(null, load);
        if (t.dataset.edit !== undefined) openForm(users[Number(t.dataset.edit)], load);
        if (t.dataset.reset !== undefined) openReset(users[Number(t.dataset.reset)]);
        if (t.dataset.del !== undefined) {
          const u = users[Number(t.dataset.del)];
          if (await confirm(`确定删除用户「${u.username}」？`)) {
            await remove(u.id);
            toast('已删除', 'success');
            await load();
          }
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    await load();
  }

  App.Users = { list, create, update, resetPassword, remove, renderPage };
})();
