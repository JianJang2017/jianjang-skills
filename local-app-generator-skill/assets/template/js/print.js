/*
 * 单据打印：A4 纸质单据样式和 80mm 热敏小票两种预设。
 * 使用隐藏 iframe 打印，无闪屏。
 *
 * print 配置（均可选）：
 *   title          打印抬头，默认对象名
 *   header_fields  表头字段及顺序，默认全部字段
 *   columns        A4 表头每行放几个字段，1-4，默认 3
 *   no_field       右上角红色单号字段
 *   date_field     左上角日期字段
 *   detail         要打印的明细对象，默认全部明细
 *   detail_rows    明细最少打印行数，不足补空行，默认 0
 *   total_field    合计字段，打印小写金额和人民币大写
 *   bottom_fields  底部左侧字段（如车况、燃油），与条款并排
 *   footer         条款/说明文字，支持换行
 *   signatures     签字栏：["客户签字", { "label": "接车员签字", "field": "receiver" }]
 *   bottom         页面最底部的补充说明
 *
 * 单位信息（系统设置 → 单位信息，或 spec 顶层 company）：
 *   单位名称作为默认抬头；地址、联系电话打印在最底部，电话留空时打印空线可手写。
 */
(function () {
  const App = (window.App = window.App || {});

  function esc(s) {
    return App.UI ? App.UI.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function displayValue(f, v, refs) {
    if (v === undefined || v === null) return '';
    if (f.type === 'switch') return v ? '是' : '否';
    if (f.type === 'file') return v && v.name ? v.name : '';
    if (f.type === 'reference') {
      if (refs && refs.byId && refs.byId[f.ref_object] && refs.byId[f.ref_object][v]) {
        const rd = refs.byId[f.ref_object][v];
        const lf = f.ref_display_field || (refs.label && refs.label[f.ref_object]) || '';
        return lf && rd[lf] !== undefined && rd[lf] !== '' ? String(rd[lf]) : `#${v}`;
      }
      return `#${v}`;
    }
    if (f.type === 'number' && v !== '' && !Number.isNaN(Number(v))) {
      const n = Number(v);
      return Number.isInteger(n) ? String(n) : n.toFixed(2);
    }
    return String(v);
  }

  /** 人民币大写，如 1030 → 壹仟零叁拾元整 */
  function rmbUpper(num) {
    let n = Number(num);
    if (!Number.isFinite(n)) return '';
    const neg = n < 0;
    n = Math.round(Math.abs(n) * 100);
    if (n === 0) return '零元整';
    const digits = '零壹贰叁肆伍陆柒捌玖';
    const units = ['', '拾', '佰', '仟'];
    const bigUnits = ['', '万', '亿', '兆'];
    const intPart = Math.floor(n / 100);
    const jiao = Math.floor(n / 10) % 10;
    const fen = n % 10;
    // 每 4 位一节：节内补零，节间按需补零
    const sec2 = (sec) => {
      let out = '';
      let started = false;
      let zero = false;
      for (let pos = 3; pos >= 0; pos--) {
        const d = Math.floor(sec / 10 ** pos) % 10;
        if (d === 0) { if (started) zero = true; continue; }
        if (zero) out += '零';
        out += digits[d] + units[pos];
        started = true;
        zero = false;
      }
      return out;
    };
    let s = '';
    if (intPart > 0) {
      const secs = [];
      for (let x = intPart; x > 0; x = Math.floor(x / 10000)) secs.push(x % 10000);
      let needZero = false;
      for (let i = secs.length - 1; i >= 0; i--) {
        const sec = secs[i];
        if (sec === 0) { needZero = s !== ''; continue; }
        if (needZero || (s !== '' && sec < 1000)) s += '零';
        s += sec2(sec) + bigUnits[i];
        needZero = false;
      }
      s += '元';
    }
    if (jiao === 0 && fen === 0) return (neg ? '负' : '') + s + '整';
    if (jiao > 0) s += digits[jiao] + '角';
    else if (intPart > 0) s += '零';
    if (fen > 0) s += digits[fen] + '分';
    return (neg ? '负' : '') + s;
  }

  const live = (fields) => (fields || []).filter((f) => !f.deprecated);

  /** 下拉字段（选项不多时）打印成勾选框，像纸质单据那样 */
  function asCheckbox(f) {
    return f.type === 'select' && Array.isArray(f.options) && f.options.length > 0 && f.options.length <= 6;
  }

  function checkboxHtml(f, v) {
    if (f.type === 'switch') {
      return `<span class="ck">${v ? '☑' : '☐'}是</span><span class="ck">${v ? '☐' : '☑'}否</span>`;
    }
    return f.options.map((o) => `<span class="ck">${esc(o)}${String(v) === String(o) ? '☑' : '☐'}</span>`).join('');
  }

  function fieldValueHtml(f, v, refs) {
    if (asCheckbox(f) || f.type === 'switch') return checkboxHtml(f, v);
    return esc(displayValue(f, v, refs));
  }

  /** 读取系统设置里的单位信息 */
  async function companyInfo() {
    const out = { name: '', address: '', phone: '' };
    try {
      const rows = await App.DB.all("SELECT setting_key, setting_value FROM sys_setting WHERE setting_key IN ('company_name','company_address','company_phone')");
      rows.forEach((r) => { out[r.setting_key.replace('company_', '')] = r.setting_value || ''; });
    } catch (e) { /* 读取失败时不影响打印 */ }
    return out;
  }

  /** 底部一行：地址 + 联系电话 + 补充说明 */
  function bottomText(c) {
    const co = c.company || {};
    const parts = [];
    if (co.address) parts.push(`地址：${co.address}`);
    if (co.address || co.phone) parts.push(`联系电话：${co.phone || '________________'}`);
    if (c.bottom) parts.push(c.bottom);
    return parts.join('　　');
  }

  function resolveConfig(meta, company) {
    const cfg = meta.print || {};
    const fields = live(meta.fields).filter((f) => f.type !== 'file');
    const byKey = Object.fromEntries(fields.map((f) => [f.field_key, f]));
    const pick = (keys) => (keys || []).map((k) => byKey[k]).filter(Boolean);
    const special = new Set([cfg.no_field, cfg.date_field, cfg.total_field, ...(cfg.bottom_fields || [])].filter(Boolean));
    const header = cfg.header_fields ? pick(cfg.header_fields) : fields.filter((f) => !special.has(f.field_key));
    const detailKeys = cfg.detail || (meta.details || []).map((d) => d.object_key);
    const details = (meta.details || []).filter((d) => detailKeys.includes(d.object_key));
    return {
      title: cfg.title || (company && company.name) || meta.object_name || '单据',
      company: company || {},
      columns: Math.min(4, Math.max(1, Number(cfg.columns) || 3)),
      noField: byKey[cfg.no_field] || null,
      dateField: byKey[cfg.date_field] || null,
      totalField: byKey[cfg.total_field] || null,
      header,
      bottomFields: pick(cfg.bottom_fields),
      details,
      detailRows: Math.min(50, Math.max(0, Number(cfg.detail_rows) || 0)),
      footer: cfg.footer || '',
      signatures: (cfg.signatures || []).map((s) => (typeof s === 'string' ? { label: s } : s)).filter((s) => s && s.label),
      bottom: cfg.bottom || '',
      byKey,
    };
  }

  /* ---------- A4：带边框的纸质单据样式 ---------- */
  function a4Page(c, record, refs) {
    const data = record.data || {};
    const details = record.details || {};
    const cols = c.columns * 2;

    // 表头：普通字段按 columns 排，多行文本/勾选框独占一行；行尾不满时最后一格向右撑满
    const rows = [];
    let cur = [];
    const flush = () => {
      if (!cur.length) return;
      const used = cur.length * 2;
      const last = cur[cur.length - 1];
      rows.push(`<tr>${cur.map((f) => `<th>${esc(f.label)}</th><td${f === last && used < cols ? ` colspan="${cols - used + 1}"` : ''}>${fieldValueHtml(f, data[f.field_key], refs)}</td>`).join('')}</tr>`);
      cur = [];
    };
    for (const f of c.header) {
      const wide = f.type === 'textarea' || asCheckbox(f);
      if (wide) {
        flush();
        const cls = f.type === 'textarea' ? ' class="tall"' : '';
        rows.push(`<tr><th>${esc(f.label)}</th><td colspan="${cols - 1}"${cls}>${fieldValueHtml(f, data[f.field_key], refs)}</td></tr>`);
      } else {
        cur.push(f);
        if (cur.length === c.columns) flush();
      }
    }
    flush();

    // 明细：序号 + 明细字段，不足 detail_rows 补空行
    const detailHtml = c.details.map((d) => {
      const dFields = live(d.fields).filter((f) => f.type !== 'file');
      const list = details[d.object_key] || [];
      const n = Math.max(list.length, c.detailRows);
      const body = [];
      for (let i = 0; i < n; i++) {
        const r = list[i];
        body.push(`<tr><td class="c">${i + 1}</td>${dFields.map((f) => {
          const num = f.type === 'number' ? ' class="r"' : '';
          return `<td${num}>${r ? esc(displayValue(f, r[f.field_key], refs)) : ''}</td>`;
        }).join('')}</tr>`);
      }
      // 明细列宽：序号窄，文本列按 3 份、数字列按 1 份分配
      const weights = dFields.map((f) => (f.type === 'number' ? 1 : 3));
      const sumW = weights.reduce((a, b) => a + b, 0) || 1;
      const colgroup = `<col style="width:7%">${weights.map((w) => `<col style="width:${(93 * w) / sumW}%">`).join('')}`;
      return `<table class="grid detail"><colgroup>${colgroup}</colgroup>
        <tr><th colspan="${dFields.length + 1}" class="section">${esc(d.object_name.split('').join(' '))}</th></tr>
        <tr class="head"><th>序号</th>${dFields.map((f) => `<th>${esc(f.label)}</th>`).join('')}</tr>
        ${body.join('')}
      </table>`;
    }).join('');

    // 合计：小写 + 人民币大写
    let totalHtml = '';
    if (c.totalField) {
      const v = data[c.totalField.field_key];
      const has = v !== undefined && v !== null && v !== '';
      totalHtml = `<table class="grid total"><tr>
        <th>${esc(c.totalField.label)}（小写）</th><td>¥ ${has ? esc(Number(v).toFixed(2)) : ''} 元</td>
        <th>大写</th><td>${has ? esc(rmbUpper(v)) : ''}</td>
      </tr></table>`;
    }

    // 底部：左侧字段 + 右侧条款
    let bottomHtml = '';
    const footerHtml = c.footer ? `<div class="footer-text">${esc(c.footer).replace(/\n/g, '<br>')}</div>` : '';
    if (c.bottomFields.length) {
      const left = c.bottomFields.map((f) => `<div class="bf"><b>${esc(f.label)}：</b>${fieldValueHtml(f, data[f.field_key], refs)}</div>`).join('');
      bottomHtml = `<table class="grid bottom"><tr><td class="bl">${left}</td><td class="br">${footerHtml}</td></tr></table>`;
    } else if (footerHtml) {
      bottomHtml = `<table class="grid bottom"><tr><td class="br">${footerHtml}</td></tr></table>`;
    }

    const signHtml = c.signatures.length
      ? `<div class="signs">${c.signatures.map((s) => {
        const f = s.field && c.byKey[s.field];
        const val = f ? esc(displayValue(f, data[f.field_key], refs)) : '';
        return `<div class="sign">${esc(s.label)}：<span class="line">${val}</span></div>`;
      }).join('')}</div>`
      : '';

    // 表头列宽：标签列固定，值列均分
    const thW = 13;
    const tdW = (100 - thW * c.columns) / c.columns;
    const headCols = Array.from({ length: c.columns }, () => `<col style="width:${thW}%"><col style="width:${tdW}%">`).join('');

    const no = c.noField ? displayValue(c.noField, data[c.noField.field_key], refs) : '';
    const date = c.dateField ? displayValue(c.dateField, data[c.dateField.field_key], refs) : '';

    return `<div class="page a4">
      <h1>${esc(c.title)}</h1>
      <div class="topline">
        <span>${c.dateField ? `${esc(c.dateField.label)}：<u>${esc(date) || '&emsp;&emsp;&emsp;&emsp;'}</u>` : ''}</span>
        <span>${c.noField ? `NO.<span class="no">${esc(no)}</span>` : ''}</span>
      </div>
      <table class="grid head-grid"><colgroup>${headCols}</colgroup>${rows.join('')}</table>
      ${detailHtml}
      ${totalHtml}
      ${bottomHtml}
      ${signHtml}
      ${bottomText(c) ? `<div class="bottom-line">${esc(bottomText(c))}</div>` : ''}
    </div>`;
  }

  /* ---------- 80mm 小票 ---------- */
  function receiptPage(c, record, refs) {
    const data = record.data || {};
    const details = record.details || {};
    const line = (label, val) => `<div class="rl"><span>${esc(label)}</span><span>${esc(val)}</span></div>`;
    const parts = [`<h1>${esc(c.title)}</h1>`];
    if (c.noField) parts.push(line('NO.', displayValue(c.noField, data[c.noField.field_key], refs)));
    if (c.dateField) parts.push(line(c.dateField.label, displayValue(c.dateField, data[c.dateField.field_key], refs)));
    c.header.filter((f) => f.type !== 'textarea').forEach((f) => {
      const v = displayValue(f, data[f.field_key], refs);
      if (v !== '') parts.push(line(f.label, v));
    });
    c.details.forEach((d) => {
      const list = details[d.object_key] || [];
      if (!list.length) return;
      const dFields = live(d.fields).filter((f) => f.type !== 'file');
      const nameF = dFields.find((f) => f.type !== 'number') || dFields[0];
      const nums = dFields.filter((f) => f.type === 'number' && f !== nameF);
      parts.push('<div class="dash"></div>');
      list.forEach((r, i) => {
        parts.push(`<div class="ri">${i + 1}. ${esc(displayValue(nameF, r[nameF.field_key], refs))}</div>`);
        parts.push(`<div class="rn">${nums.map((f) => `${esc(f.label)} ${esc(displayValue(f, r[f.field_key], refs))}`).join('　')}</div>`);
      });
    });
    if (c.totalField) {
      const v = data[c.totalField.field_key];
      parts.push('<div class="dash"></div>');
      parts.push(`<div class="rt">${esc(c.totalField.label)}：¥ ${esc(v != null && v !== '' ? Number(v).toFixed(2) : '')}</div>`);
      if (v != null && v !== '') parts.push(`<div class="rn" style="text-align:right">${esc(rmbUpper(v))}</div>`);
    }
    if (c.signatures.length) {
      parts.push('<div class="dash"></div>');
      c.signatures.forEach((s) => {
        const f = s.field && c.byKey[s.field];
        parts.push(line(`${s.label}：`, f ? displayValue(f, data[f.field_key], refs) : ''));
      });
    }
    if (bottomText(c)) parts.push(`<div class="rn" style="margin-top:6px">${esc(bottomText(c)).replace(/　　/g, '<br>')}</div>`);
    return `<div class="page receipt">${parts.join('')}</div>`;
  }

  const CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: "SimSun", "Songti SC", "Microsoft YaHei", -apple-system, sans-serif; color: #111; }
  .page + .page { page-break-before: always; }
  .a4 { width: 190mm; margin: 0 auto; padding: 4mm 0; font-size: 13px; }
  .a4 h1 { text-align: center; font-size: 26px; letter-spacing: 4px; font-weight: bold; margin-bottom: 6px; }
  .topline { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 4px; font-size: 14px; }
  .topline u { padding: 0 6px; }
  .no { color: #d4202c; font-size: 20px; font-family: Arial, sans-serif; letter-spacing: 1px; }
  table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.grid + table.grid { margin-top: -1px; }
  .grid th, .grid td { border: 1px solid #333; padding: 5px 6px; vertical-align: middle; word-break: break-all; }
  .grid th { font-weight: normal; background: #f3f3f3; white-space: nowrap; text-align: center; }
  .head-grid th { white-space: normal; }
  .grid td.tall { height: 22mm; vertical-align: top; white-space: pre-wrap; }
  .ck { margin-right: 14px; white-space: nowrap; }
  .detail th.section { letter-spacing: 6px; background: #fff; }
  .detail tr.head th { background: #f3f3f3; }
  .detail td { height: 7mm; }
  .c { text-align: center; }
  .r { text-align: right; }
  .total th { width: 18%; }
  .total td { font-weight: bold; }
  .bottom td { vertical-align: top; }
  .bottom .bl { width: 42%; }
  .bf { margin: 4px 0; line-height: 1.6; }
  .footer-text { font-size: 12px; line-height: 1.7; }
  .signs { display: flex; justify-content: space-around; margin: 14px 0 6px; font-size: 14px; }
  .sign .line { display: inline-block; min-width: 40mm; border-bottom: 1px solid #333; padding: 0 4px; }
  .bottom-line { border-top: 1px solid #333; padding-top: 6px; font-weight: bold; font-size: 13px; }
  .receipt { width: 72mm; margin: 0 auto; padding: 2mm; font-size: 12px; }
  .receipt h1 { text-align: center; font-size: 15px; margin-bottom: 6px; }
  .rl { display: flex; justify-content: space-between; gap: 8px; margin: 2px 0; }
  .ri { margin-top: 4px; }
  .rn { color: #444; padding-left: 12px; }
  .rt { text-align: right; font-size: 14px; font-weight: bold; }
  .dash { border-top: 1px dashed #333; margin: 6px 0; }
  @page { size: A4; margin: 10mm; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`;

  function buildHtml(meta, records, preset, refs, company) {
    const c = resolveConfig(meta, company);
    const isReceipt = preset === 'receipt80';
    const pages = records.map((r) => (isReceipt ? receiptPage(c, r, refs) : a4Page(c, r, refs))).join('');
    const pageRule = isReceipt ? '@page { size: 80mm auto; margin: 2mm; }' : '';
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(c.title)}</title>
<style>${CSS}${pageRule}</style></head><body>${pages}</body></html>`;
  }

  function doPrint(html) {
    // 创建隐藏 iframe（完全不可见）
    let iframe = document.getElementById('print-iframe');
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'print-iframe';
      iframe.style.cssText = 'position:absolute;width:1px;height:1px;top:-1000px;left:-1000px;border:0;opacity:0;pointer-events:none;';
      document.body.appendChild(iframe);
    }

    // 等待内容加载完成后打印
    iframe.onload = () => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (e) { /* 忽略跨域错误 */ }
    };
    const doc = iframe.contentDocument || iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
  }

  async function printRecord(meta, record, preset, refs) {
    doPrint(buildHtml(meta, [record], preset, refs, await companyInfo()));
  }

  async function printMany(meta, records, preset, refs) {
    doPrint(buildHtml(meta, records, preset, refs, await companyInfo()));
  }

  App.Print = { printRecord, printMany, displayValue, buildHtml, rmbUpper, companyInfo };
})();
