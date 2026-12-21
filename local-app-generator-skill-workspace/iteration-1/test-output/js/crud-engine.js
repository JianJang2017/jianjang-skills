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

  /** 按字段定义清洗并校验表单值，返回只包含已定义字段的对象 */
  function validate(fields, input) {
    const out = {};
    for (const f of fields) {
      let v = input[f.field_key];
      if (f.type === 'switch') { out[f.field_key] = !!v; continue; }
      if (f.type === 'file') {
        // 文件字段：input 传入 { name, size, data } 或保持原值
        if (v && typeof v === 'object' && v.name && v.data) {
          // 新上传的文件：再校验一次白名单，防止绕过 accept 属性
          checkFileType(f.label, v.name);
          out[f.field_key] = { name: v.name, size: v.size, type: v.type, data: v.data };
        } else if (v && typeof v === 'object' && v.name) {
          // 保留原文件
          out[f.field_key] = v;
        } else {
          // 清空或无文件
          if (f.required) throw new Error(`请上传「${f.label}」`);
          out[f.field_key] = null;
        }
        continue;
      }
      if (typeof v === 'string') v = v.trim();
      const empty = v === undefined || v === null || v === '';
      if (empty) {
        if (f.required) throw new Error(`请填写「${f.label}」`);
        out[f.field_key] = f.type === 'number' ? null : '';
        continue;
      }
      if (f.type === 'number') {
        const n = Number(v);
        if (!Number.isFinite(n)) throw new Error(`「${f.label}」必须是数字`);
        v = n;
      }
      if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`「${f.label}」日期格式应为 YYYY-MM-DD`);
      if (f.type === 'select' && !(f.options || []).includes(v)) throw new Error(`「${f.label}」的值不在可选项中`);
      out[f.field_key] = v;
    }
    return out;
  }

  function summary(meta, data) {
    const first = meta.fields.find((f) => f.type === 'text') || meta.fields[0];
    const v = first ? data[first.field_key] : '';
    return v === undefined || v === null || v === '' ? '' : `「${v}」`;
  }

  async function create(meta, input) {
    const data = validate(meta.fields, input);
    const u = App.Auth.current();
    return App.DB.tx(async () => {
      const r = await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,creator) VALUES(?,?,?)',
        [meta.object_key, JSON.stringify(data), u ? u.id : null]);
      await App.Log.add('create', { objectKey: meta.object_key, recordId: r.lastId,
        content: `新增${meta.object_name}${summary(meta, data)}`, diff: App.Log.diff({}, data) });
      return r.lastId;
    });
  }

  async function createWithDetails(meta, input, detailRows) {
    const data = validate(meta.fields, input);
    const u = App.Auth.current();
    return App.DB.tx(async () => {
      const r = await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,creator) VALUES(?,?,?)',
        [meta.object_key, JSON.stringify(data), u ? u.id : null]);
      const parentId = r.lastId;

      // 保存明细
      if (meta.subModel && detailRows && detailRows.length > 0) {
        for (const detailData of detailRows) {
          const validated = validate(meta.subModel.fields, detailData);
          await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,parent_id,creator) VALUES(?,?,?,?)',
            [meta.object_key + '_detail', JSON.stringify(validated), parentId, u ? u.id : null]);
        }
      }

      await App.Log.add('create', { objectKey: meta.object_key, recordId: parentId,
        content: `新增${meta.object_name}${summary(meta, data)}（含 ${detailRows.length} 条明细）`, diff: App.Log.diff({}, data) });
      return parentId;
    });
  }

  async function update(meta, id, input) {
    const old = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [id, meta.object_key]);
    if (!old) throw new Error('记录不存在或已被删除');
    const oldData = safeParse(old.data_json);
    // 保留元数据里已删除字段的旧值，避免改字段配置后编辑一次就丢历史数据
    const data = { ...oldData, ...validate(meta.fields, input) };
    const d = App.Log.diff(oldData, data);
    if (!Object.keys(d).length) return false;
    await App.DB.tx(async () => {
      await App.DB.run('UPDATE sys_object_data SET data_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [JSON.stringify(data), id]);
      await App.Log.add('update', { objectKey: meta.object_key, recordId: Number(id),
        content: `修改${meta.object_name}${summary(meta, data)}，${Object.keys(d).length} 个字段变化`, diff: d });
    });
    return true;
  }

  async function updateWithDetails(meta, id, input, detailRows) {
    const old = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [id, meta.object_key]);
    if (!old) throw new Error('记录不存在或已被删除');
    const oldData = safeParse(old.data_json);
    const data = { ...oldData, ...validate(meta.fields, input) };
    const d = App.Log.diff(oldData, data);
    const u = App.Auth.current();

    await App.DB.tx(async () => {
      await App.DB.run('UPDATE sys_object_data SET data_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [JSON.stringify(data), id]);

      // 删除旧明细，重新插入
      if (meta.subModel) {
        await App.DB.run('DELETE FROM sys_object_data WHERE object_key=? AND parent_id=?', [meta.object_key + '_detail', id]);
        for (const detailData of detailRows) {
          const validated = validate(meta.subModel.fields, detailData);
          await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,parent_id,creator) VALUES(?,?,?,?)',
            [meta.object_key + '_detail', JSON.stringify(validated), id, u ? u.id : null]);
        }
      }

      await App.Log.add('update', { objectKey: meta.object_key, recordId: Number(id),
        content: `修改${meta.object_name}${summary(meta, data)}（含 ${detailRows.length} 条明细）`, diff: d });
    });
    return true;
  }
    await App.DB.tx(async () => {
      await App.DB.run('UPDATE sys_object_data SET data_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [JSON.stringify(data), id]);
      await App.Log.add('update', { objectKey: meta.object_key, recordId: Number(id),
        content: `修改${meta.object_name}${summary(meta, data)}，${Object.keys(d).length} 个字段变化`, diff: d });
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
        await App.DB.run('DELETE FROM sys_object_data WHERE id=?', [id]);
        await App.Log.add('delete', { objectKey: meta.object_key, recordId: Number(id),
          content: `删除${meta.object_name}${summary(meta, oldData)}`, diff: App.Log.diff(oldData, {}) });
      }
    });
    return ids.length;
  }

  /* ---------- 展示与表单 ---------- */
  function display(f, v) {
    if (f.type === 'switch') return v ? '是' : '否';
    // 返回纯文本：搜索、过滤、CSV 都用它，不能夹带 HTML
    if (f.type === 'file') return v && v.name ? v.name : '';
    if (v === undefined || v === null) return '';
    return String(v);
  }

  function fmtSize(n) {
    if (!n) return '';
    return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`;
  }

  /** 列表单元格 HTML：所有值都转义；附件字段渲染成可预览/可下载的链接 */
  function cellHtml(f, v, recordId) {
    const { esc } = App.UI;
    if (f.type !== 'file') {
      const t = display(f, v);
      return `<td class="cell-ellipsis" title="${esc(t)}">${esc(t)}</td>`;
    }
    if (!v || !v.name) return '<td></td>';
    const act = fileKind(v.name) ? 'preview' : 'download';
    return `<td class="cell-ellipsis" title="${esc(v.name)}">
      <button class="link" data-file-act="${act}" data-file-id="${recordId}" data-file-key="${esc(f.field_key)}">${esc(v.name)}</button>
      <span class="muted">${esc(fmtSize(v.size))}</span></td>`;
  }

  function control(f, v, refData) {
    const { esc } = App.UI;
    const name = `name="${esc(f.field_key)}"`;
    const req = f.required ? 'required' : '';
    const readonlyAttr = f.readonly ? 'readonly' : '';

    switch (f.type) {
      case 'number': return `<input class="input" type="number" step="any" ${name} value="${esc(v ?? '')}" ${req} ${readonlyAttr}>`;
      case 'date': return `<input class="input" type="date" ${name} value="${esc(v || '')}" ${req} ${readonlyAttr}>`;
      case 'textarea': return `<textarea class="input" rows="3" ${name} ${req} ${readonlyAttr}>${esc(v || '')}</textarea>`;
      case 'switch': return `<input type="checkbox" ${name} ${v ? 'checked' : ''} ${f.readonly ? 'disabled' : ''}>`;
      case 'select': return `<select class="input" ${name} ${f.readonly ? 'disabled' : ''}><option value="">请选择</option>
        ${(f.options || []).map((o) => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      case 'reference':
        const options = refData && refData[f.ref_object] ? refData[f.ref_object] : [];
        return `<select class="input" ${name} data-ref-object="${esc(f.ref_object)}" data-ref-field="${esc(f.ref_display_field)}" data-cascade='${JSON.stringify(f.cascade_fields || {})}' ${f.readonly ? 'disabled' : ''}><option value="">请选择</option>
          ${options.map((item) => `<option value="${item.id}" ${item.id == v ? 'selected' : ''} data-item='${JSON.stringify(item.data)}'>${esc(item.data[f.ref_display_field] || '')}</option>`).join('')}</select>`;
      case 'file':
        const maxSize = f.maxSize || 5;
        const current = v && v.name ? `<div class="file-hint">当前文件：${esc(v.name)} ${esc(fmtSize(v.size))}</div>` : '';
        return `<input class="input" type="file" ${name} data-label="${esc(f.label)}" data-max-size="${maxSize}" accept="${FILE_ACCEPT}" ${f.readonly ? 'disabled' : ''}>
          <div class="file-hint">支持${FILE_HINT}，最大 ${maxSize} MB</div>${current}`;
      default: return `<input class="input" type="text" ${name} value="${esc(v ?? '')}" ${req} ${readonlyAttr}>`;
    }
  }

  async function openForm(meta, record, onSaved) {
    const { esc } = App.UI;
    const data = record ? record.data : {};
    currentFormMeta = meta; // 保存当前 meta 供子函数使用

    // 加载关联对象数据（用于 reference 类型字段）
    const refData = {};
    const refObjects = new Set();
    meta.fields.forEach(f => { if (f.type === 'reference' && f.ref_object) refObjects.add(f.ref_object); });
    if (meta.subModel) {
      meta.subModel.fields.forEach(f => { if (f.type === 'reference' && f.ref_object) refObjects.add(f.ref_object); });
    }
    for (const objKey of refObjects) {
      refData[objKey] = await listRecords(objKey);
    }

    // 子模型明细数据
    let details = [];
    if (meta.subModel && record) {
      const rows = await App.DB.all('SELECT * FROM sys_object_data WHERE object_key=? AND parent_id=? ORDER BY id',
        [meta.object_key + '_detail', record.id]);
      details = rows.map(r => ({ ...r, data: safeParse(r.data_json) }));
    }

    const hasSubModel = !!meta.subModel;
    const formHtml = `<div class="form">${meta.fields.map((f) => `
      <label class="${f.type === 'switch' ? 'check' : ''}">${f.type === 'switch' ? control(f, data[f.field_key], refData) + ' ' : ''}${esc(f.label)}${f.required ? ' *' : ''}${f.computed ? ' (自动计算)' : ''}
        ${f.type === 'switch' ? '' : control(f, data[f.field_key], refData)}</label>`).join('')}</div>`;

    const detailHtml = hasSubModel ? `
      <div class="detail-section">
        <h3>${esc(meta.subModel.name)}</h3>
        <table class="table detail-table">
          <thead><tr>
            ${meta.subModel.fields.map(f => `<th>${esc(f.label)}${f.required ? ' *' : ''}</th>`).join('')}
            <th style="width:80px">操作</th>
          </tr></thead>
          <tbody class="detail-tbody"></tbody>
        </table>
        <button type="button" class="btn btn-sm" data-act="add-detail">添加明细</button>
      </div>` : '';

    App.UI.modal({
      title: `${record ? '编辑' : '新增'}${meta.object_name}`,
      body: formHtml + detailHtml,
      wide: true,
      onOk: async (el) => {
        const input = {};
        // 处理文件上传
        const filePromises = [];
        el.querySelectorAll('.form [name]').forEach((i) => {
          if (i.type === 'file' && i.files.length > 0) {
            const file = i.files[0];
            checkFileType(i.dataset.label || i.name, file.name);
            const maxSize = Number(i.dataset.maxSize || 5) * 1024 * 1024;
            if (file.size > maxSize) {
              throw new Error(`文件「${file.name}」超过最大限制 ${(maxSize/1024/1024).toFixed(0)} MB`);
            }
            filePromises.push(
              new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                  input[i.name] = {
                    name: file.name,
                    size: file.size,
                    type: fileMime(file),
                    data: reader.result.split(',')[1], // base64
                  };
                  resolve();
                };
                reader.onerror = () => reject(new Error('文件读取失败'));
                reader.readAsDataURL(file);
              })
            );
          } else if (i.type === 'file') {
            // 保留原文件（编辑时）
            const fieldKey = i.name;
            if (data[fieldKey]) {
              input[fieldKey] = data[fieldKey];
            }
          } else {
            input[i.name] = i.type === 'checkbox' ? i.checked : i.value;
          }
        });
        await Promise.all(filePromises);

        // 收集子模型明细数据
        const detailRows = [];
        if (hasSubModel) {
          const tbody = el.querySelector('.detail-tbody');
          tbody.querySelectorAll('tr').forEach(row => {
            const rowData = {};
            row.querySelectorAll('[name]').forEach(input => {
              rowData[input.name] = input.type === 'checkbox' ? input.checked : input.value;
            });
            detailRows.push(rowData);
          });
          if (detailRows.length === 0) {
            throw new Error(`请至少添加一条${meta.subModel.name}`);
          }
        }

        if (record) {
          const changed = hasSubModel
            ? await updateWithDetails(meta, record.id, input, detailRows)
            : await update(meta, record.id, input);
          App.UI.toast(changed ? '已保存' : '没有修改', changed ? 'success' : 'info');
        } else {
          if (hasSubModel) {
            await createWithDetails(meta, input, detailRows);
          } else {
            await create(meta, input);
          }
          App.UI.toast('已新增', 'success');
        }
        await onSaved();
      },
      onInit: (el) => {
        if (!hasSubModel) return;

        const tbody = el.querySelector('.detail-tbody');

        // 渲染已有明细
        details.forEach(detail => renderDetailRow(tbody, meta.subModel, detail.data, refData));

        // 添加明细按钮
        el.querySelector('[data-act="add-detail"]').addEventListener('click', () => {
          renderDetailRow(tbody, meta.subModel, {}, refData);
        });

        // 级联填充逻辑
        el.addEventListener('change', (e) => {
          const sel = e.target;
          if (sel.tagName === 'SELECT' && sel.dataset.refObject && sel.dataset.cascade) {
            const cascade = JSON.parse(sel.dataset.cascade || '{}');
            const selectedOpt = sel.options[sel.selectedIndex];
            if (selectedOpt && selectedOpt.dataset.item) {
              const itemData = JSON.parse(selectedOpt.dataset.item);
              const row = sel.closest('tr') || el.querySelector('.form');
              Object.entries(cascade).forEach(([srcField, targetField]) => {
                const targetInput = row.querySelector(`[name="${targetField}"]`);
                if (targetInput && itemData[srcField] !== undefined) {
                  targetInput.value = itemData[srcField];
                  targetInput.dispatchEvent(new Event('input', { bubbles: true }));
                }
              });
            }
          }

          // 计算字段更新
          if (hasSubModel) {
            updateComputedFields(el, meta);
          }
        });

        // 初始计算
        if (hasSubModel) {
          updateComputedFields(el, meta);
        }
      },
    });
  }

  function renderDetailRow(tbody, subModel, data, refData) {
    const { esc } = App.UI;
    const tr = document.createElement('tr');
    tr.innerHTML = subModel.fields.map(f =>
      `<td>${control(f, data[f.field_key], refData)}</td>`
    ).join('') + `<td><button type="button" class="link link-danger" data-act="del-row">删除</button></td>`;

    tbody.appendChild(tr);

    tr.querySelector('[data-act="del-row"]').addEventListener('click', () => {
      tr.remove();
      // 触发重新计算
      const form = tbody.closest('.modal');
      if (form) {
        form.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    // 明细行的 change 事件也要触发计算
    tr.querySelectorAll('input, select').forEach(input => {
      input.addEventListener('input', () => {
        const form = tbody.closest('.modal');
        if (form) updateComputedFields(form, findMetaForForm(form));
      });
    });
  }

  function updateComputedFields(formEl, meta) {
    if (!meta.subModel) return;

    const tbody = formEl.querySelector('.detail-tbody');
    if (!tbody) return;

    // 计算每行小计
    tbody.querySelectorAll('tr').forEach(row => {
      const rowData = {};
      row.querySelectorAll('[name]').forEach(input => {
        rowData[input.name] = input.value;
      });

      meta.subModel.fields.forEach(f => {
        if (f.computed && f.field_key === 'subtotal') {
          // subtotal = quantity * unit_price
          const qty = Number(rowData.quantity) || 0;
          const price = Number(rowData.unit_price) || 0;
          const subtotal = qty * price;
          const subtotalInput = row.querySelector('[name="subtotal"]');
          if (subtotalInput) subtotalInput.value = subtotal.toFixed(2);
        }
      });
    });

    // 计算主表汇总字段
    if (meta.computed_fields) {
      Object.entries(meta.computed_fields).forEach(([fieldKey, config]) => {
        if (config.type === 'sum' && config.source === 'subModel') {
          let total = 0;
          tbody.querySelectorAll('tr').forEach(row => {
            const input = row.querySelector(`[name="${config.field}"]`);
            if (input) total += Number(input.value) || 0;
          });
          const totalInput = formEl.querySelector(`.form [name="${fieldKey}"]`);
          if (totalInput) totalInput.value = total.toFixed(2);
        }
      });
    }
  }

  // 用于从 DOM 找回 meta（临时方案，实际可在 onInit 时存到 element.dataset）
  let currentFormMeta = null;
  function findMetaForForm(formEl) {
    return currentFormMeta;
  }

  async function openDetailView(meta, record) {
    const { esc } = App.UI;

    // 加载明细数据
    const details = meta.subModel ? await App.DB.all(
      'SELECT * FROM sys_object_data WHERE object_key=? AND parent_id=? ORDER BY id',
      [meta.object_key + '_detail', record.id]
    ).then(rows => rows.map(r => ({ ...r, data: safeParse(r.data_json) }))) : [];

    // 加载关联对象数据用于显示
    const refData = {};
    if (meta.subModel) {
      const refObjects = new Set();
      meta.subModel.fields.forEach(f => { if (f.type === 'reference' && f.ref_object) refObjects.add(f.ref_object); });
      for (const objKey of refObjects) {
        const records = await listRecords(objKey);
        refData[objKey] = {};
        records.forEach(r => { refData[objKey][r.id] = r.data; });
      }
    }

    // 渲染主表字段
    const mainFields = meta.fields.map(f => {
      let value = display(f, record.data[f.field_key]);
      if (f.type === 'reference' && refData[f.ref_object] && record.data[f.field_key]) {
        const refItem = refData[f.ref_object][record.data[f.field_key]];
        value = refItem ? refItem[f.ref_display_field] || value : value;
      }
      return `<div class="detail-field"><label>${esc(f.label)}:</label><span>${esc(value)}</span></div>`;
    }).join('');

    // 渲染明细表格
    const detailHtml = meta.subModel && details.length > 0 ? `
      <h3>${esc(meta.subModel.name)}</h3>
      <table class="table">
        <thead><tr>${meta.subModel.fields.map(f => `<th>${esc(f.label)}</th>`).join('')}</tr></thead>
        <tbody>
          ${details.map(detail => `<tr>
            ${meta.subModel.fields.map(f => {
              let value = display(f, detail.data[f.field_key]);
              if (f.type === 'reference' && refData[f.ref_object] && detail.data[f.field_key]) {
                const refItem = refData[f.ref_object][detail.data[f.field_key]];
                value = refItem ? refItem[f.ref_display_field] || value : value;
              }
              return `<td>${esc(value)}</td>`;
            }).join('')}
          </tr>`).join('')}
        </tbody>
      </table>
    ` : meta.subModel ? `<p class="hint">暂无${meta.subModel.name}</p>` : '';

    App.UI.modal({
      title: `查看${meta.object_name}`,
      body: `<div class="detail-view">${mainFields}</div>${detailHtml}`,
      wide: true,
      okText: '关闭',
      cancelText: null,
    });
  }

  function toCsv(fields, records) {
    const cell = (s) => {
      const t = String(s ?? '');
      // 以 = + - @ 开头的值在 Excel 中会被当公式执行，前置单引号
      const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
      return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const head = ['ID', ...fields.map((f) => f.label), '创建时间'].map(cell).join(',');
    const lines = records.map((r) => [r.id, ...fields.map((f) => display(f, r.data[f.field_key])), App.UI.fmtTime(r.created_at)].map(cell).join(','));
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
    if (!Number(meta.enable)) {
      container.innerHTML = `<div class="empty-page">对象「${esc(meta.object_name)}」已停用。</div>`;
      return;
    }
    const cols = meta.fields.filter((f) => f.show_table);
    const filterable = meta.fields.filter((f) => f.type === 'select' || f.type === 'switch');
    const state = { page: 1, size: 20, keyword: '', filters: {}, selected: new Set() };
    let all = [];
    let view = [];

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
          if (display(f, r.data[k]) !== v) return false;
        }
        if (!kw) return true;
        return meta.fields.some((f) => display(f, r.data[f.field_key]).toLowerCase().includes(kw));
      });
    }

    function draw() {
      const pages = Math.max(1, Math.ceil(view.length / state.size));
      if (state.page > pages) state.page = pages;
      const pageRows = view.slice((state.page - 1) * state.size, state.page * state.size);
      const hasSubModel = !!meta.subModel;
      tbody.innerHTML = pageRows.length
        ? pageRows.map((r) => `<tr>
            <td class="col-check"><input type="checkbox" data-check="${r.id}" ${state.selected.has(r.id) ? 'checked' : ''}></td>
            ${cols.map((f) => cellHtml(f, r.data[f.field_key], r.id)).join('')}
            <td>${esc(App.UI.fmtTime(r.updated_at))}</td>
            <td class="table-actions">
              ${hasSubModel ? `<button class="link" data-view="${r.id}">查看</button>` : ''}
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
          App.UI.download(`${meta.object_name}_${new Date().toISOString().slice(0, 10)}.csv`, toCsv(meta.fields, view), 'text/csv;charset=utf-8');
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
