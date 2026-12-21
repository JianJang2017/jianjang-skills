/*
 * 通用 CRUD 引擎：输入 object_key，按 sys_object_meta.field_json 自动生成
 * 列表（关键字搜索 + 字段过滤 + 分页）、新增/编辑弹窗（必填与类型校验）、删除、批量删除、CSV 导出。
 * 所有写入在事务里同时写操作日志，修改时记录新旧 diff。
 * 附件：data_json 只存元信息 { file_id, name, size, mime, path }，二进制在 App.Files。
 * 软隐藏（deprecated）的字段不出现在表单、列表、筛选和导出里，历史值保留在 data_json。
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
  /** 未软隐藏的字段 */
  function live(fields) {
    return (fields || []).filter((f) => !f.deprecated);
  }

  /** 表单里新选的文件（File），保存时才写入附件存储 */
  function isNewFile(v) {
    return typeof Blob !== 'undefined' && v instanceof Blob && !!v.name;
  }

  /** 取附件 Blob：按 file_id 读附件存储；还没迁移的旧数据仍从 Base64 解码 */
  async function fileBlob(file) {
    const mime = file.mime || fileMime(file);
    if (file.file_id) {
      const blob = await App.Files.get(file.file_id, mime);
      if (!blob) throw new Error(`附件「${file.name}」不存在，可能已被清理`);
      return blob;
    }
    if (file.data) return new Blob([base64ToBytes(file.data)], { type: mime });
    throw new Error('文件数据不存在');
  }

  /** 预览弹窗：图片/PDF/音频/视频用 blob URL 交给浏览器原生渲染，Markdown 按纯文本转义展示 */
  let previewUrl = null;
  async function openPreview(file) {
    const { esc } = App.UI;
    const kind = fileKind(file.name);
    if (!kind) return downloadFile(file);
    const blob = await fileBlob(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    let body;
    if (kind === 'image') body = `<img class="file-preview-img" src="${previewUrl}" alt="${esc(file.name)}">`;
    else if (kind === 'pdf') body = `<iframe class="file-preview-frame" src="${previewUrl}" title="${esc(file.name)}"></iframe>`;
    else if (kind === 'audio') body = `<audio class="file-preview-audio" controls src="${previewUrl}"></audio>`;
    else if (kind === 'video') body = `<video class="file-preview-video" controls src="${previewUrl}"></video>`;
    else body = `<pre class="file-preview-text">${esc(await blob.text())}</pre>`;
    App.UI.modal({
      title: `预览：${file.name}`, body, wide: true, okText: '下载', cancelText: '关闭',
      onOk: () => { downloadFile(file); return false; },
    });
  }
  async function downloadFile(file) {
    App.UI.download(file.name, await fileBlob(file));
  }

  /**
   * 按字段定义清洗并校验表单值，返回只包含已定义字段的对象。
   * skip 里的字段（公式字段、汇总目标）不读用户输入，稍后由 App.Model 计算。
   */
  function validate(fields, input, skip) {
    const out = {};
    for (const f of fields) {
      if (f.deprecated) continue; // 软隐藏字段不读输入；编辑时由 update 保留旧值
      if (skip && skip.has(f.field_key)) continue;
      let v = input[f.field_key];
      if (f.type === 'switch') { out[f.field_key] = !!v; continue; }
      if (f.type === 'file') {
        // 文件字段：新选的 File，或保持原来的元信息（旧版 Base64 数据也原样保留，等待迁移）
        if (isNewFile(v)) {
          // 新上传的文件：再校验一次白名单和大小，防止绕过 accept 属性
          checkFileType(f.label, v.name);
          const max = (Number(f.maxSize) || 5) * 1024 * 1024;
          if (v.size > max) throw new Error(`文件「${v.name}」超过最大限制 ${(max / 1024 / 1024).toFixed(0)} MB`);
          out[f.field_key] = v; // 保存时由 stageFiles 写入附件存储并换成元信息
        } else if (v && typeof v === 'object' && v.name && (v.file_id || v.data)) {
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
    const vis = live(meta.fields);
    const key = meta.display_field || (vis.find((f) => f.type === 'text') || vis[0] || {}).field_key;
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

  /* ---------- 附件：保存前写入附件存储，事务内维护 sys_attachment ---------- */
  /** 一行数据里引用到的附件 file_id */
  function fileIds(fields, row) {
    const out = [];
    for (const f of fields || []) {
      const v = row && row[f.field_key];
      if (f.type === 'file' && v && v.file_id) out.push(v.file_id);
    }
    return out;
  }
  function allFileIds(meta, data, details) {
    const ids = fileIds(meta.fields, data);
    for (const d of meta.details || []) for (const row of details[d.object_key] || []) ids.push(...fileIds(d.fields, row));
    return ids;
  }

  /** 把表单里新选的 File 写入附件存储并换成元信息；返回新写入的 file_id，失败时已自行清理 */
  async function stageFiles(meta, data, details) {
    const added = [];
    const putRow = async (fields, row) => {
      for (const f of fields || []) {
        const v = row[f.field_key];
        if (f.type !== 'file' || !isNewFile(v)) continue;
        const m = await App.Files.put(v, { name: v.name, mime: fileMime(v) });
        added.push(m.file_id);
        row[f.field_key] = m;
      }
    };
    try {
      await putRow(meta.fields, data);
      for (const d of meta.details || []) for (const row of details[d.object_key] || []) await putRow(d.fields, row);
    } catch (err) {
      await App.Files.removeQuietly(added);
      throw new Error(`附件保存失败：${err.message}`);
    }
    return added;
  }

  async function registerFiles(objectKey, recordId, fields, row) {
    for (const f of fields || []) {
      const v = row[f.field_key];
      if (f.type !== 'file' || !v || !v.file_id) continue;
      await App.DB.run('INSERT OR REPLACE INTO sys_attachment(file_id,object_key,record_id,field_key,name,size,mime,path) VALUES(?,?,?,?,?,?,?,?)',
        [v.file_id, objectKey, recordId, f.field_key, v.name, v.size || 0, v.mime || fileMime(v), v.path || App.Files.pathOf(v.file_id)]);
    }
  }

  /** 删除主记录及其明细在 sys_attachment 的登记（文件本身由调用方在提交后删除） */
  async function unregisterFiles(meta, id) {
    await App.DB.run('DELETE FROM sys_attachment WHERE object_key=? AND record_id=?', [meta.object_key, id]);
    for (const d of meta.details || []) {
      await App.DB.run('DELETE FROM sys_attachment WHERE object_key=? AND record_id IN (SELECT id FROM sys_object_data WHERE object_key=? AND parent_id=?)',
        [d.object_key, d.object_key, id]);
    }
  }

  async function insertDetails(meta, parentId, details, userId) {
    for (const d of meta.details || []) {
      for (const row of details[d.object_key] || []) {
        const r = await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,parent_id,creator) VALUES(?,?,?,?)',
          [d.object_key, JSON.stringify(row), parentId, userId]);
        await registerFiles(d.object_key, r.lastId, d.fields, row);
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

  /**
   * 写入一条主记录及明细（不含日志）。必须在 App.DB.tx 内调用；附件需已 stageFiles。
   * 表单新增和 Excel 导入共用。
   */
  async function insertRecord(meta, data, details, userId) {
    const r = await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,creator) VALUES(?,?,?)',
      [meta.object_key, JSON.stringify(data), userId]);
    await registerFiles(meta.object_key, r.lastId, meta.fields, data);
    await insertDetails(meta, r.lastId, details, userId);
    return r.lastId;
  }

  /** 更新一条主记录（乐观锁）；detailsChanged 时整体替换明细。必须在 App.DB.tx 内调用。
   *  返回 { conflict: 'modified' | 'deleted' } 或 null（成功） */
  async function updateRecord(meta, id, data, details, { detailsChanged, userId, version } = {}) {
    const v = version || 1;
    const result = await App.DB.run(
      'UPDATE sys_object_data SET data_json=?, version=version+1, updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?',
      [JSON.stringify(data), id, v]
    );
    if (result.changes === 0) {
      const exists = await App.DB.get('SELECT id FROM sys_object_data WHERE id=?', [id]);
      return { conflict: exists ? 'modified' : 'deleted' };
    }
    await App.DB.run('DELETE FROM sys_attachment WHERE object_key=? AND record_id=?', [meta.object_key, id]);
    await registerFiles(meta.object_key, id, meta.fields, data);
    if (detailsChanged) {
      // 明细整体替换：删除旧行后按表单顺序重新插入
      for (const dm of meta.details) {
        await App.DB.run('DELETE FROM sys_attachment WHERE object_key=? AND record_id IN (SELECT id FROM sys_object_data WHERE object_key=? AND parent_id=?)',
          [dm.object_key, dm.object_key, id]);
        await App.DB.run('DELETE FROM sys_object_data WHERE object_key=? AND parent_id=?', [dm.object_key, id]);
      }
      await insertDetails(meta, id, details, userId);
    }
    return null;
  }

  /**
   * 应用触发器差值到目标记录。在事务内调用。
   * @param {Object} meta - 主对象元数据
   * @param {Map} diffContribs - diffContributions() 的返回值
   * @param {string} sourceLabel - 来源单据描述（用于日志）
   */
  async function applyTriggerContributions(meta, diffContribs, sourceLabel) {
    if (!diffContribs || diffContribs.size === 0) return;
    for (const [targetId, fieldDiffs] of diffContribs.entries()) {
      for (const [targetField, diff] of fieldDiffs.entries()) {
        if (diff === 0) continue;
        // 查找触发器配置，获取 allow_negative
        const trigger = (meta.triggers || []).find((t) => t.target_field === targetField);
        const allowNegative = trigger ? trigger.allow_negative !== false : true;
        // 读取目标记录
        const targetRef = (meta.fields || []).find((f) => f.field_key === trigger.ref_field);
        const targetObjKey = targetRef ? targetRef.ref_object : null;
        if (!targetObjKey) continue;
        const targetRecord = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [targetId, targetObjKey]);
        if (!targetRecord) {
          // 目标记录已被删除，跳过并在日志中注明
          await App.Log.add('trigger', {
            objectKey: meta.object_key, content: `触发器跳过：目标记录 ${targetObjKey}#${targetId} 已被删除（来源：${sourceLabel}）`,
          });
          continue;
        }
        const targetData = safeParse(targetRecord.data_json);
        const oldValue = Number(targetData[targetField]) || 0;
        const newValue = Math.round((oldValue + diff) * 100) / 100; // round2
        if (!allowNegative && newValue < 0) {
          throw new Error(`${targetObjKey}#${targetId} 的 ${targetField} 将变为 ${newValue}（不允许负数）`);
        }
        const updatedData = { ...targetData, [targetField]: newValue };
        // 重算目标对象的公式字段
        const targetMeta = await App.Meta.get(targetObjKey);
        if (targetMeta) App.Model.computeFormulas(targetMeta.fields, updatedData);
        await App.DB.run('UPDATE sys_object_data SET data_json=?, version=version+1, updated_at=CURRENT_TIMESTAMP WHERE id=?', [JSON.stringify(updatedData), targetId]);
        await App.Log.add('trigger', {
          objectKey: meta.object_key, recordId: targetId,
          content: `触发器更新 ${targetObjKey}#${targetId} 的 ${targetField}：${oldValue} → ${newValue}（差值 ${diff > 0 ? '+' : ''}${diff}，来源：${sourceLabel}）`,
        });
      }
    }
  }

  async function create(meta, input, detailsInput = {}) {
    const { data, details } = prepare(meta, input, detailsInput);
    const u = App.Auth.current();
    const added = await stageFiles(meta, data, details);
    try {
      return await App.DB.tx(async () => {
        const id = await insertRecord(meta, data, details, u ? u.id : null);
        await App.Log.add('create', { objectKey: meta.object_key, recordId: id,
          content: `新增${meta.object_name}${summary(meta, data)}${detailCountText(details)}`, diff: App.Log.diff({}, data) });
        // 应用触发器：新增时 before 为空，after 是新数据
        if (meta.triggers && meta.triggers.length) {
          const afterContribs = App.Trigger.contributions(meta, data, details);
          await applyTriggerContributions(meta, afterContribs, `${meta.object_name}#${id}`);
        }
        return id;
      });
    } catch (err) {
      await App.Files.removeQuietly(added);
      throw err;
    }
  }

  async function update(meta, id, input, detailsInput = {}, openedVersion = null) {
    const old = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [id, meta.object_key]);
    if (!old) throw new Error('记录不存在或已被删除');
    const oldData = safeParse(old.data_json);
    // Use the version from when the form was opened, not current DB version
    const oldVersion = openedVersion || old.version || 1;
    // 锁定检查：以数据库旧值为准，即使请求绕过了界面
    if (App.Model.isLocked(meta, oldData)) {
      throw new Error(`该${meta.object_name}已锁定，不能修改`);
    }
    const { data: fresh, details } = prepare(meta, input, detailsInput);
    // 保留元数据里已删除或软隐藏字段的旧值，避免改字段配置后编辑一次就丢历史数据
    const data = { ...oldData, ...fresh };
    const d = App.Log.diff(oldData, data);
    const hasDetails = (meta.details || []).length > 0;
    const oldDetails = hasDetails ? await loadDetails(meta, id) : {};
    const detailsChanged = hasDetails && JSON.stringify(oldDetails) !== JSON.stringify(details);
    if (!Object.keys(d).length && !detailsChanged) return false;
    const u = App.Auth.current();
    const added = await stageFiles(meta, data, details);
    try {
      const conflict = await App.DB.tx(async () => {
        const result = await updateRecord(meta, Number(id), data, details, { detailsChanged, userId: u ? u.id : null, version: oldVersion });
        if (result && result.conflict) return result;
        const parts = [];
        if (Object.keys(d).length) parts.push(`${Object.keys(d).length} 个字段变化`);
        if (detailsChanged) parts.push(`明细已更新${detailCountText(details)}`);
        await App.Log.add('update', { objectKey: meta.object_key, recordId: Number(id),
          content: `修改${meta.object_name}${summary(meta, data)}，${parts.join('，')}`, diff: App.Log.diff(oldData, data) });
        // 应用触发器差值
        if (meta.triggers && meta.triggers.length) {
          const useDetails = detailsChanged ? details : oldDetails;
          const diffContribs = App.Trigger.diffContributions(meta, oldData, oldDetails, data, useDetails);
          await applyTriggerContributions(meta, diffContribs, `${meta.object_name}#${id}`);
        }
        return null;
      });
      if (conflict) {
        await App.Files.removeQuietly(added);
        const err = new Error(conflict.conflict === 'deleted'
          ? '该记录已被删除'
          : '该记录已被他人修改，请刷新后重新编辑');
        err.code = 'CONFLICT';
        err.formData = input;
        err.formDetails = detailsInput;
        throw err;
      }
    } catch (err) {
      if (err.code !== 'CONFLICT') await App.Files.removeQuietly(added);
      throw err;
    }
    // 提交后再删被替换的旧文件；失败只会留下孤儿文件，可在系统设置里清理
    const keep = new Set(allFileIds(meta, data, detailsChanged ? details : oldDetails));
    await App.Files.removeQuietly(allFileIds(meta, oldData, oldDetails).filter((x) => !keep.has(x)));
    return true;
  }

  /**
   * 反审核：只修改 lock_when 字段，执行触发器，记录 unlock 日志。
   * 仅管理员可调用。使用乐观锁防止并发冲突。
   */
  async function unlockRecord(meta, id, newValue, reason) {
    if (!App.Auth.isAdmin()) throw new Error('只有管理员可以执行反审核');
    if (!meta.lock_when) throw new Error('该对象没有配置锁定规则');
    if (!reason || !String(reason).trim()) throw new Error('请填写反审核原因');
    const lockField = Object.keys(meta.lock_when)[0];
    const old = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [id, meta.object_key]);
    if (!old) throw new Error('记录不存在');
    const oldData = safeParse(old.data_json);
    const oldVersion = old.version || 1;
    if (!App.Model.isLocked(meta, oldData)) throw new Error('该记录当前未锁定');
    const newData = { ...oldData, [lockField]: newValue };
    // 执行公式计算（如果有）
    App.Model.computeFormulas(meta.fields, newData);
    const oldDetails = await loadDetails(meta, id);
    const conflict = await App.DB.tx(async () => {
      const result = await App.DB.run(
        'UPDATE sys_object_data SET data_json=?, version=version+1, updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?',
        [JSON.stringify(newData), id, oldVersion]
      );
      if (result.changes === 0) {
        const exists = await App.DB.get('SELECT id FROM sys_object_data WHERE id=?', [id]);
        return exists ? 'modified' : 'deleted';
      }
      await App.Log.add('unlock', {
        objectKey: meta.object_key, recordId: id,
        content: `反审核${meta.object_name}${summary(meta, newData)}：${oldData[lockField]} → ${newValue}，原因：${reason}`,
        diff: { [lockField]: { old: oldData[lockField], new: newValue }, reason: { old: null, new: reason } },
      });
      // 应用触发器差值（when 条件可能因状态变化而改变）
      if (meta.triggers && meta.triggers.length) {
        const diffContribs = App.Trigger.diffContributions(meta, oldData, oldDetails, newData, oldDetails);
        await applyTriggerContributions(meta, diffContribs, `反审核${meta.object_name}#${id}`);
      }
      return null;
    });
    if (conflict) {
      const err = new Error(conflict === 'deleted' ? '该记录已被删除' : '该记录已被他人修改，请刷新后重试');
      err.code = 'CONFLICT';
      throw err;
    }
  }

  /** 反审核对话框 */
  function openUnlockDialog(meta, recordId, onDone) {
    const { esc } = App.UI;
    if (!meta.lock_when) return;
    const lockField = Object.keys(meta.lock_when)[0];
    const field = meta.fields.find((f) => f.field_key === lockField);
    if (!field) return;
    // 提供不在锁定列表里的选项
    const lockValues = new Set(meta.lock_when[lockField]);
    let options = [];
    if (field.type === 'switch') {
      options = ['true', 'false'].filter((v) => !lockValues.has(v)).map((v) => ({ value: v, label: v === 'true' ? '是' : '否' }));
    } else {
      options = (field.options || []).filter((o) => !lockValues.has(o)).map((o) => ({ value: o, label: o }));
    }
    if (!options.length) {
      App.UI.toast('没有可选的非锁定状态', 'error');
      return;
    }
    App.UI.modal({
      title: `反审核${meta.object_name} #${recordId}`,
      body: `<form class="form">
        <p class="hint">将该${esc(meta.object_name)}的「${esc(field.label)}」从锁定状态改为：</p>
        <label>新状态
          <select class="input" name="new_value" required>
            ${options.map((o) => `<option value="${esc(String(o.value))}">${esc(o.label)}</option>`).join('')}
          </select>
        </label>
        <label>原因 *<textarea class="input" name="reason" rows="3" required placeholder="请说明反审核原因"></textarea></label>
      </form>`,
      onOk: async (el) => {
        const f = Object.fromEntries(new FormData(el.querySelector('form')));
        const newValue = field.type === 'switch' ? f.new_value === 'true' : f.new_value;
        await unlockRecord(meta, recordId, newValue, f.reason);
        App.UI.toast('已反审核', 'success');
        if (onDone) await onDone();
      },
    });
  }

  async function removeMany(meta, idsOrEntries) {
    // idsOrEntries: array of id numbers OR {id, version} objects
    const entries = idsOrEntries.map((e) => typeof e === 'object' ? e : { id: e, version: null });
    const ids = entries.map((e) => e.id);
    if (!ids.length) return 0;
    // 批量检查锁定状态，列出被锁定的记录
    const locked = [];
    for (const id of ids) {
      const old = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [id, meta.object_key]);
      if (old && App.Model.isLocked(meta, safeParse(old.data_json))) {
        const d = safeParse(old.data_json);
        locked.push({ id, summary: summary(meta, d) });
      }
    }
    if (locked.length) {
      const names = locked.slice(0, 5).map((x) => `${meta.object_name}#${x.id}${x.summary}`).join('、');
      const more = locked.length > 5 ? ` 等 ${locked.length} 条` : '';
      throw new Error(`以下记录已锁定，不能删除：${names}${more}`);
    }
    const files = [];
    const conflicts = [];
    await App.DB.tx(async () => {
      for (const entry of entries) {
        const id = entry.id;
        const old = await App.DB.get('SELECT * FROM sys_object_data WHERE id=? AND object_key=?', [id, meta.object_key]);
        if (!old) continue;
        // 乐观锁检查：如果提供了版本号，检查是否一致
        if (entry.version !== null && entry.version !== undefined) {
          const currentVersion = old.version || 1;
          if (currentVersion !== entry.version) {
            conflicts.push(id);
            continue;
          }
        }
        const oldData = safeParse(old.data_json);
        const oldDetails = await loadDetails(meta, id);
        files.push(...allFileIds(meta, oldData, oldDetails));
        // 应用触发器：删除时 before 有数据，after 为空，diff 为负的 before 贡献
        if (meta.triggers && meta.triggers.length) {
          const beforeContribs = App.Trigger.contributions(meta, oldData, oldDetails);
          // 取反：删除相当于"回滚"贡献
          const negated = new Map();
          for (const [tid, fm] of beforeContribs.entries()) {
            const negFm = new Map();
            for (const [field, val] of fm.entries()) negFm.set(field, -val);
            negated.set(tid, negFm);
          }
          await applyTriggerContributions(meta, negated, `删除${meta.object_name}#${id}`);
        }
        await unregisterFiles(meta, id);
        // 级联删除明细
        for (const d of meta.details || []) {
          await App.DB.run('DELETE FROM sys_object_data WHERE object_key=? AND parent_id=?', [d.object_key, id]);
        }
        await App.DB.run('DELETE FROM sys_object_data WHERE id=?', [id]);
        await App.Log.add('delete', { objectKey: meta.object_key, recordId: Number(id),
          content: `删除${meta.object_name}${summary(meta, oldData)}`, diff: App.Log.diff(oldData, {}) });
      }
    });
    if (conflicts.length) {
      await App.Files.removeQuietly(files);
      const err = new Error(`以下记录已被他人修改，请刷新列表后重试：${conflicts.map((id) => `#${id}`).join(', ')}`);
      err.code = 'CONFLICT';
      throw err;
    }
    await App.Files.removeQuietly(files);
    return ids.length - conflicts.length;
  }

  /* ---------- 关联对象 ---------- */
  /**
   * 加载字段里引用到的关联对象记录。
   * 如果指定了 ids，只加载这些 id 的记录；否则加载全部。
   * 返回 { records: {key: [record]}, byId: {key: {id: data}}, label: {key: 显示字段} }
   */
  async function loadRefs(fieldLists, ids = null) {
    const keys = new Set();
    fieldLists.forEach((fields) => fields.forEach((f) => { if (f.type === 'reference' && f.ref_object) keys.add(f.ref_object); }));
    const refs = { records: {}, byId: {}, label: {} };
    for (const key of keys) {
      const m = await App.DB.get('SELECT display_field, field_json FROM sys_object_meta WHERE object_key=?', [key]);
      const fields = m ? safeParse(m.field_json) : [];
      refs.label[key] = (m && m.display_field) || ((Array.isArray(fields) ? fields : []).find((f) => f.type === 'text') || {}).field_key || '';
      let records;
      if (ids && ids[key] && ids[key].size > 0) {
        // 只加载指定的 id
        const placeholders = [...ids[key]].map(() => '?').join(',');
        records = await App.DB.all(`SELECT * FROM sys_object_data WHERE id IN (${placeholders}) AND object_key=?`, [...ids[key], key]);
      } else {
        records = await listRecords(key);
      }
      records = records.map((r) => ({ ...r, data: safeParse(r.data_json) }));
      refs.records[key] = records;
      refs.byId[key] = {};
      records.forEach((r) => { refs.byId[key][r.id] = r.data; });
    }
    return refs;
  }

  /** 从当前页记录中收集关联字段的 id */
  function collectRefIds(rows, fields) {
    const ids = {};
    for (const f of fields) {
      if (f.type !== 'reference' || !f.ref_object) continue;
      if (!ids[f.ref_object]) ids[f.ref_object] = new Set();
      for (const r of rows) {
        const v = r.data && r.data[f.field_key];
        if (v) ids[f.ref_object].add(v);
      }
    }
    return ids;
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

  /** 返回选中的 File；校验在这里先做一次，保存时 validate() 再做一次 */
  function readFileInput(i) {
    const file = i.files[0];
    checkFileType(i.dataset.label || i.name, file.name);
    const maxSize = Number(i.dataset.maxSize || 5) * 1024 * 1024;
    if (file.size > maxSize) throw new Error(`文件「${file.name}」超过最大限制 ${(maxSize / 1024 / 1024).toFixed(0)} MB`);
    return file;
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
    return `<tr>${live(d.fields).map((f) => `<td>${control(f, data[f.field_key], refs, skip.has(f.field_key))}</td>`).join('')}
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

    const formHtml = `<div class="form">${live(meta.fields).map((f) => {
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
          <thead><tr>${live(d.fields).map((f) => `<th>${esc(f.label)}${f.required ? ' *' : ''}</th>`).join('')}<th style="width:80px">操作</th></tr></thead>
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
          if (i.files.length) input[i.name] = readFileInput(i);
          else if (data[i.name]) input[i.name] = data[i.name]; // 编辑时保留原文件
        }
        const detailsInput = {};
        for (const d of detailMetas) {
          detailsInput[d.object_key] = [...el.querySelectorAll(`[data-detail="${d.object_key}"] tr`)]
            .filter((tr) => !isBlankRow(tr)).map(readInputs);
        }
        if (record) {
          const changed = await update(meta, record.id, input, detailsInput, record.version || 1);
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
    const locked = App.Model.isLocked(meta, record.data);

    const lockBanner = locked
      ? `<div class="lock-banner">🔒 该${esc(meta.object_name)}已锁定${App.Auth.isAdmin() ? ` <button class="link link-warning" data-unlock="${record.id}">反审核</button>` : ''}</div>`
      : '';

    const mainFields = live(meta.fields).map((f) => `<div class="detail-field"><label>${esc(f.label)}：</label>
      <span>${esc(display(f, record.data[f.field_key], refs))}</span></div>`).join('');

    const detailHtml = detailMetas.map((d) => {
      const rows = details[d.object_key] || [];
      return `<h3>${esc(d.object_name)}（${rows.length} 条）${locked ? '<span class="tag tag-muted">只读</span>' : ''}</h3>` + (rows.length ? `
        <div class="table-wrap"><table class="table">
          <thead><tr>${live(d.fields).map((f) => `<th>${esc(f.label)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((row) => `<tr>${live(d.fields).map((f) => `<td>${esc(display(f, row[f.field_key], refs))}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>` : `<p class="hint">暂无${esc(d.object_name)}</p>`);
    }).join('');

    App.UI.modal({
      title: `查看${meta.object_name}${locked ? ' 🔒' : ''}`,
      body: `${lockBanner}<div class="detail-view">${mainFields}</div>${detailHtml}`,
      wide: true,
      okText: '关闭',
      cancelText: false,
      extraButtons: meta.print ? (meta.print.presets || ['a4']).map((p) => ({
        text: p === 'receipt80' ? '打印小票' : '打印 A4',
        onClick: () => App.Print.printRecord(meta, { id: record.id, data: record.data, details }, p, refs),
      })) : [],
      onInit: (el) => {
        const btn = el.querySelector('[data-unlock]');
        if (btn) btn.addEventListener('click', () => openUnlockDialog(meta, record.id));
      },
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

  /** 导出当前筛选条件下的所有记录（分批读取） */
  async function exportCsv(meta, state, refs) {
    const refMetas = {};
    for (const f of meta.fields) {
      if (f.type === 'reference' && f.ref_object) {
        const refMeta = await App.DB.get('SELECT display_field FROM sys_object_meta WHERE object_key=?', [f.ref_object]);
        refMetas[f.ref_object] = refMeta || { display_field: '' };
      }
    }
    const q = App.Query.buildListQuery(meta, {
      filters: state.filters,
      keyword: state.keyword,
      sort: state.sort,
    }, refMetas);
    const idSql = q.sql.replace(/ LIMIT \? OFFSET \?$/, '');
    const idParams = q.params.slice(0, -2);
    const allIds = await App.DB.all(idSql, idParams);
    const BATCH = 1000;
    const allRecords = [];
    for (let i = 0; i < allIds.length; i += BATCH) {
      const batch = allIds.slice(i, i + BATCH);
      const placeholders = batch.map(() => '?').join(',');
      const rows = await App.DB.all(`SELECT * FROM sys_object_data WHERE id IN (${placeholders})`, batch);
      allRecords.push(...rows.map((r) => ({ ...r, data: safeParse(r.data_json) })));
    }
    return toCsv(live(meta.fields), allRecords, refs);
  }

  /** 获取当前筛选条件下的所有记录 ID */
  async function getAllMatchingIds(meta, state) {
    const refMetas = {};
    for (const f of meta.fields) {
      if (f.type === 'reference' && f.ref_object) {
        refMetas[f.ref_object] = { display_field: '' };
      }
    }
    const q = App.Query.buildListQuery(meta, {
      filters: state.filters,
      keyword: state.keyword,
      sort: state.sort,
    }, refMetas);
    const idSql = q.sql.replace(/ LIMIT \? OFFSET \?$/, '');
    const idParams = q.params.slice(0, -2);
    const rows = await App.DB.all(idSql, idParams);
    return rows.map((r) => r.id);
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
    const cols = live(meta.fields).filter((f) => f.show_table);
    const filterable = live(meta.fields).filter((f) => f.type === 'select' || f.type === 'switch');
    const state = { page: 1, size: 20, keyword: '', filters: {}, sort: { field: null, order: 'desc' }, selected: new Set(), selectAll: false };
    let pageRows = [];
    let total = 0;
    let refs = { records: {}, byId: {}, label: {} };
    const hasDetails = (meta.details || []).length > 0;

    container.innerHTML = `
      <div class="page-header"><h2>${esc(meta.object_name)}</h2>
        <div>
          ${meta.print ? (meta.print.presets || ['a4']).map((p) =>
            `<button class="btn" data-act="batch-print" data-preset="${p}">${p === 'receipt80' ? '批量打印小票' : '批量打印 A4'}</button>`
          ).join('') : ''}
          <button class="btn" data-act="import-template">下载模板</button>
          <button class="btn" data-act="import">导入</button>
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
        ${cols.map((f) => {
          const isSorted = state.sort.field === f.field_key;
          const sortIcon = isSorted ? (state.sort.order === 'asc' ? ' ↑' : ' ↓') : '';
          return `<th class="sortable" data-sort="${esc(f.field_key)}" ${f.width ? `style="width:${Number(f.width)}px"` : ''}>${esc(f.label)}${sortIcon}</th>`;
        }).join('')}
        <th>更新时间</th><th>操作</th>
      </tr></thead><tbody></tbody></table></div>
      <div class="pager"></div>`;

    const tbody = container.querySelector('tbody');
    const pager = container.querySelector('.pager');
    const checkAll = container.querySelector('[data-act="check-all"]');

    function draw() {
      const pages = Math.max(1, Math.ceil(total / state.size));
      if (state.page > pages) state.page = pages;
      tbody.innerHTML = pageRows.length
        ? pageRows.map((r) => {
            const data = safeParse(r.data_json);
            const locked = App.Model.isLocked(meta, data);
            const lockedTag = locked ? ' <span class="tag tag-muted" title="已锁定">🔒</span>' : '';
            const actions = locked
              ? `<button class="link" data-view="${r.id}">查看</button>${App.Auth.isAdmin() ? `<button class="link link-warning" data-unlock="${r.id}">反审核</button>` : ''}`
              : `${hasDetails ? `<button class="link" data-view="${r.id}">查看</button>` : ''}
              <button class="link" data-edit="${r.id}">编辑</button>
              <button class="link link-danger" data-del="${r.id}">删除</button>`;
            return `<tr class="${locked ? 'row-locked' : ''}">
            <td class="col-check"><input type="checkbox" data-check="${r.id}" ${state.selected.has(r.id) ? 'checked' : ''}></td>
            ${cols.map((f) => cellHtml(f, data[f.field_key], r.id, refs)).join('')}${locked ? '' : ''}
            <td class="nowrap">${esc(App.UI.fmtTime(r.updated_at))}${lockedTag}</td>
            <td class="table-actions">${actions}</td>
          </tr>`;
          }).join('')
        : `<tr><td colspan="${cols.length + 3}" class="empty">暂无数据</td></tr>`;
      checkAll.checked = pageRows.length > 0 && pageRows.every((r) => state.selected.has(r.id));

      // 优化分页显示
      const start = total === 0 ? 0 : (state.page - 1) * state.size + 1;
      const end = Math.min(state.page * state.size, total);
      pager.innerHTML = `
        <div class="pagination-info">
          <span>当前显示 ${start}-${end} 条 / 共 ${total} 条</span>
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
      // 使用查询构建器进行 SQL 分页
      const refMetas = {};
      for (const f of meta.fields) {
        if (f.type === 'reference' && f.ref_object) {
          const refMeta = await App.DB.get('SELECT display_field FROM sys_object_meta WHERE object_key=?', [f.ref_object]);
          refMetas[f.ref_object] = refMeta || { display_field: '' };
        }
      }
      const q = App.Query.buildListQuery(meta, {
        filters: state.filters,
        keyword: state.keyword,
        sort: state.sort,
        page: state.page,
        size: state.size,
      }, refMetas);
      const countResult = await App.DB.get(q.countSql, q.countParams);
      total = Number(countResult.c) || 0;
      pageRows = await App.DB.all(q.sql, q.params);
      // 只加载当前页用到的关联 id
      const rowsWithData = pageRows.map((r) => ({ ...r, data: safeParse(r.data_json) }));
      const refIds = collectRefIds(rowsWithData, meta.fields);
      refs = await loadRefs([meta.fields], refIds);
      const ids = new Set(pageRows.map((r) => r.id));
      state.selected.forEach((id) => { if (!ids.has(id)) state.selected.delete(id); });
      draw();
    }

    function readToolbar() {
      state.keyword = container.querySelector('[data-role="keyword"]').value.trim();
      state.filters = {};
      container.querySelectorAll('[data-filter]').forEach((s) => (state.filters[s.dataset.filter] = s.value));
    }

    container.querySelector('[data-role="keyword"]').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { readToolbar(); state.page = 1; load(); }
    });

    // 列头排序
    container.querySelector('thead').addEventListener('click', (e) => {
      const th = e.target.closest('th[data-sort]');
      if (!th) return;
      const field = th.dataset.sort;
      if (state.sort.field === field) {
        state.sort.order = state.sort.order === 'asc' ? 'desc' : 'asc';
      } else {
        state.sort.field = field;
        state.sort.order = 'asc';
      }
      state.page = 1;
      load();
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
        if (t.checked) {
          // 选中当前页
          tbody.querySelectorAll('[data-check]').forEach((c) => {
            state.selected.add(Number(c.dataset.check));
          });
          // 如果总数大于当前页显示的数量，提示可以全选所有
          if (total > pageRows.length) {
            state.selectAll = true;
          }
        } else {
          state.selected.clear();
          state.selectAll = false;
        }
        draw();
      }
    });

    container.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (t.dataset.fileAct) {
          const record = pageRows.find((r) => r.id === Number(t.dataset.fileId));
          const file = record && safeParse(record.data_json)[t.dataset.fileKey];
          if (!file || !(file.file_id || file.data)) { App.UI.toast('文件数据不存在', 'error'); return; }
          if (t.dataset.fileAct === 'preview') await openPreview(file);
          else await downloadFile(file);
          return;
        }
        if (t.dataset.act === 'add') openForm(meta, null, load);
        // Excel 导入只对主对象开放（明细对象页面不会走到这里）
        if (t.dataset.act === 'import') App.ImportWizard.open(meta, load);
        if (t.dataset.act === 'import-template') await App.ImportWizard.downloadTemplate(meta);
        if (t.dataset.view) {
          const record = pageRows.find((r) => r.id === Number(t.dataset.view));
          if (record) await openDetailView(meta, { ...record, data: safeParse(record.data_json) });
        }
        if (t.dataset.unlock) {
          openUnlockDialog(meta, Number(t.dataset.unlock), load);
        }
        if (t.dataset.act === 'search') { readToolbar(); state.page = 1; load(); }
        if (t.dataset.act === 'reset') {
          container.querySelectorAll('.toolbar input, .toolbar select').forEach((el) => (el.value = ''));
          readToolbar(); state.page = 1; state.sort = { field: null, order: 'desc' }; load();
        }
        if (t.dataset.page) { state.page = Number(t.dataset.page); load(); }
        if (t.dataset.act === 'jump-page') {
          const input = container.querySelector('.page-jump');
          const page = Number(input.value);
          const pages = Math.max(1, Math.ceil(total / state.size));
          if (page >= 1 && page <= pages) {
            state.page = page;
            load();
          } else {
            App.UI.toast(`请输入 1-${pages} 之间的页码`, 'error');
          }
        }
        if (t.dataset.edit) {
          const record = pageRows.find((r) => r.id === Number(t.dataset.edit));
          if (record) openForm(meta, { ...record, data: safeParse(record.data_json) }, load);
        }
        if (t.dataset.del) {
          const r = pageRows.find((x) => x.id === Number(t.dataset.del));
          if (r) {
            const data = safeParse(r.data_json);
            if (await App.UI.confirm(`确定删除这条${meta.object_name}${summary(meta, data)}？`)) {
              await removeMany(meta, [{ id: r.id, version: r.version || 1 }]);
              App.UI.toast('已删除', 'success');
              await load();
            }
          }
        }
        if (t.dataset.act === 'batch-del') {
          let entries;
          if (state.selectAll) {
            const ids = await getAllMatchingIds(meta, state);
            // 获取所有匹配记录的版本
            const placeholders = ids.map(() => '?').join(',');
            const rows = await App.DB.all(`SELECT id, version FROM sys_object_data WHERE id IN (${placeholders})`, ids);
            entries = rows.map((r) => ({ id: r.id, version: r.version || 1 }));
          } else {
            entries = [...state.selected].map((id) => {
              const r = pageRows.find((x) => x.id === id);
              return r ? { id: r.id, version: r.version || 1 } : { id, version: null };
            });
          }
          if (!entries.length) { App.UI.toast('请先勾选要删除的记录', 'info'); return; }
          if (await App.UI.confirm(`确定删除选中的 ${entries.length} 条${meta.object_name}？此操作不可撤销。`)) {
            await removeMany(meta, entries);
            state.selected.clear();
            state.selectAll = false;
            App.UI.toast(`已删除 ${entries.length} 条`, 'success');
            await load();
          }
        }
        if (t.dataset.act === 'batch-print') {
          const preset = t.dataset.preset || 'a4';
          let records;
          if (state.selectAll) {
            const ids = await getAllMatchingIds(meta, state);
            records = await Promise.all(ids.map(async (id) => {
              const r = await App.DB.get('SELECT * FROM sys_object_data WHERE id=?', [id]);
              return r ? { id: r.id, data: safeParse(r.data_json), details: await loadDetails(meta, id) } : null;
            }));
            records = records.filter(Boolean);
          } else {
            records = (await Promise.all([...state.selected].map(async (id) => {
              const r = pageRows.find((x) => x.id === id);
              return r ? { id: r.id, data: safeParse(r.data_json), details: await loadDetails(meta, r.id) } : null;
            }))).filter(Boolean);
          }
          if (!records.length) { App.UI.toast('请先勾选要打印的记录', 'info'); return; }
          const detailRefs = await loadRefs([meta.fields, ...(meta.details || []).map((d) => d.fields)]);
          App.Print.printMany(meta, records, preset, { ...refs, ...detailRefs });
        }
        if (t.dataset.act === 'export') {
          // 导出基于当前筛选条件的所有记录
          const csv = await exportCsv(meta, state, refs);
          App.UI.download(`${meta.object_name}_${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
          await App.Log.add('export', { objectKey, content: `导出${meta.object_name} CSV（${total} 条）` });
        }
      } catch (err) {
        App.UI.toast(err.message, 'error');
      }
    });

    await load();
  }

  App.Crud = { listRecords, validate, prepare, create, update, removeMany, insertRecord, updateRecord, stageFiles, loadRefs, display, live, toCsv, renderPage, unlockRecord, openUnlockDialog };
})();
