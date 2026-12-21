/*
 * 通用 UI 工具：HTML 转义、提示条、弹窗、确认框、表单弹窗、下载。
 * 所有拼接进 innerHTML 的用户数据都必须经过 App.UI.esc()，防止 XSS。
 */
(function () {
  const App = (window.App = window.App || {});

  function esc(v) {
    if (v === null || v === undefined) return '';
    return String(v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, type = 'info') {
    let box = document.getElementById('toast-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toast-box';
      document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  /**
   * 打开弹窗。opts: { title, body(HTML字符串或Node), okText, cancelText, onOk(返回false则不关闭), wide }
   * 返回 { el, close }
   */
  function modal(opts) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    const extraHtml = Array.isArray(opts.extraButtons) ? opts.extraButtons.map((b, i) =>
      `<button class="btn" data-extra="${i}">${esc(b.text || b.label || '')}</button>`).join('') : '';
    mask.innerHTML = `
      <div class="modal ${opts.wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true">
        <div class="modal-header"><span>${esc(opts.title || '')}</span><button class="icon-btn" data-act="close" aria-label="关闭">×</button></div>
        <div class="modal-body"></div>
        <div class="modal-footer">
          ${opts.cancelText === false ? '' : `<button class="btn" data-act="cancel">${esc(opts.cancelText || '取消')}</button>`}
          ${extraHtml}
          ${opts.okText === false ? '' : `<button class="btn btn-primary" data-act="ok">${esc(opts.okText || '确定')}</button>`}
        </div>
      </div>`;
    const body = mask.querySelector('.modal-body');
    if (typeof opts.body === 'string') body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);
    document.body.appendChild(mask);
    if (opts.onInit) opts.onInit(body);

    const close = () => mask.remove();
    mask.addEventListener('click', async (e) => {
      const act = e.target.getAttribute && e.target.getAttribute('data-act');
      const extra = e.target.getAttribute && e.target.getAttribute('data-extra');
      if (act === 'close' || act === 'cancel') close();
      if (extra !== null && Array.isArray(opts.extraButtons)) {
        const b = opts.extraButtons[Number(extra)];
        if (b && b.onClick) {
          try { await b.onClick(); } catch (err) { toast(err.message || String(err), 'error'); }
        }
      }
      if (act === 'ok') {
        const btn = e.target;
        btn.disabled = true;
        try {
          const r = opts.onOk ? await opts.onOk(body) : true;
          if (r !== false) close();
        } catch (err) {
          toast(err.message || String(err), 'error');
        } finally {
          btn.disabled = false;
        }
      }
    });
    const first = body.querySelector('input,select,textarea');
    if (first) setTimeout(() => first.focus(), 0);
    return { el: body, close };
  }

  function confirm(message, title = '请确认') {
    return new Promise((resolve) => {
      const m = modal({
        title,
        body: `<p class="confirm-text">${esc(message)}</p>`,
        okText: '确定',
        onOk: () => {
          resolve(true);
          return true;
        },
      });
      m.el.closest('.modal-mask').addEventListener('click', (e) => {
        const act = e.target.getAttribute && e.target.getAttribute('data-act');
        if (act === 'close' || act === 'cancel') resolve(false);
      });
    });
  }

  function download(filename, data, mime = 'application/octet-stream') {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 0);
  }

  function pickFile(accept) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      if (accept) input.accept = accept;
      input.onchange = () => resolve(input.files[0] || null);
      input.click();
    });
  }

  function fmtTime(v) {
    if (!v) return '';
    // SQLite CURRENT_TIMESTAMP 是 UTC，显示时转本地时间
    const d = new Date(String(v).replace(' ', 'T') + (String(v).includes('Z') ? '' : 'Z'));
    if (isNaN(d)) return String(v);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  const ICONS = {
    table: '▦', list: '☰', user: '👤', 'file-text': '📄', setting: '⚙', folder: '📁',
    box: '📦', star: '★', heart: '♥', tag: '🏷', calendar: '📅', chart: '📊', home: '⌂', cart: '🛒', book: '📘',
  };
  function icon(name) {
    return ICONS[name] || esc(name ? String(name).slice(0, 2) : '•');
  }

  App.UI = { esc, toast, modal, confirm, download, pickFile, fmtTime, icon, ICONS };
})();
