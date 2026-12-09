/*
 * 通用 CRUD 引擎：输入 object_key，按 sys_object_meta.field_json 自动生成
 * 列表（关键字搜索 + 字段过滤 + 分页）、新增/编辑弹窗（必填与类型校验）、删除、批量删除、CSV 导出。
 * 所有写入在事务里同时写操作日志，修改时记录新旧 diff。
 */
(function () {
  const App = (window.App = window.App || {});

  /* ---------- 数据访问 ---------- */
  async function listRecords(objectKey) {
    const rows = await App.DB.all('SELECT * FROM sys_object_data WHERE object_key=? ORDER BY id DESC', [objectKey]);
    return rows.map((r) => ({ ...r, data: safeParse(r.data_json) }));
  }

  function safeParse(s) {
    try { return JSON.parse(s || '{}'); } catch (e) { return {}; }
  }

  /* ---------- 附件白名单：扩展名 → [MIME, 预览方式]，预览方式为 null 表示只能下载 ---------- */
  const FILE_TYPES = {
    jpg: ['image/jpeg', 'image'], jpeg: ['image/jpeg', 'image'], png: ['image/png', 'image'],
    gif: ['image/gif', 'image'], webp: ['image/webp', 'image'], bmp: ['image/bmp', 'image'],
    pdf: ['application/pdf', 'pdf'],
    doc: ['application/msword', null],
    docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', null],
    xls: ['application/vnd.ms-excel', null],
    xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', null],
    md: ['text/markdown', 'text'],
    mp3: ['audio/mpeg', 'audio'], wav: ['audio/wav', 'audio'],
    mp4: ['video/mp4', 'video'],
    avi: ['video/x-msvideo', null], // 浏览器不能解码 AVI，只能下载
  };
  const FILE_ACCEPT = Object.keys(FILE_TYPES).map((e) => '.' + e).join(',');
  const FILE_HINT = '图片(jpg/png/gif/webp/bmp)、PDF、Word、Excel、Markdown、MP3/WAV、MP4/AVI';

  function fileExt(name) {
    const m = /\.([^.]+)$/.exec(name || '');
    return m ? m[1].toLowerCase() : '';
  }
  function fileMime(file) {
    return file.type || (FILE_TYPES[fileExt(file.name)] || [])[0] || 'application/octet-stream';
  }
  function fileKind(name) {
    const t = FILE_TYPES[fileExt(name)];
    return t ? t[1] : null;
  }
  function checkFileType(label, name) {
    if (!FILE_TYPES[fileExt(name)]) throw new Error(`「${label}」不支持该文件格式：${name}。允许：${FILE_HINT}`);
  }

  function base64ToBytes(base64) {
    const s = atob(base64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function base64ToBlob(base64, type) {
    return new Blob([base64ToBytes(base64)], { type: type || 'application/octet-stream' });
  }

  /** 预览弹窗：图片/PDF/音频/视频用 blob URL 交给浏览器原生渲染，Markdown 按纯文本转义展示 */
  let previewUrl = null;
  function openPreview(file) {
    const { esc } = App.UI;
    const kind = fileKind(file.name);
    if (!kind) return downloadFile(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(base64ToBlob(file.data, fileMime(file)));
    let body;
    if (kind === 'image') body = `<img class="file-preview-img" src="${previewUrl}" alt="${esc(file.name)}">`;
    else if (kind === 'pdf') body = `<iframe class="file-preview-frame" src="${previewUrl}" title="${esc(file.name)}"></iframe>`;
    else if (kind === 'audio') body = `<audio class="file-preview-audio" controls src="${previewUrl}"></audio>`;
    else if (kind === 'video') body = `<video class="file-preview-video" controls src="${previewUrl}"></video>`;
    else body = `<pre class="file-preview-text">${esc(new TextDecoder().decode(base64ToBytes(file.data)))}</pre>`;
    App.UI.modal({
      title: `预览：${file.name}`, body, wide: true, okText: '下载', cancelText: '关闭',
      onOk: () => { downloadFile(file); return false; },
    });
  }
  function downloadFile(file) {
    App.UI.download(file.name, base64ToBlob(file.data, fileMime(file)));
  }

  /**
   * 按字段定义清洗并校验表单值，返回只包含已定义字段的对象。
   * skip 里的字段（公式字段、汇总目标）不读用户输入，稍后由 App.Model 计算。
   */
  function validate(fields, input, skip) {
    const out = {};
    for (const f of fields) {
      if (skip && skip.has(f.field_key)) continue;
      let v = input[f.field_key];
      if (f.type === 'switch') { out[f.field_key] = !!v; continue; }
      if (f.type === 'file') {
        // 文件字段：input 传入 { name, size, data } 或保持原值
        if (v && typeof v === 'object' && v.name && v.data) {
          // 新上传的文件：再校验一次白名单，防止绕过 accept 属性
          checkFileType(f.label, v.name);
          out[f.field_key] = { name: v.name, size: v.size, type: v.type, data: v.data };
        } else if (v && typeof v === 'object' && v.name) {
          out[f.field_key] = v; // 保留原文件
        } else {
          if (f.required) throw new Error(`请上传「${f.label}」`);
          out[f.field_key] = null;
        }
        continue;
      }
      if (typeof v === 'string') v = v.trim();
      const empty = v === undefined || v === null || v === '';
      if (empty) {
        if (f.required) throw new Error(`请${f.type === 'reference' || f.type === 'select' ? '选择' : '填写'}「${f.label}」`);
        out[f.field_key] = f.type === 'number' || f.type === 'reference' ? null : '';
        continue;
      }
      if (f.type === 'number') {
        const n = Number(v);
        if (!Number.isFinite(n)) throw new Error(`「${f.label}」必须是数字`);
        v = n;
      }
      // 关联字段存目标记录的 id
      if (f.type === 'reference') {
        const n = Number(v);
        if (!Number.isInteger(n) || n <= 0) throw new Error(`「${f.label}」的值无效`);
        v = n;
      }
      if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`「${f.label}」日期格式应为 YYYY-MM-DD`);
      if (f.type === 'select' && !(f.options || []).includes(v)) throw new Error(`「${f.label}」的值不在可选项中`);
      out[f.field_key] = v;
    }
    return out;
  }

  function summary(meta, data) {
    const key = meta.display_field || (meta.fields.find((f) => f.type === 'text') || meta.fields[0] || {}).field_key;
    const v = key ? data[key] : '';
    return v === undefined || v === null || v === '' ? '' : `「${v}」`;
  }

  /**
   * 校验并计算：明细行先算公式，再按汇总规则写回主对象，最后算主对象公式。
   * 保存时总是重算，不信任表单里的只读值。
   * detailsInput: { detail_object_key: [rowInput, ...] }
   */
  function prepare(meta, input, detailsInput) {
    const data = validate(meta.fields, input, App.Model.computedKeys(meta));
    const details = {};
    for (const d of meta.details || []) {
      const skip = App.Model.computedKeys(d);
      const rows = detailsInput[d.object_key] || [];
      if (rows.length < (d.min_rows || 0)) {
        throw new Error(d.min_rows === 1 ? `请至少添加一条${d.object_name}` : `请至少添加 ${d.min_rows} 条${d.object_name}`);
      }
      details[d.object_key] = rows.map((row, i) => {
        let v;
        try {
          v = validate(d.fields, row, skip);
        } catch (err) {
          throw new Error(`${d.object_name}第 ${i + 1} 行：${err.message}`);
        }
        App.Model.computeFormulas(d.fields, v);
        return v;
      });
    }
    App.Model.applyRules(meta, data, details);
    App.Model.computeFormulas(meta.fields, data);
    return { data, details };
  }

  function detailCountText(details) {
    const n = Object.values(details).reduce((s, rows) => s + rows.length, 0);
    return n ? `（含 ${n} 条明细）` : '';
  }

  async function insertDetails(meta, parentId, details, userId) {
    for (const d of meta.details || []) {
      for (const row of details[d.object_key] || []) {
        await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,parent_id,creator) VALUES(?,?,?,?)',
          [d.object_key, JSON.stringify(row), parentId, userId]);
      }
    }
  }

  async function loadDetails(meta, parentId) {
    const out = {};
    for (const d of meta.details || []) {
      const rows = await App.DB.all('SELECT * FROM sys_object_data WHERE object_key=? AND parent_id=? ORDER BY id', [d.object_key, parentId]);
      out[d.object_key] = rows.map((r) => safeParse(r.data_json));
    }
    return out;
  }

  async function create(meta, input, detailsInput = {}) {
    const { data, details } = prepare(meta, input, detailsInput);
    const u = App.Auth.current();
    return App.DB.tx(async () => {
      const r = await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,creator) VALUES(?,?,?)',
        [meta.object_key, JSON.stringify(data), u ? u.id : null]);
      await insertDetails(meta, r.lastId, details, u ? u.id : null);
      await App.Log.add('create', { objectKey: meta.object_key, recordId: r.lastId,
        content: `新增${meta.object_name}${summary(meta, data)}${detailCountText(details)}`, diff: App.Log.diff({}, data) });
      return r.lastId;
    });
  }

  async function update(meta, id, input, detailsInput = {}) {
    const old = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [id, meta.object_key]);
    if (!old) throw new Error('记录不存在或已被删除');
    const oldData = safeParse(old.data_json);
    const { data: fresh, details } = prepare(meta, input, detailsInput);
    // 保留元数据里已删除字段的旧值，避免改字段配置后编辑一次就丢历史数据
    const data = { ...oldData, ...fresh };
    const d = App.Log.diff(oldData, data);
    const hasDetails = (meta.details || []).length > 0;
    const detailsChanged = hasDetails && JSON.stringify(await loadDetails(meta, id)) !== JSON.stringify(details);
    if (!Object.keys(d).length && !detailsChanged) return false;
    const u = App.Auth.current();
    await App.DB.tx(async () => {
      await App.DB.run('UPDATE sys_object_data SET data_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [JSON.stringify(data), id]);
      if (detailsChanged) {
        // 明细整体替换：删除旧行后按表单顺序重新插入
        for (const dm of meta.details) {
          await App.DB.run('DELETE FROM sys_object_data WHERE object_key=? AND parent_id=?', [dm.object_key, id]);
        }
        await insertDetails(meta, id, details, u ? u.id : null);
      }
      const parts = [];
      if (Object.keys(d).length) parts.push(`${Object.keys(d).length} 个字段变化`);
      if (detailsChanged) parts.push(`明细已更新${detailCountText(details)}`);
      await App.Log.add('update', { objectKey: meta.object_key, recordId: Number(id),
        content: `修改${meta.object_name}${summary(meta, data)}，${parts.join('，')}`, diff: d });
    });
    return true;
  }

  async function removeMany(meta, ids) {
    if (!ids.length) return 0;
    await App.DB.tx(async () => {
      for (const id of ids) {
        const old = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [id, meta.object_key]);
        if (!old) continue;
        const oldData = safeParse(old.data_json);
        // 级联删除明细
        for (const d of meta.details || []) {
          await App.DB.run('DELETE FROM sys_object_data WHERE object_key=? AND parent_id=?', [d.object_key, id]);
        }
        await App.DB.run('DELETE FROM sys_object_data WHERE id=?', [id]);
        await App.Log.add('delete', { objectKey: meta.object_key, recordId: Number(id),
          content: `删除${meta.object_name}${summary(meta, oldData)}`, diff: App.Log.diff(oldData, {}) });
      }
    });
    return ids.length;
  }

  /* ---------- 关联对象 ---------- */
  /**
   * 加载字段里引用到的关联对象记录。
   * 返回 { records: {key: [record]}, byId: {key: {id: data}}, label: {key: 显示字段} }
   */
  async function loadRefs(fieldLists) {
    const keys = new Set();
    fieldLists.forEach((fields) => fields.forEach((f) => { if (f.type === 'reference' && f.ref_object) keys.add(f.ref_object); }));
    const refs = { records: {}, byId: {}, label: {} };
    for (const key of keys) {
      const m = await App.DB.get('SELECT display_field, field_json FROM sys_object_meta WHERE object_key=?', [key]);
      const fields = m ? safeParse(m.field_json) : [];
      refs.label[key] = (m && m.display_field) || ((Array.isArray(fields) ? fields : []).find((f) => f.type === 'text') || {}).field_key || '';
      const records = await listRecords(key);
      refs.records[key] = records;
      refs.byId[key] = {};
      records.forEach((r) => { refs.byId[key][r.id] = r.data; });
    }
    return refs;
  }

  function refLabelField(f, refs) {
    return f.ref_display_field || (refs && refs.label[f.ref_object]) || '';
  }

  /* ---------- 展示与表单 ---------- */
  /** 纯文本展示值：搜索、过滤、CSV 都用它，不能夹带 HTML */
  function display(f, v, refs) {
    if (f.type === 'switch') return v ? '是' : '否';
    if (f.type === 'file') return v && v.name ? v.name : '';
    if (v === undefined || v === null) return '';
    if (f.type === 'reference') {
      const item = refs && refs.byId[f.ref_object] && refs.byId[f.ref_object][v];
      if (!item) return v === '' ? '' : `#${v}`;
      const lf = refLabelField(f, refs);
      return lf && item[lf] !== undefined && item[lf] !== '' ? String(item[lf]) : `#${v}`;
    }
    return String(v);
  }

  function fmtSize(n) {
    if (!n) return '';
    return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`;
  }

  /** 列表单元格 HTML：所有值都转义；附件字段渲染成可预览/可下载的链接 */
  function cellHtml(f, v, recordId, refs) {
    const { esc } = App.UI;
    if (f.type !== 'file') {
      const t = display(f, v, refs);
      return `<td class="cell-ellipsis" title="${esc(t)}">${esc(t)}</td>`;
    }
    if (!v || !v.name) return '<td></td>';
    const act = fileKind(v.name) ? 'preview' : 'download';
    return `<td class="cell-ellipsis" title="${esc(v.name)}">
      <button class="link" data-file-act="${act}" data-file-id="${recordId}" data-file-key="${esc(f.field_key)}">${esc(v.name)}</button>
      <span class="muted">${esc(fmtSize(v.size))}</span></td>`;
  }

  /** 表单控件；computed 为 true 时只读（公式字段、汇总目标） */
  function control(f, v, refs, computed) {
    const { esc } = App.UI;
    const name = `name="${esc(f.field_key)}"`;
    const ro = f.readonly || computed;
    const req = f.required && !ro ? 'required' : '';
    const readonlyAttr = ro ? 'readonly tabindex="-1"' : '';
    switch (f.type) {
      case 'number': return `<input class="input ${ro ? 'input-computed' : ''}" type="number" step="any" ${name} value="${esc(v ?? '')}" ${req} ${readonlyAttr}>`;
      case 'date': return `<input class="input" type="date" ${name} value="${esc(v || '')}" ${req} ${readonlyAttr}>`;
      case 'textarea': return `<textarea class="input" rows="3" ${name} ${req} ${readonlyAttr}>${esc(v || '')}</textarea>`;
      case 'switch': return `<input type="checkbox" ${name} ${v ? 'checked' : ''} ${ro ? 'disabled' : ''}>`;
      case 'select': return `<select class="input" ${name} ${ro ? 'disabled' : ''}><option value="">请选择</option>
        ${(f.options || []).map((o) => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      case 'reference': {
        const records = (refs && refs.records[f.ref_object]) || [];
        const lf = refLabelField(f, refs);
        return `<select class="input" ${name} data-ref="1" ${ro ? 'disabled' : ''}><option value="">请选择</option>
          ${records.map((r) => `<option value="${r.id}" ${Number(v) === r.id ? 'selected' : ''}>${esc((lf && r.data[lf]) || `#${r.id}`)}</option>`).join('')}</select>`;
      }
      case 'file': {
        const maxSize = f.maxSize || 5;
        const current = v && v.name ? `<div class="file-hint">当前文件：${esc(v.name)} ${esc(fmtSize(v.size))}</div>` : '';
        return `<input class="input" type="file" ${name} data-label="${esc(f.label)}" data-max-size="${maxSize}" accept="${FILE_ACCEPT}" ${ro ? 'disabled' : ''}>
          <div class="file-hint">支持${FILE_HINT}，最大 ${maxSize} MB</div>${current}`;
      }
      default: return `<input class="input" type="text" ${name} value="${esc(v ?? '')}" ${req} ${readonlyAttr}>`;
    }
  }

  function readFileInput(i) {
    const file = i.files[0];
    checkFileType(i.dataset.label || i.name, file.name);
    const maxSize = Number(i.dataset.maxSize || 5) * 1024 * 1024;
    if (file.size > maxSize) throw new Error(`文件「${file.name}」超过最大限制 ${(maxSize / 1024 / 1024).toFixed(0)} MB`);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, size: file.size, type: fileMime(file), data: reader.result.split(',')[1] });
      reader.onerror = () => reject(new Error('文件读取失败'));
      reader.readAsDataURL(file);
    });
  }

  /** 读取一组控件的原始值（不含文件） */
  function readInputs(scope) {
    const out = {};
    scope.querySelectorAll('[name]').forEach((i) => {
      if (i.type === 'file') return;
      out[i.name] = i.type === 'checkbox' ? i.checked : i.value;
    });
    return out;
  }

  /** 明细行是否整行留空（忽略只读计算字段），留空行保存时跳过 */
  function isBlankRow(tr) {
    return [...tr.querySelectorAll('[name]')].every((i) => i.readOnly || i.disabled
      || (i.type === 'checkbox' ? !i.checked : String(i.value).trim() === ''));
  }

  function detailRowHtml(d, data, refs) {
    const skip = App.Model.computedKeys(d);
    return `<tr>${d.fields.map((f) => `<td>${control(f, data[f.field_key], refs, skip.has(f.field_key))}</td>`).join('')}
      <td><button type="button" class="link link-danger" data-act="del-row">删除</button></td></tr>`;
  }

  /** 把计算结果写回只读控件 */
  function writeComputed(scope, fields, values, keys) {
    fields.forEach((f) => {
      if (!keys.has(f.field_key)) return;
      const input = scope.querySelector(`[name="${f.field_key}"]`);
      if (input) input.value = values[f.field_key] ?? '';
    });
  }

  /** 表单实时计算：明细公式 → 汇总规则 → 主对象公式 */
  function recompute(el, meta) {
    const details = {};
    for (const d of meta.details || []) {
      const keys = App.Model.computedKeys(d);
      details[d.object_key] = [];
      el.querySelectorAll(`[data-detail="${d.object_key}"] tr`).forEach((tr) => {
        const row = readInputs(tr);
        try { App.Model.computeFormulas(d.fields, row); } catch (e) { /* 保存时再报错 */ }
        writeComputed(tr, d.fields, row, keys);
        if (!isBlankRow(tr)) details[d.object_key].push(row);
      });
    }
    const form = el.querySelector('.form');
    const main = readInputs(form);
    App.Model.applyRules(meta, main, details);
    try { App.Model.computeFormulas(meta.fields, main); } catch (e) { /* 保存时再报错 */ }
    writeComputed(form, meta.fields, main, App.Model.computedKeys(meta));
  }

  /** 关联字段的“带出”：把选中记录的字段值填到同一行（或主表单）的目标字段 */
  function applyCascade(sel, f, refs) {
    const item = refs.byId[f.ref_object] && refs.byId[f.ref_object][sel.value];
    if (!item) return;
    const scope = sel.closest('tr') || sel.closest('.form');
    Object.entries(f.cascade_fields || {}).forEach(([src, tgt]) => {
      const target = scope.querySelector(`[name="${tgt}"]`);
      if (target && item[src] !== undefined && item[src] !== null) target.value = item[src];
    });
  }

  async function openForm(meta, record, onSaved) {
    const { esc } = App.UI;
    const data = record ? record.data : {};
    const detailMetas = meta.details || [];
    const refs = await loadRefs([meta.fields, ...detailMetas.map((d) => d.fields)]);
    const existing = record ? await loadDetails(meta, record.id) : {};
    const mainComputed = App.Model.computedKeys(meta);

    const formHtml = `<div class="form">${meta.fields.map((f) => {
      const computed = mainComputed.has(f.field_key);
      const ctl = control(f, data[f.field_key], refs, computed);
      // 字段名和提示包在同一个 span 里，避免 label 的纵向 flex 布局把提示挤到下一行
      const label = `<span>${esc(f.label)}${f.required && !computed ? ' *' : ''}${computed ? ' <small class="muted">（自动计算）</small>' : ''}</span>`;
      return f.type === 'switch' ? `<label class="check">${ctl} ${label}</label>` : `<label>${label}${ctl}</label>`;
    }).join('')}</div>`;

    const detailHtml = detailMetas.map((d) => `
      <div class="detail-section">
        <h3>${esc(d.object_name)}</h3>
        <div class="table-wrap"><table class="table detail-table">
          <thead><tr>${d.fields.map((f) => `<th>${esc(f.label)}${f.required ? ' *' : ''}</th>`).join('')}<th style="width:80px">操作</th></tr></thead>
          <tbody class="detail-tbody" data-detail="${esc(d.object_key)}">${(existing[d.object_key] || []).map((row) => detailRowHtml(d, row, refs)).join('')}</tbody>
        </table></div>
        <button type="button" class="btn btn-sm" data-add-detail="${esc(d.object_key)}">+ 添加${esc(d.object_name)}</button>
      </div>`).join('');

    const fieldOf = (input) => {
      const tbody = input.closest('[data-detail]');
      const fields = tbody ? (detailMetas.find((d) => d.object_key === tbody.dataset.detail) || {}).fields || [] : meta.fields;
      return fields.find((f) => f.field_key === input.name);
    };

    App.UI.modal({
      title: `${record ? '编辑' : '新增'}${meta.object_name}`,
      body: formHtml + detailHtml,
      wide: true,
      onInit: (el) => {
        // 新增时每个明细先给一行空白行
        if (!record) detailMetas.forEach((d) => el.querySelector(`[data-detail="${d.object_key}"]`).insertAdjacentHTML('beforeend', detailRowHtml(d, {}, refs)));
        el.addEventListener('click', (e) => {
          const key = e.target.dataset.addDetail;
          if (key) {
            const d = detailMetas.find((x) => x.object_key === key);
            el.querySelector(`[data-detail="${key}"]`).insertAdjacentHTML('beforeend', detailRowHtml(d, {}, refs));
          }
          if (e.target.dataset.act === 'del-row') {
            e.target.closest('tr').remove();
            recompute(el, meta);
          }
        });
        el.addEventListener('change', (e) => {
          if (e.target.dataset.ref) {
            const f = fieldOf(e.target);
            if (f) applyCascade(e.target, f, refs);
          }
          recompute(el, meta);
        });
        el.addEventListener('input', () => recompute(el, meta));
        recompute(el, meta);
      },
      onOk: async (el) => {
        const form = el.querySelector('.form');
        const input = readInputs(form);
        for (const i of form.querySelectorAll('input[type="file"]')) {
          if (i.files.length) input[i.name] = await readFileInput(i);
          else if (data[i.name]) input[i.name] = data[i.name]; // 编辑时保留原文件
        }
        const detailsInput = {};
        for (const d of detailMetas) {
          detailsInput[d.object_key] = [...el.querySelectorAll(`[data-detail="${d.object_key}"] tr`)]
            .filter((tr) => !isBlankRow(tr)).map(readInputs);
        }
        if (record) {
          const changed = await update(meta, record.id, input, detailsInput);
          App.UI.toast(changed ? '已保存' : '没有修改', changed ? 'success' : 'info');
        } else {
          await create(meta, input, detailsInput);
          App.UI.toast('已新增', 'success');
        }
        await onSaved();
      },
    });
  }

  async function openDetailView(meta, record) {
    const { esc } = App.UI;
    const detailMetas = meta.details || [];
    const details = await loadDetails(meta, record.id);
    const refs = await loadRefs([meta.fields, ...detailMetas.map((d) => d.fields)]);

    const mainFields = meta.fields.map((f) => `<div class="detail-field"><label>${esc(f.label)}：</label>
      <span>${esc(display(f, record.data[f.field_key], refs))}</span></div>`).join('');

    const detailHtml = detailMetas.map((d) => {
      const rows = details[d.object_key] || [];
      return `<h3>${esc(d.object_name)}（${rows.length} 条）</h3>` + (rows.length ? `
        <div class="table-wrap"><table class="table">
          <thead><tr>${d.fields.map((f) => `<th>${esc(f.label)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((row) => `<tr>${d.fields.map((f) => `<td>${esc(display(f, row[f.field_key], refs))}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>` : `<p class="hint">暂无${esc(d.object_name)}</p>`);
    }).join('');

    App.UI.modal({
      title: `查看${meta.object_name}`,
      body: `<div class="detail-view">${mainFields}</div>${detailHtml}`,
      wide: true,
      okText: '关闭',
      cancelText: false,
    });
  }

  function toCsv(fields, records, refs) {
    const cell = (s) => {
      const t = String(s ?? '');
      // 以 = + - @ 开头的值在 Excel 中会被当公式执行，前置单引号
      const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
      return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const head = ['ID', ...fields.map((f) => f.label), '创建时间'].map(cell).join(',');
    const lines = records.map((r) => [r.id, ...fields.map((f) => display(f, r.data[f.field_key], refs)), App.UI.fmtTime(r.created_at)].map(cell).join(','));
    return '﻿' + [head, ...lines].join('\r\n');
  }

  /* ---------- 页面 ---------- */
  async function renderPage(container, objectKey) {
    const { esc } = App.UI;
    const meta = await App.Meta.get(objectKey);
    if (!meta) {
      container.innerHTML = `<div class="empty-page">对象「${esc(objectKey)}」不存在，请到“对象模型管理”中创建，或检查菜单标识。</div>`;
      return;
    }
    if (meta.object_type === 'detail') {
      const p = meta.parent;
      container.innerHTML = `<div class="empty-page">「${esc(meta.object_name)}」是明细对象，请在${p ? `「${esc(p.object_name)}」` : '所属主对象'}的新增/编辑表单里维护。
        ${p ? `<p><button class="btn btn-primary" data-goto="${esc(p.object_key)}">前往${esc(p.object_name)}</button></p>` : ''}</div>`;
      const btn = container.querySelector('[data-goto]');
      if (btn) btn.addEventListener('click', () => App.Main.navigate(btn.dataset.goto));
      return;
    }
    if (!meta.enable) {
      container.innerHTML = `<div class="empty-page">对象「${esc(meta.object_name)}」已停用。</div>`;
      return;
    }
    const cols = meta.fields.filter((f) => f.show_table);
    const filterable = meta.fields.filter((f) => f.type === 'select' || f.type === 'switch');
    const state = { page: 1, size: 20, keyword: '', filters: {}, selected: new Set() };
    let all = [];
    let view = [];
    let refs = { records: {}, byId: {}, label: {} };
    const hasDetails = (meta.details || []).length > 0;

    container.innerHTML = `
      <div class="page-header"><h2>${esc(meta.object_name)}</h2>
        <div>
          <button class="btn" data-act="export">导出 CSV</button>
          <button class="btn btn-danger" data-act="batch-del">批量删除</button>
          <button class="btn btn-primary" data-act="add">新增</button>
        </div></div>
      ${meta.description ? `<p class="hint">${esc(meta.description)}</p>` : ''}
      <div class="toolbar">
        <input class="input" data-role="keyword" placeholder="关键字搜索（全部文本字段）">
        ${filterable.map((f) => `<select class="input" data-filter="${esc(f.field_key)}"><option value="">${esc(f.label)}：全部</option>
          ${(f.type === 'switch' ? ['是', '否'] : f.options || []).map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join('')}</select>`).join('')}
        <button class="btn btn-primary" data-act="search">查询</button>
        <button class="btn" data-act="reset">重置</button>
      </div>
      <div class="table-wrap"><table class="table"><thead><tr>
        <th class="col-check"><input type="checkbox" data-act="check-all"></th>
        ${cols.map((f) => `<th ${f.width ? `style="width:${Number(f.width)}px"` : ''}>${esc(f.label)}</th>`).join('')}
        <th>更新时间</th><th>操作</th>
      </tr></thead><tbody></tbody></table></div>
      <div class="pager"></div>`;

    const tbody = container.querySelector('tbody');
    const pager = container.querySelector('.pager');
    const checkAll = container.querySelector('[data-act="check-all"]');

    function applyFilter() {
      const kw = state.keyword.toLowerCase();
      view = all.filter((r) => {
        for (const [k, v] of Object.entries(state.filters)) {
          if (!v) continue;
          const f = meta.fields.find((x) => x.field_key === k);
          if (display(f, r.data[k], refs) !== v) return false;
        }
        if (!kw) return true;
        return meta.fields.some((f) => display(f, r.data[f.field_key], refs).toLowerCase().includes(kw));
      });
    }

    function draw() {
      const pages = Math.max(1, Math.ceil(view.length / state.size));
      if (state.page > pages) state.page = pages;
      const pageRows = view.slice((state.page - 1) * state.size, state.page * state.size);
      tbody.innerHTML = pageRows.length
        ? pageRows.map((r) => `<tr>
            <td class="col-check"><input type="checkbox" data-check="${r.id}" ${state.selected.has(r.id) ? 'checked' : ''}></td>
            ${cols.map((f) => cellHtml(f, r.data[f.field_key], r.id, refs)).join('')}
            <td class="nowrap">${esc(App.UI.fmtTime(r.updated_at))}</td>
            <td class="table-actions">
              ${hasDetails ? `<button class="link" data-view="${r.id}">查看</button>` : ''}
              <button class="link" data-edit="${r.id}">编辑</button>
              <button class="link link-danger" data-del="${r.id}">删除</button>
            </td>
          </tr>`).join('')
        : `<tr><td colspan="${cols.length + 3}" class="empty">暂无数据</td></tr>`;
      checkAll.checked = pageRows.length > 0 && pageRows.every((r) => state.selected.has(r.id));

      // 优化分页显示
      const start = view.length === 0 ? 0 : (state.page - 1) * state.size + 1;
      const end = Math.min(state.page * state.size, view.length);
      pager.innerHTML = `
        <div class="pagination-info">
          <span>当前显示 ${start}-${end} 条 / 共 ${view.length} 条</span>
          ${state.selected.size ? `<span class="selected-info">已选 ${state.selected.size} 条</span>` : ''}
        </div>
        <div class="pagination-controls">
          <select class="input input-sm" data-act="change-size">
            <option value="10" ${state.size === 10 ? 'selected' : ''}>10 条/页</option>
            <option value="20" ${state.size === 20 ? 'selected' : ''}>20 条/页</option>
            <option value="50" ${state.size === 50 ? 'selected' : ''}>50 条/页</option>
          </select>
          <button class="btn btn-sm" data-page="${state.page - 1}" ${state.page <= 1 ? 'disabled' : ''}>上一页</button>
          <span class="page-number">${state.page} / ${pages}</span>
          <button class="btn btn-sm" data-page="${state.page + 1}" ${state.page >= pages ? 'disabled' : ''}>下一页</button>
          <span style="margin:0 4px;">跳转</span>
          <input type="number" class="input input-sm page-jump" min="1" max="${pages}" placeholder="${state.page}" style="width:60px;">
          <button class="btn btn-sm" data-act="jump-page">确定</button>
        </div>`;
    }

    async function load() {
      all = await listRecords(objectKey);
      refs = await loadRefs([meta.fields]);
      const ids = new Set(all.map((r) => r.id));
      state.selected.forEach((id) => { if (!ids.has(id)) state.selected.delete(id); });
      applyFilter();
      draw();
    }

    function readToolbar() {
      state.keyword = container.querySelector('[data-role="keyword"]').value.trim();
      state.filters = {};
      container.querySelectorAll('[data-filter]').forEach((s) => (state.filters[s.dataset.filter] = s.value));
    }

    container.querySelector('[data-role="keyword"]').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { readToolbar(); state.page = 1; applyFilter(); draw(); }
    });

    container.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.check) {
        const id = Number(t.dataset.check);
        t.checked ? state.selected.add(id) : state.selected.delete(id);
        draw();
      }
      // 每页条数：必须用 change 事件，放在 click 里会在点开下拉时就重绘分页栏，导致无法选择
      if (t.dataset.act === 'change-size') {
        state.size = Number(t.value) || 20;
        state.page = 1;
        draw();
        return;
      }
      if (t.dataset.act === 'check-all') {
        tbody.querySelectorAll('[data-check]').forEach((c) => {
          const id = Number(c.dataset.check);
          t.checked ? state.selected.add(id) : state.selected.delete(id);
        });
        draw();
      }
    });

    container.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (t.dataset.fileAct) {
          const record = all.find((r) => r.id === Number(t.dataset.fileId));
          const file = record && record.data[t.dataset.fileKey];
          if (!file || !file.data) { App.UI.toast('文件数据不存在', 'error'); return; }
          if (t.dataset.fileAct === 'preview') openPreview(file);
          else downloadFile(file);
          return;
        }
        if (t.dataset.act === 'add') openForm(meta, null, load);
        if (t.dataset.view) {
          const record = all.find((r) => r.id === Number(t.dataset.view));
          if (record) await openDetailView(meta, record);
        }
        if (t.dataset.act === 'search') { readToolbar(); state.page = 1; applyFilter(); draw(); }
        if (t.dataset.act === 'reset') {
          container.querySelectorAll('.toolbar input, .toolbar select').forEach((el) => (el.value = ''));
          readToolbar(); state.page = 1; applyFilter(); draw();
        }
        if (t.dataset.page) { state.page = Number(t.dataset.page); draw(); }
        if (t.dataset.act === 'jump-page') {
          const input = container.querySelector('.page-jump');
          const page = Number(input.value);
          const pages = Math.max(1, Math.ceil(view.length / state.size));
          if (page >= 1 && page <= pages) {
            state.page = page;
            draw();
          } else {
            App.UI.toast(`请输入 1-${pages} 之间的页码`, 'error');
          }
        }
        if (t.dataset.edit) openForm(meta, all.find((r) => r.id === Number(t.dataset.edit)), load);
        if (t.dataset.del) {
          const r = all.find((x) => x.id === Number(t.dataset.del));
          if (await App.UI.confirm(`确定删除这条${meta.object_name}${summary(meta, r.data)}？`)) {
            await removeMany(meta, [r.id]);
            App.UI.toast('已删除', 'success');
            await load();
          }
        }
        if (t.dataset.act === 'batch-del') {
          const ids = [...state.selected];
          if (!ids.length) { App.UI.toast('请先勾选要删除的记录', 'info'); return; }
          if (await App.UI.confirm(`确定删除选中的 ${ids.length} 条${meta.object_name}？此操作不可撤销。`)) {
            await removeMany(meta, ids);
            state.selected.clear();
            App.UI.toast(`已删除 ${ids.length} 条`, 'success');
            await load();
          }
        }
        if (t.dataset.act === 'export') {
          App.UI.download(`${meta.object_name}_${new Date().toISOString().slice(0, 10)}.csv`, toCsv(meta.fields, view, refs), 'text/csv;charset=utf-8');
          await App.Log.add('export', { objectKey, content: `导出${meta.object_name} CSV（${view.length} 条）` });
        }
      } catch (err) {
        App.UI.toast(err.message, 'error');
      }
    });

    await load();
  }

  App.Crud = { listRecords, validate, create, update, removeMany, toCsv, renderPage };
})();
