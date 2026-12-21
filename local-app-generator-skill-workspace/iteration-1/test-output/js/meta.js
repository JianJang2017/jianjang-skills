/*
 * 自定义对象元数据：对象定义 + 字段配置（存 sys_object_meta.field_json）。
 * 字段结构：{ field_key, label, type, required, show_table, width, options, maxSize }
 *   type: text | number | date | select | textarea | switch | file
 *   options: 仅 select 使用，字符串数组
 *   maxSize: 仅 file 使用，单位 MB，默认 5MB
 */
(function () {
  const App = (window.App = window.App || {});

  const FIELD_TYPES = {
    text: '文本', number: '数字', date: '日期', select: '下拉单选', textarea: '多行文本', switch: '开关', file: '附件', reference: '关联对象',
  };
  const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

  /* ---------- 名称转标识：中文拼音/英文驼峰 ---------- */
  function nameToKey(name) {
    if (!name) return '';
    name = name.trim();

    // 纯英文：转小写+下划线（snake_case）
    if (/^[a-zA-Z\s]+$/.test(name)) {
      return name.toLowerCase().split(/\s+/).join('_').slice(0, 40);
    }

    // 中文：使用 pinyin-pro 转换
    if (typeof pinyinPro !== 'undefined' && pinyinPro.pinyin) {
      try {
        // pinyin-pro: pinyin('汉语拼音', { toneType: 'none', type: 'array' }) 返回 ['han', 'yu', 'pin', 'yin']
        const pinyinArray = pinyinPro.pinyin(name, { toneType: 'none', type: 'array' });
        const result = pinyinArray.map(py => py.toLowerCase().replace(/[^a-z]/g, '')).filter(Boolean);
        if (result.length > 0) {
          return result.join('_').slice(0, 40);
        }
      } catch (e) {
        console.warn('pinyin-pro 转换失败:', e);
      }
    }

    // 降级方案：去除非字母数字字符
    return name.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_{2,}/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'obj';
  }

  function normalizeFields(fields) {
    return (fields || []).map((f) => {
      const normalized = {
        field_key: String(f.field_key || '').trim(),
        label: String(f.label || f.field_key || '').trim(),
        type: FIELD_TYPES[f.type] ? f.type : 'text',
        required: !!f.required,
        show_table: f.show_table !== false,
        width: f.width ? Number(f.width) || null : null,
        computed: !!f.computed,
        readonly: !!(f.readonly || f.computed),
        options: f.type === 'select'
          ? (Array.isArray(f.options) ? f.options : String(f.options || '').split(/[,，\n]/)).map((s) => String(s).trim()).filter(Boolean)
          : undefined,
        maxSize: f.type === 'file' ? (Number(f.maxSize) || 5) : undefined,
      };

      if (f.type === 'reference') {
        normalized.ref_object = String(f.ref_object || '').trim();
        normalized.ref_display_field = String(f.ref_display_field || '').trim();
        normalized.cascade_fields = f.cascade_fields || {};
      }

      return normalized;
    });
  }

  function validateMeta(meta) {
    if (!KEY_RE.test(meta.object_key)) throw new Error('对象标识只能用小写字母开头，包含小写字母、数字、下划线');
    if (!meta.object_name) throw new Error('请填写对象名称');
    const fields = normalizeFields(meta.fields);
    if (!fields.length) throw new Error('至少配置一个字段');
    const seen = new Set();
    for (const f of fields) {
      if (!KEY_RE.test(f.field_key)) throw new Error(`字段标识「${f.field_key || '空'}」不合法：小写字母开头，仅含小写字母、数字、下划线`);
      if (seen.has(f.field_key)) throw new Error(`字段标识重复：${f.field_key}`);
      seen.add(f.field_key);
      if (!f.label) throw new Error(`字段 ${f.field_key} 缺少显示名称`);
      if (f.type === 'select' && !f.options.length) throw new Error(`下拉字段「${f.label}」至少需要一个选项`);
    }
    return fields;
  }

  async function list() {
    const rows = await App.DB.all('SELECT * FROM sys_object_meta ORDER BY id');
    return rows.map((r) => ({ ...r, fields: JSON.parse(r.field_json || '[]') }));
  }

  async function get(objectKey) {
    const r = await App.DB.get('SELECT * FROM sys_object_meta WHERE object_key=?', [objectKey]);
    if (!r) return null;

    const result = { ...r, fields: JSON.parse(r.field_json || '[]') };

    // 从 APP_CONFIG 加载子模型和计算字段配置
    const cfg = window.APP_CONFIG || {};
    const objCfg = (cfg.objects || []).find(o => o.object_key === objectKey);
    if (objCfg) {
      if (objCfg.subModel) result.subModel = objCfg.subModel;
      if (objCfg.computed_fields) result.computed_fields = objCfg.computed_fields;
    }

    return result;
  }

  async function save(meta, id) {
    const fields = validateMeta(meta);
    const json = JSON.stringify(fields);
    if (id) {
      const old = await App.DB.get('SELECT * FROM sys_object_meta WHERE id=?', [id]);
      if (!old) throw new Error('对象不存在');
      if (old.object_key !== meta.object_key) throw new Error('对象标识创建后不能修改');
      await App.DB.run(
        'UPDATE sys_object_meta SET object_name=?,description=?,field_json=?,enable=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',
        [meta.object_name, meta.description || '', json, meta.enable ? 1 : 0, id]
      );
      await App.Log.add('meta', {
        objectKey: meta.object_key, recordId: id, content: `修改对象模型「${meta.object_name}」`,
        diff: App.Log.diff(
          { object_name: old.object_name, description: old.description, fields: JSON.parse(old.field_json), enable: old.enable },
          { object_name: meta.object_name, description: meta.description || '', fields, enable: meta.enable ? 1 : 0 }
        ),
      });
      return id;
    }
    if (await get(meta.object_key)) throw new Error(`对象标识 ${meta.object_key} 已存在`);
    if (App.Schema.BUILTIN_PAGES.includes(meta.object_key)) throw new Error('对象标识与内置页面冲突');
    return App.DB.tx(async () => {
      const r = await App.DB.run(
        'INSERT INTO sys_object_meta(object_key,object_name,description,field_json,enable) VALUES(?,?,?,?,?)',
        [meta.object_key, meta.object_name, meta.description || '', json, meta.enable ? 1 : 0]
      );
      if (meta.createMenu) {
        await App.DB.run(
          'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(0,?,?,?,1,50)',
          [meta.object_name, meta.object_key, 'table']
        );
      }
      await App.Log.add('meta', { objectKey: meta.object_key, recordId: r.lastId, content: `新增对象模型「${meta.object_name}」` });
      return r.lastId;
    });
  }

  async function remove(id) {
    const m = await App.DB.get('SELECT * FROM sys_object_meta WHERE id=?', [id]);
    if (!m) return;
    const cnt = (await App.DB.get('SELECT COUNT(*) AS c FROM sys_object_data WHERE object_key=?', [m.object_key])).c;
    if (Number(cnt) > 0) throw new Error(`「${m.object_name}」下还有 ${cnt} 条数据，请先清空数据再删除对象`);
    await App.DB.tx(async () => {
      await App.DB.run('DELETE FROM sys_menu WHERE menu_key=? AND is_custom_object=1', [m.object_key]);
      await App.DB.run('DELETE FROM sys_object_meta WHERE id=?', [id]);
      await App.Log.add('meta', { objectKey: m.object_key, recordId: id, content: `删除对象模型「${m.object_name}」` });
    });
  }

  /* ---------- 页面 ---------- */
  function fieldRowHtml(f, i) {
    const { esc } = App.UI;
    f = f || { type: 'text', show_table: true };
    return `<tr data-row="${i}">
      <td><input class="input" name="label" value="${esc(f.label || '')}" placeholder="如：药品名称" data-auto-key="field_key"></td>
      <td><input class="input" name="field_key" value="${esc(f.field_key || '')}" placeholder="如：name（自动生成）"></td>
      <td><select class="input" name="type">${Object.entries(FIELD_TYPES).map(([k, v]) =>
        `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td><input class="input" name="options" value="${esc((f.options || []).join(','))}" placeholder="下拉选项，逗号分隔"></td>
      <td class="center"><input type="checkbox" name="required" ${f.required ? 'checked' : ''}></td>
      <td class="center"><input type="checkbox" name="show_table" ${f.show_table !== false ? 'checked' : ''}></td>
      <td><input class="input input-sm" type="number" name="width" value="${esc(f.width || '')}" min="40"></td>
      <td class="nowrap">
        <button type="button" class="link" data-fact="up">↑</button>
        <button type="button" class="link" data-fact="down">↓</button>
        <button type="button" class="link link-danger" data-fact="del">删除</button></td></tr>`;
  }

  function openEditor(meta, onSaved) {
    const { esc } = App.UI;
    const isNew = !meta;
    meta = meta || { object_key: '', object_name: '', description: '', fields: [], enable: 1 };
    const body = document.createElement('div');
    body.innerHTML = `<form class="form form-grid">
        <label>对象名称<input class="input" name="object_name" value="${esc(meta.object_name)}" placeholder="如：药品档案" data-auto-key="object_key"></label>
        <label>对象标识<input class="input" name="object_key" value="${esc(meta.object_key)}" ${isNew ? '' : 'disabled'} placeholder="自动生成，可修改"></label>
        <label class="span-2">备注<input class="input" name="description" value="${esc(meta.description || '')}"></label>
        <label class="inline"><input type="checkbox" name="enable" ${meta.enable ? 'checked' : ''}> 启用</label>
        ${isNew ? '<label class="inline"><input type="checkbox" name="createMenu" checked> 同时创建侧边菜单</label>' : ''}
      </form>
      <h4>字段配置</h4>
      <div class="table-wrap"><table class="table table-edit"><thead><tr>
        <th>显示名称</th><th>字段标识</th><th>类型</th><th>选项</th><th>必填</th><th>列表展示</th><th>列宽</th><th></th>
      </tr></thead><tbody>${(meta.fields.length ? meta.fields : [null]).map(fieldRowHtml).join('')}</tbody></table></div>
      <button type="button" class="btn btn-sm" data-fact="add">+ 添加字段</button>`;
    const tbody = body.querySelector('tbody');

    // 自动生成标识（包括表格行内的字段）
    body.addEventListener('input', (e) => {
      const autoKeyTarget = e.target.dataset.autoKey;
      if (!autoKeyTarget) return;
      const tr = e.target.closest('tr');
      const keyInput = tr ? tr.querySelector(`[name="${autoKeyTarget}"]`) : body.querySelector(`[name="${autoKeyTarget}"]`);
      if (!keyInput || keyInput.disabled) return;
      // 只有标识为空或之前是自动生成的才更新
      if (!keyInput.value || keyInput.dataset.autoGenerated !== 'false') {
        const generated = nameToKey(e.target.value);
        keyInput.value = generated;
        keyInput.dataset.autoGenerated = 'true';
        // 触发标识验证
        if (keyInput.name === 'object_key' && isNew) {
          keyInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    });

    // 手动修改标识后，标记为非自动生成（使用 change 事件而非 input，避免冲突）
    body.addEventListener('change', (e) => {
      if ((e.target.name === 'object_key' || e.target.name === 'field_key') && e.target.dataset.autoGenerated !== 'true') {
        e.target.dataset.autoGenerated = 'false';
      }
    });

    // 对象标识实时验证
    if (isNew) {
      const keyInput = body.querySelector('[name="object_key"]');
      const keyLabel = keyInput.closest('label');
      let checkTimeout;
      keyInput.addEventListener('input', () => {
        clearTimeout(checkTimeout);
        const val = keyInput.value.trim();
        if (!val) {
          keyInput.style.borderColor = '';
          keyLabel.style.color = '';
          delete keyInput.dataset.error;
          return;
        }
        // 格式验证
        if (!KEY_RE.test(val)) {
          keyInput.style.borderColor = 'var(--danger)';
          keyLabel.style.color = 'var(--danger)';
          keyInput.dataset.error = '格式错误（小写字母开头，只能包含字母、数字、下划线）';
          return;
        }
        // 内置页面冲突检查
        if (App.Schema.BUILTIN_PAGES.includes(val)) {
          keyInput.style.borderColor = 'var(--danger)';
          keyLabel.style.color = 'var(--danger)';
          keyInput.dataset.error = '与内置页面冲突';
          return;
        }
        // 数据库重复检查（防抖）
        checkTimeout = setTimeout(async () => {
          const exists = await get(val);
          if (exists) {
            keyInput.style.borderColor = 'var(--danger)';
            keyLabel.style.color = 'var(--danger)';
            keyInput.dataset.error = `标识已存在（对象：${exists.object_name}）`;
          } else {
            keyInput.style.borderColor = 'var(--success)';
            keyLabel.style.color = 'var(--success)';
            delete keyInput.dataset.error;
          }
        }, 300);
      });
    }

    body.addEventListener('click', (e) => {
      const act = e.target.dataset.fact;
      if (!act) return;
      const tr = e.target.closest('tr');
      if (act === 'add') tbody.insertAdjacentHTML('beforeend', fieldRowHtml(null, tbody.children.length));
      if (act === 'del') tr.remove();
      if (act === 'up' && tr.previousElementSibling) tr.parentNode.insertBefore(tr, tr.previousElementSibling);
      if (act === 'down' && tr.nextElementSibling) tr.parentNode.insertBefore(tr.nextElementSibling, tr);
    });

    App.UI.modal({
      title: isNew ? '新增对象模型' : `编辑对象模型：${meta.object_name}`,
      wide: true,
      body,
      onOk: async () => {
        const form = body.querySelector('form');
        const objectKey = isNew ? form.object_key.value.trim() : meta.object_key;

        // 新增时验证对象标识
        if (isNew) {
          const keyInput = form.object_key;
          if (keyInput.dataset.error) {
            App.UI.toast(keyInput.dataset.error, 'error');
            keyInput.focus();
            return false;
          }
          if (!objectKey) {
            App.UI.toast('对象标识不能为空', 'error');
            keyInput.focus();
            return false;
          }
          if (!KEY_RE.test(objectKey)) {
            App.UI.toast('对象标识格式错误（小写字母开头，只能包含字母、数字、下划线）', 'error');
            keyInput.focus();
            return false;
          }
        }

        const fields = [...tbody.querySelectorAll('tr')].map((tr) => {
          const v = (n) => tr.querySelector(`[name=${n}]`);
          return {
            field_key: v('field_key').value.trim(), label: v('label').value.trim(), type: v('type').value,
            options: v('options').value, required: v('required').checked, show_table: v('show_table').checked,
            width: v('width').value,
          };
        }).filter((f) => f.field_key || f.label);
        const data = {
          object_key: objectKey,
          object_name: form.object_name.value.trim(),
          description: form.description.value.trim(),
          enable: form.enable.checked,
          createMenu: isNew && form.createMenu.checked,
          fields,
        };
        await save(data, isNew ? null : meta.id);
        App.UI.toast('已保存', 'success');
        onSaved();
      },
    });
  }

  async function renderPage(container) {
    const { esc, fmtTime, toast } = App.UI;
    container.innerHTML = `
      <div class="page-header"><h2>对象模型管理</h2>
        <button class="btn btn-primary" data-act="add">+ 新增对象</button></div>
      <p class="muted">定义业务对象和字段后，在“菜单配置”里绑定菜单，即可获得完整的增删改查页面。</p>
      <div class="table-wrap"><table class="table"><thead><tr>
        <th>对象标识</th><th>对象名称</th><th>字段数</th><th>数据量</th><th>状态</th><th>更新时间</th><th>操作</th>
      </tr></thead><tbody></tbody></table></div>`;
    const tbody = container.querySelector('tbody');
    let metas = [];

    async function load() {
      metas = await list();
      const counts = Object.fromEntries((await App.DB.all(
        'SELECT object_key, COUNT(*) AS c FROM sys_object_data GROUP BY object_key')).map((r) => [r.object_key, r.c]));
      tbody.innerHTML = metas.length ? metas.map((m, i) => `<tr>
          <td><code>${esc(m.object_key)}</code></td><td>${esc(m.object_name)}</td><td>${m.fields.length}</td>
          <td>${counts[m.object_key] || 0}</td>
          <td>${m.enable ? '<span class="tag tag-success">启用</span>' : '<span class="tag">停用</span>'}</td>
          <td>${esc(fmtTime(m.updated_at))}</td>
          <td class="nowrap"><button class="link" data-edit="${i}">编辑</button>
            <button class="link" data-open="${esc(m.object_key)}">数据</button>
            <button class="link link-danger" data-del="${i}">删除</button></td></tr>`).join('')
        : '<tr><td colspan="7" class="empty">还没有业务对象，点击右上角新增</td></tr>';
    }

    container.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.dataset.act === 'add') openEditor(null, async () => { await load(); App.Main.refreshSidebar(); });
      if (t.dataset.edit !== undefined) openEditor(metas[Number(t.dataset.edit)], async () => { await load(); App.Main.refreshSidebar(); });
      if (t.dataset.open) App.Main.navigate(t.dataset.open);
      if (t.dataset.del !== undefined) {
        const m = metas[Number(t.dataset.del)];
        if (!(await App.UI.confirm(`确定删除对象模型「${m.object_name}」？关联菜单也会删除。`))) return;
        try {
          await remove(m.id);
          toast('已删除', 'success');
          await load();
          App.Main.refreshSidebar();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
    await load();
  }

  App.Meta = { FIELD_TYPES, KEY_RE, normalizeFields, validateMeta, list, get, save, remove, renderPage };
})();
