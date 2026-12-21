/*
 * 账号密码与会话。
 *   - 密码存储：PBKDF2-SHA256（10 万次迭代）+ 16 字节随机 salt，格式 "pbkdf2$迭代次数$hex"
 *   - 首次启动没有默认密码，强制设置管理员密码
 *   - 会话存 localStorage（只存 id/username/nickname，不存密码或哈希）
 */
(function () {
  const App = (window.App = window.App || {});
  const SESSION_KEY = 'local_app_session';
  const ITERATIONS = 100000;
  const MIN_PWD_LEN = 6;

  const toHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

  function generateSalt(len = 16) {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return toHex(arr);
  }

  async function pbkdf2(pwd, salt, iterations) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations },
      key,
      256
    );
    return toHex(bits);
  }

  async function hashPassword(pwd, salt) {
    return `pbkdf2$${ITERATIONS}$${await pbkdf2(pwd, salt, ITERATIONS)}`;
  }

  /** 恒定时间比较，避免按字节提前返回 */
  function safeEqual(a, b) {
    if (a.length !== b.length) return false;
    let r = 0;
    for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return r === 0;
  }

  async function verifyPassword(pwd, user) {
    const stored = user.pwd_hash || '';
    if (!stored.startsWith('pbkdf2$')) return false;
    const [, iter, hex] = stored.split('$');
    return safeEqual(await pbkdf2(pwd, user.pwd_salt, Number(iter)), hex);
  }

  function checkStrength(pwd) {
    if (!pwd || pwd.length < MIN_PWD_LEN) throw new Error(`密码至少 ${MIN_PWD_LEN} 位`);
  }

  async function setPassword(userId, pwd) {
    checkStrength(pwd);
    const salt = generateSalt();
    await App.DB.run('UPDATE sys_user SET pwd_hash=?, pwd_salt=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [
      await hashPassword(pwd, salt), salt, userId,
    ]);
  }

  /* ---------- 会话 ---------- */
  let session = null;
  function current() {
    if (session) return session;
    try {
      session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch (e) {
      session = null;
    }
    return session;
  }
  function saveSession(u) {
    session = u ? { id: u.id, username: u.username, nickname: u.nickname, role: u.role || 'user' } : null;
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  }
  function isAdmin() {
    const u = current();
    return u && u.role === 'admin';
  }

  /** 启动时校验会话里的用户仍存在且启用（防止导入新库后会话指向不存在的用户） */
  async function restore() {
    const s = current();
    if (!s) return null;
    // 局域网模式：通过 API 验证 token
    if (App.DB.isLan()) {
      const token = App.DB.http.getToken();
      if (!token) return null;
      // token 有效时会话已存在
      return s;
    }
    // 本地模式
    const u = await App.DB.get('SELECT id,username,nickname,enable,role FROM sys_user WHERE id=? AND username=?', [s.id, s.username]);
    if (!u || !u.enable) {
      saveSession(null);
      return null;
    }
    saveSession(u);
    return session;
  }

  /** 是否还没有任何可登录的账号（首次启动） */
  async function needsInit() {
    // 局域网模式：通过 API 判断
    if (App.DB.isLan()) {
      return App.DB.lanInfo && App.DB.lanInfo.isNew;
    }
    // 本地模式
    const r = await App.DB.get("SELECT COUNT(*) AS c FROM sys_user WHERE pwd_hash <> ''");
    return Number(r.c) === 0;
  }

  async function initAdmin(username, pwd, nickname) {
    checkStrength(pwd);
    // 局域网模式：通过 API 初始化
    if (App.DB.isLan()) {
      const data = await App.DB.http.request('POST', '/api/setup', { username, password: pwd, nickname });
      App.DB.http.setToken(data.token);
      saveSession(data.user);
      await App.Log.add('login', { content: `初始化管理员 ${username} 并登录` });
      return;
    }

    // 本地模式
    if (!(await needsInit())) throw new Error('管理员已初始化');
    const salt = generateSalt();
    const hash = await hashPassword(pwd, salt);
    const exist = await App.DB.get('SELECT id FROM sys_user WHERE username=?', [username]);
    let id;
    if (exist) {
      await App.DB.run('UPDATE sys_user SET pwd_hash=?,pwd_salt=?,nickname=?,enable=1,role=? WHERE id=?', [hash, salt, nickname, 'admin', exist.id]);
      id = exist.id;
    } else {
      id = (await App.DB.run('INSERT INTO sys_user(username,pwd_hash,pwd_salt,nickname,role) VALUES(?,?,?,?,?)', [username, hash, salt, nickname, 'admin'])).lastId;
    }
    saveSession({ id, username, nickname, role: 'admin' });
    await App.Log.add('login', { content: `初始化管理员 ${username} 并登录` });
  }

  async function login(username, pwd) {
    // 局域网模式：通过 API 登录
    if (App.DB.isLan()) {
      const data = await App.DB.http.request('POST', '/api/login', { username, password: pwd });
      App.DB.http.setToken(data.token);
      saveSession(data.user);
      await App.Log.add('login', { content: `${data.user.username} 登录` });
      return session;
    }

    // 本地模式：直接在浏览器校验
    const u = await App.DB.get('SELECT * FROM sys_user WHERE username=?', [username]);
    // 用户不存在和密码错误给同一个提示，不泄露账号是否存在
    if (!u || !(await verifyPassword(pwd, u))) throw new Error('用户名或密码错误');
    if (!u.enable) throw new Error('账号已停用');
    saveSession({ ...u, role: u.role || 'user' });
    await App.Log.add('login', { content: `${u.username} 登录` });
    return session;
  }

  async function logout() {
    if (App.DB.isLan()) {
      try {
        await App.DB.http.request('POST', '/api/logout');
      } catch (e) { /* 忽略 */ }
      App.DB.http.setToken(null);
    }
    if (current()) await App.Log.add('logout', { content: `${session.username} 退出` });
    saveSession(null);
  }

  async function changePassword(oldPwd, newPwd) {
    const s = current();
    // 局域网模式：通过 API 修改
    if (App.DB.isLan()) {
      await App.DB.http.request('POST', '/api/password', { oldPassword: oldPwd, newPassword: newPwd });
      await App.Log.add('user', { recordId: s.id, content: `${s.username} 修改了自己的密码` });
      return;
    }
    // 本地模式
    const u = await App.DB.get('SELECT * FROM sys_user WHERE id=?', [s.id]);
    if (!u || !(await verifyPassword(oldPwd, u))) throw new Error('原密码错误');
    await setPassword(u.id, newPwd);
    await App.Log.add('user', { recordId: u.id, content: `${u.username} 修改了自己的密码` });
  }

  /* ---------- 登录 / 初始化页面 ---------- */
  async function renderLogin(container, title, onSuccess) {
    const { esc, toast } = App.UI;
    const first = await needsInit();
    container.innerHTML = `
      <div class="login-wrap"><form class="login-card" autocomplete="off">
        <h1>${esc(title)}</h1>
        <p class="muted">${first ? '首次使用，请设置管理员账号和密码' : '请登录'}</p>
        <label>用户名<input class="input" name="username" value="${first ? 'admin' : ''}" required></label>
        ${first ? '<label>昵称<input class="input" name="nickname" value="管理员"></label>' : ''}
        <label>密码<input class="input" type="password" name="pwd" required></label>
        ${first ? '<label>确认密码<input class="input" type="password" name="pwd2" required></label>' : ''}
        <button class="btn btn-primary btn-block" type="submit">${first ? '创建并登录' : '登录'}</button>
      </form></div>`;
    const form = container.querySelector('form');
    form.querySelector(first ? '[name=pwd]' : '[name=username]').focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      const btn = form.querySelector('button');
      btn.disabled = true;
      try {
        const username = (f.username || '').trim();
        if (!username) throw new Error('请输入用户名');
        if (first) {
          if (f.pwd !== f.pwd2) throw new Error('两次输入的密码不一致');
          await initAdmin(username, f.pwd, (f.nickname || '').trim() || username);
        } else {
          await login(username, f.pwd);
        }
        onSuccess();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  function openChangePassword() {
    App.UI.modal({
      title: '修改密码',
      body: `<form class="form">
        <label>原密码<input class="input" type="password" name="old"></label>
        <label>新密码<input class="input" type="password" name="pwd"></label>
        <label>确认新密码<input class="input" type="password" name="pwd2"></label></form>`,
      onOk: async (body) => {
        const f = Object.fromEntries(new FormData(body.querySelector('form')));
        if (f.pwd !== f.pwd2) throw new Error('两次输入的密码不一致');
        await changePassword(f.old, f.pwd);
        App.UI.toast('密码已修改', 'success');
      },
    });
  }

  App.Auth = {
    generateSalt, hashPassword, verifyPassword, setPassword, checkStrength,
    current, restore, needsInit, initAdmin, login, logout, changePassword,
    renderLogin, openChangePassword, isAdmin,
  };
})();
