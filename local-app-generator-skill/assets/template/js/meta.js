/*
 * 自定义对象元数据（sys_object_meta）。
 *   object_type: main（独立对象，可挂菜单）| detail（明细对象，通过 parent_key 挂在主对象下，只在主对象表单里编辑）
 *   field_json:  字段数组 { field_key, label, type, required, show_table, width, readonly,
 *                options(select), maxSize(file), ref_object/ref_display_field/cascade_fields(reference), formula(number) }
 *   rules_json:  汇总规则 [{ type: sum|count, target, detail, field }]，从明细汇总到主对象字段
 *   display_field: 被其他对象关联时下拉框里显示的字段
 *   min_rows:    明细对象最少行数（0 表示可以不填明细）
 * 规范化与校验统一交给 App.Model（与 scaffold.js 共用），这里只负责存取和界面。
 */
(function () {
  const App = (window.App = window.App || {});

  // 字段类型的显示名称；类型集合、标识规则以 App.Model 为准
  const FIELD_TYPES = {
    text: '文本', number: '数字', date: '日期', select: '下拉单选', textarea: '多行文本', switch: '开关', file: '附件', reference: '关联对象',
  };
  const KEY_RE = App.Model.KEY_RE;

  /* ---------- 名称转标识：中文拼音/英文 snake_case ---------- */
  function nameToKey(name) {
    if (!name) return '';
    name = name.trim();
    if (/^[a-zA-Z\s]+$/.test(name)) return name.toLowerCase().split(/\s+/).join('_').slice(0, 40);
    if (typeof pinyinPro !== 'undefined' && pinyinPro.pinyin) {
      try {
        const arr = pinyinPro.pinyin(name, { toneType: 'none', type: 'array' });
        const result = arr.map((py) => py.toLowerCase().replace(/[^a-z]/g, '')).filter(Boolean);
        if (result.length) return result.join('_').slice(0, 40);
      } catch (e) {
        console.warn('pinyin-pro 转换失败:', e);
      }
    }
    return name.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_{2,}/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'obj';
  }

  function parseJson(s, fallback) {
    try { return JSON.parse(s || ''); } catch (e) { return fallback; }
  }

  /** 数据库行 → meta 对象 */
  function rowToMeta(row) {
    return {
      id: row.id,
      object_key: row.object_key,
      object_name: row.object_name,
      description: row.description || '',
      object_type: row.object_type === 'detail' ? 'detail' : 'main',
      parent_key: row.parent_key || null,
      display_field: row.display_field || '',
      fields: parseJson(row.field_json, []),
      rules: parseJson(row.rules_json, []),
      min_rows: Number(row.min_rows) || 0,
      enable: Number(row.enable) !== 0,
      lock_when: parseJson(row.lock_when, null),
      triggers: parseJson(row.triggers, null),
      print: parseJson(row.print, null),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  /** 交给 Model 规范化（补默认值、推断 display_field），保留 id 等存储字段 */
  function normalize(meta) {
    const n = App.Model.normalizeObject(meta);
    return { ...n, id: meta.id, created_at: meta.created_at, updated_at: meta.updated_at };
  }

  async function list() {
    const rows = await App.DB.all('SELECT * FROM sys_object_meta ORDER BY id');
    return rows.map(rowToMeta);
  }

  /** 某个主对象下的明细对象 */
  async function details(parentKey) {
    const rows = await App.DB.all("SELECT * FROM sys_object_meta WHERE parent_key=? AND object_type='detail' ORDER BY id", [parentKey]);
    return rows.map(rowToMeta);
  }

  /** 读取对象；主对象附带 details 数组，明细对象附带 parent { object_key, object_name } */
  async function get(objectKey) {
    const row = await App.DB.get('SELECT * FROM sys_object_meta WHERE object_key=?', [objectKey]);
    if (!row) return null;
    const meta = rowToMeta(row);
    if (meta.object_type === 'main') {
      // 停用的明细对象不在表单里出现，它的汇总规则也随之跳过（见 Model.applyRules）
      meta.details = (await details(objectKey)).filter((d) => d.enable);
    } else if (meta.parent_key) {
      const p = await App.DB.get('SELECT object_key, object_name FROM sys_object_meta WHERE object_key=?', [meta.parent_key]);
      if (p) meta.parent = { object_key: p.object_key, object_name: p.object_name };
    }
    return meta;
  }

  async function dataCount(objectKey) {
    return Number((await App.DB.get('SELECT COUNT(*) AS c FROM sys_object_data WHERE object_key=?', [objectKey])).c);
  }

  /**
   * 校验 meta 本身，以及与它相关的对象（父对象的汇总规则、关联到它的字段），
   * 避免改了明细字段后父对象的规则悄悄失效。
   */
  function checkWithRelated(meta, allMetas) {
    const testList = allMetas.filter((m) => m.object_key !== meta.object_key).map(normalize);
    testList.push(meta);
    App.Model.checkObject(meta, testList);
    for (const other of testList) {
      if (other === meta) continue;
      const related = other.object_key === meta.parent_key
        || other.rules.some((r) => r.detail === meta.object_key)
        || other.fields.some((f) => f.type === 'reference' && f.ref_object === meta.object_key);
      if (related) App.Model.checkObject(other, testList);
    }
  }

  async function save(input, id) {
    const fields = (input.fields || []).filter((f) => f.field_key || f.label);
    if (!fields.length) throw new Error('至少配置一个字段');
    const meta = normalize({ ...input, fields });
    if (!id && App.Schema.BUILTIN_PAGES.includes(meta.object_key)) throw new Error('对象标识与内置页面冲突');

    const allMetas = await list();
    checkWithRelated(meta, allMetas);

    // 检查触发器引用的字段是否被删除或改类型
    if (id) {
      const oldRow = await App.DB.get('SELECT * FROM sys_object_meta WHERE id=?', [id]);
      if (oldRow) {
        const old = rowToMeta(oldRow);
        // 收集所有引用当前对象作为触发器目标的其他对象
        for (const other of allMetas) {
          if (!other.triggers) continue;
          for (const tr of other.triggers) {
            const refField = other.fields.find((f) => f.field_key === tr.ref_field);
            if (!refField || refField.ref_object !== meta.object_key) continue;
            // 这个触发器的目标字段在当前对象上
            const targetKey = tr.target_field;
            const oldField = old.fields.find((f) => f.field_key === targetKey);
            const newField = meta.fields.find((f) => f.field_key === targetKey);
            if (oldField && !newField) {
              throw new Error(`字段「${targetKey}」被对象「${other.object_name}」的触发器引用为目标字段，不能删除`);
            }
            if (oldField && newField && oldField.type !== newField.type) {
              throw new Error(`字段「${targetKey}」被对象「${other.object_name}」的触发器引用为目标字段，不能改变类型`);
            }
          }
        }
      }
    }

    const fieldJson = JSON.stringify(meta.fields);
    const rulesJson = JSON.stringify(meta.rules);
    return App.DB.tx(async () => {
      if (id) {
        const oldRow = await App.DB.get('SELECT * FROM sys_object_meta WHERE id=?', [id]);
        if (!oldRow) throw new Error('对象不存在');
        const old = rowToMeta(oldRow);
        if (old.object_key !== meta.object_key) throw new Error('对象标识创建后不能修改');
        if ((await dataCount(meta.object_key)) > 0) {
          if (old.object_type !== meta.object_type) throw new Error('已有数据，不能修改对象类型');
          if (old.parent_key !== meta.parent_key) throw new Error('已有数据，不能修改所属主对象');
        }
        if (old.object_type === 'main' && meta.object_type === 'detail' && allMetas.some((m) => m.parent_key === meta.object_key)) {
          throw new Error('该对象下还有明细对象，不能改为明细对象');
        }
        await App.DB.run(
          'UPDATE sys_object_meta SET object_name=?,description=?,field_json=?,object_type=?,parent_key=?,display_field=?,rules_json=?,min_rows=?,enable=?,lock_when=?,triggers=?,print=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',
          [meta.object_name, meta.description, fieldJson, meta.object_type, meta.parent_key, meta.display_field, rulesJson, meta.min_rows || 0, meta.enable ? 1 : 0,
           meta.lock_when ? JSON.stringify(meta.lock_when) : null,
           meta.triggers ? JSON.stringify(meta.triggers) : null,
           meta.print ? JSON.stringify(meta.print) : null, id]
        );
        // 改成明细对象后不能再挂菜单
        if (meta.object_type === 'detail') await App.DB.run('DELETE FROM sys_menu WHERE menu_key=? AND is_custom_object=1', [meta.object_key]);
        const pick = (m) => ({ object_name: m.object_name, description: m.description, object_type: m.object_type, parent_key: m.parent_key,
          display_field: m.display_field, min_rows: m.min_rows || 0, fields: m.fields, rules: m.rules, enable: m.enable });
        await App.Log.add('meta', { objectKey: meta.object_key, recordId: id, content: `修改对象模型「${meta.object_name}」`, diff: App.Log.diff(pick(old), pick(meta)) });
        return id;
      }
      if (await App.DB.get('SELECT id FROM sys_object_meta WHERE object_key=?', [meta.object_key])) {
        throw new Error(`对象标识「${meta.object_key}」已存在`);
      }
      const r = await App.DB.run(
        'INSERT INTO sys_object_meta(object_key,object_name,description,field_json,object_type,parent_key,display_field,rules_json,min_rows,enable,lock_when,triggers,print) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [meta.object_key, meta.object_name, meta.description, fieldJson, meta.object_type, meta.parent_key, meta.display_field, rulesJson, meta.min_rows || 0, meta.enable ? 1 : 0,
         meta.lock_when ? JSON.stringify(meta.lock_when) : null,
         meta.triggers ? JSON.stringify(meta.triggers) : null,
         meta.print ? JSON.stringify(meta.print) : null]
      );
      if (meta.object_type === 'main' && input.createMenu) {
        await App.DB.run(
          'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(0,?,?,?,1,50)',
          [meta.object_name, meta.object_key, 'table']
        );
      }
      await App.Log.add('meta', { objectKey: meta.object_key, recordId: r.lastId, content: `新增对象模型「${meta.object_name}」` });
      return r.lastId;
    });
    // 保存后同步索引
    await App.Schema.syncIndexes();
  }

  async function remove(id) {
    const row = await App.DB.get('SELECT * FROM sys_object_meta WHERE id=?', [id]);
    if (!row) return;
    const m = rowToMeta(row);
    const cnt = await dataCount(m.object_key);
    if (cnt > 0) throw new Error(`「${m.object_name}」下还有 ${cnt} 条数据，请先清空数据再删除对象`);

    const allMetas = await list();
    const children = allMetas.filter((o) => o.parent_key === m.object_key);
    if (children.length) throw new Error(`「${m.object_name}」还有明细对象「${children.map((c) => c.object_name).join('、')}」，请先删除明细对象`);
    for (const other of allMetas) {
      if (other.object_key === m.object_key) continue;
      const refField = other.fields.find((f) => f.type === 'reference' && f.ref_object === m.object_key);
      if (refField) throw new Error(`「${m.object_name}」被「${other.object_name}」的字段「${refField.label}」关联，不能删除`);
      if (other.rules.some((r) => r.detail === m.object_key)) throw new Error(`「${m.object_name}」被「${other.object_name}」的汇总规则引用，请先删除该规则`);
    }

    await App.DB.tx(async () => {
      await App.DB.run('DELETE FROM sys_menu WHERE menu_key=? AND is_custom_object=1', [m.object_key]);
      await App.DB.run('DELETE FROM sys_object_meta WHERE id=?', [id]);
      await App.Log.add('meta', { objectKey: m.object_key, recordId: id, content: `删除对象模型「${m.object_name}」` });
    });
  }

  /* ---------- 编辑器 ---------- */
  function cascadeToString(cascade) {
    return Object.entries(cascade || {}).map(([k, v]) => `${k}=${v}`).join(', ');
  }

  function stringToCascade(str) {
    const out = {};
    String(str || '').split(/[,，]/).forEach((pair) => {
      const [src, tgt] = pair.split(/[=:：]/).map((s) => s.trim());
      if (src && tgt) out[src] = tgt;
    });
    return out;
  }

  function fieldRowHtml(f, mainMetas) {
    const { esc } = App.UI;
    f = f || { type: 'text', show_table: true };
    const hide = (t) => (f.type === t ? '' : 'hidden');
    // 已隐藏（deprecated）字段：spec 删除后保留定义和历史数据，可在这里恢复显示
    const hiddenTag = f.deprecated
      ? `<div class="field-hidden-tag"><span class="tag">已隐藏</span> <button type="button" class="link" data-fact="restore" title="恢复后重新出现在表单、列表和导出中">恢复</button></div>`
      : '';
    return `<tr ${f.deprecated ? 'data-deprecated="1" class="row-deprecated"' : ''}>
      <td><input class="input" name="label" value="${esc(f.label || '')}" placeholder="如：药品名称" data-auto-key="field_key">${hiddenTag}</td>
      <td><input class="input" name="field_key" value="${esc(f.field_key || '')}" placeholder="自动生成"></td>
      <td><select class="input" name="type">${Object.entries(FIELD_TYPES).map(([k, v]) =>
        `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td class="field-config">
        <input class="input" name="options" data-for="select" ${hide('select')} value="${esc((f.options || []).join(','))}" placeholder="选项，逗号分隔">
        <div class="config-reference" data-for="reference" ${hide('reference')}>
          <select class="input input-sm" name="ref_object"><option value="">选择关联对象</option>
            ${mainMetas.map((o) => `<option value="${esc(o.object_key)}" ${f.ref_object === o.object_key ? 'selected' : ''}>${esc(o.object_name)}</option>`).join('')}</select>
          <input class="input input-sm" name="ref_display_field" value="${esc(f.ref_display_field || '')}" placeholder="显示字段（默认取对象的显示字段）">
          <input class="input input-sm" name="cascade_fields" value="${esc(cascadeToString(f.cascade_fields))}" placeholder="带出：price=unit_price">
        </div>
        <input class="input" name="formula" data-for="number" ${hide('number')} value="${esc(f.formula || '')}" placeholder="公式（可选）：quantity * unit_price">
        <div class="config-file" data-for="file" ${hide('file')}>
          <input class="input input-sm" type="number" name="maxSize" value="${esc(f.maxSize || 5)}" min="1" max="100"> MB
        </div>
      </td>
      <td class="center"><input type="checkbox" name="required" ${f.required ? 'checked' : ''}></td>
      <td class="center"><input type="checkbox" name="show_table" ${f.show_table !== false ? 'checked' : ''}></td>
      <td class="center"><input type="checkbox" name="readonly" ${f.readonly && !f.formula ? 'checked' : ''} title="公式字段和汇总目标自动只读，不用勾选"></td>
      <td><input class="input input-sm" type="number" name="width" value="${esc(f.width || '')}" min="40"></td>
      <td class="nowrap">
        <button type="button" class="link" data-fact="up">↑</button>
        <button type="button" class="link" data-fact="down">↓</button>
        <button type="button" class="link link-danger" data-fact="del">删除</button></td></tr>`;
  }

  function ruleRowHtml(r, detailMetas) {
    const { esc } = App.UI;
    r = r || { type: 'sum' };
    return `<tr>
      <td><input class="input" name="target" value="${esc(r.target || '')}" placeholder="主对象数字字段，如 total_amount"></td>
      <td><select class="input" name="type">
        <option value="sum" ${r.type === 'sum' ? 'selected' : ''}>求和</option>
        <option value="count" ${r.type === 'count' ? 'selected' : ''}>计数</option></select></td>
      <td><select class="input" name="detail"><option value="">选择明细对象</option>
        ${detailMetas.map((o) => `<option value="${esc(o.object_key)}" ${r.detail === o.object_key ? 'selected' : ''}>${esc(o.object_name)}</option>`).join('')}</select></td>
      <td><input class="input" name="field" value="${esc(r.field || '')}" placeholder="明细数字字段，如 subtotal（计数可不填）"></td>
      <td><button type="button" class="link link-danger" data-fact="del">删除</button></td></tr>`;
  }

  function readFieldRow(tr) {
    const v = (n) => tr.querySelector(`[name="${n}"]`);
    const type = v('type').value;
    const f = {
      field_key: v('field_key').value.trim(), label: v('label').value.trim(), type,
      required: v('required').checked, show_table: v('show_table').checked, readonly: v('readonly').checked, width: v('width').value,
    };
    if (type === 'select') f.options = v('options').value;
    if (type === 'reference') {
      f.ref_object = v('ref_object').value;
      f.ref_display_field = v('ref_display_field').value.trim();
      f.cascade_fields = stringToCascade(v('cascade_fields').value);
    }
    if (type === 'number' && v('formula').value.trim()) f.formula = v('formula').value.trim();
    if (type === 'file') f.maxSize = v('maxSize').value;
    if (tr.dataset.deprecated === '1') f.deprecated = true;
    return f;
  }

  /* ---------- 打印扩展：字段用显示名称维护，保存时转成字段标识 ---------- */
  const SPLIT_RE = /[,，、;；\s]+/;
  function fieldLabel(fields, key) {
    const f = (fields || []).find((x) => x.field_key === key);
    return f ? f.label : key;
  }
  function findField(fields, name) {
    const f = fields.find((x) => x.label === name || x.field_key === name);
    if (!f) throw new Error(`打印扩展：找不到字段「${name}」，请填写字段的显示名称`);
    return f.field_key;
  }
  function parseFieldList(str, fields) {
    const names = String(str || '').split(SPLIT_RE).map((x) => x.trim()).filter(Boolean);
    return names.length ? names.map((n) => findField(fields, n)) : undefined;
  }
  /** 签字栏：「客户签字=客户签字字段、接车员签字」，等号后是带出值的字段 */
  function signaturesToText(list, fields) {
    return (list || []).map((s) => (s.field ? `${s.label}=${fieldLabel(fields, s.field)}` : s.label)).join('、');
  }
  function parseSignatures(str, fields) {
    const items = String(str || '').split(/[,，、;；]+/).map((x) => x.trim()).filter(Boolean);
    if (!items.length) return undefined;
    return items.map((it) => {
      const [label, field] = it.split(/[=＝]/).map((x) => x.trim());
      return field ? { label, field: findField(fields, field) } : { label };
    });
  }

  function printSectionHtml(meta, esc) {
    const p = meta.print || {};
    const fields = (meta.fields || []).filter((f) => !f.deprecated);
    const opt = (cur, filter) => `<option value="">不打印</option>${fields.filter(filter || (() => true)).map((f) =>
      `<option value="${esc(f.field_key)}" ${f.field_key === cur ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}`;
    const list = (keys) => esc((keys || []).map((k) => fieldLabel(fields, k)).join('、'));
    return `<details class="print-section" style="margin-top:16px" data-show="main" ${meta.object_type === 'detail' ? 'hidden' : ''}>
      <summary><h4 style="display:inline">打印扩展</h4></summary>
      <p class="hint">单位名称、地址、联系电话在“系统设置 → 单位信息”里统一维护。字段列表填写字段的显示名称，用顿号分隔；下拉选项不超过 6 个时打印成勾选框，多行文本独占一行。新加的字段需先保存对象再在这里选择。</p>
      <form class="form form-grid print-form">
        <label>打印抬头<input class="input" name="p_title" value="${esc(p.title || '')}" placeholder="留空用单位名称"></label>
        <label>表头每行字段数<select class="input" name="p_columns">${[1, 2, 3, 4].map((n) => `<option ${n === (p.columns || 3) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>单号字段（右上角）<select class="input" name="p_no_field">${opt(p.no_field)}</select></label>
        <label>日期字段（左上角）<select class="input" name="p_date_field">${opt(p.date_field)}</select></label>
        <label>合计字段（含大写金额）<select class="input" name="p_total_field">${opt(p.total_field, (f) => f.type === 'number')}</select></label>
        <label>明细最少打印行数<input class="input" type="number" name="p_detail_rows" min="0" max="50" value="${esc(p.detail_rows || 0)}" title="不足时补空行，方便手写"></label>
        <label class="span-2">表头字段<input class="input" name="p_header_fields" value="${list(p.header_fields)}" placeholder="按打印顺序填写，如：顾客姓名、车牌号、车型；留空打印全部字段"></label>
        <label class="span-2">底部左侧字段<input class="input" name="p_bottom_fields" value="${list(p.bottom_fields)}" placeholder="与条款并排，如：外观损坏、燃油表显示"></label>
        <label class="span-2">签字栏<input class="input" name="p_signatures" value="${esc(signaturesToText(p.signatures, fields))}" placeholder="如：客户签字=客户签字、接车员签字=接车员；等号后的字段会带出签名"></label>
        <label class="span-2">条款说明<textarea class="input" name="p_footer" rows="4" placeholder="打印在底部右侧，如车主确认条款">${esc(p.footer || '')}</textarea></label>
        <label class="span-2">底部补充说明<input class="input" name="p_bottom" value="${esc(p.bottom || '')}" placeholder="打印在地址电话之后，如营业时间"></label>
      </form>
    </details>`;
  }

  function readPrintSection(body, prev, fields) {
    const f = body.querySelector('.print-form');
    if (!f) return prev || {};
    const live = fields.filter((x) => !x.deprecated);
    const out = { ...(prev || {}) };
    const set = (k, v) => { if (v === undefined || v === '' || v === null) delete out[k]; else out[k] = v; };
    set('title', f.p_title.value.trim());
    set('columns', Number(f.p_columns.value) || 3);
    set('no_field', f.p_no_field.value);
    set('date_field', f.p_date_field.value);
    set('total_field', f.p_total_field.value);
    set('detail_rows', Number(f.p_detail_rows.value) || undefined);
    set('header_fields', parseFieldList(f.p_header_fields.value, live));
    set('bottom_fields', parseFieldList(f.p_bottom_fields.value, live));
    set('signatures', parseSignatures(f.p_signatures.value, live));
    set('footer', f.p_footer.value.trim());
    set('bottom', f.p_bottom.value.trim());
    return out;
  }

  async function openEditor(meta, onSaved) {
    const { esc } = App.UI;
    const isNew = !meta;
    meta = meta || { object_key: '', object_name: '', description: '', object_type: 'main', parent_key: null, display_field: '', min_rows: 0, fields: [], rules: [], enable: true };
    const allMetas = await list();
    const mainMetas = allMetas.filter((o) => o.object_type === 'main' && o.object_key !== meta.object_key);
    const detailMetas = allMetas.filter((o) => o.object_type === 'detail' && o.parent_key === meta.object_key);
    const isDetail = meta.object_type === 'detail';
    const hasData = !isNew && (await dataCount(meta.object_key)) > 0;
    const lockType = hasData || detailMetas.length > 0;
    const printA4 = meta.print && meta.print.presets && meta.print.presets.includes('a4');
    const printReceipt = meta.print && meta.print.presets && meta.print.presets.includes('receipt80');

    const body = document.createElement('div');
    body.innerHTML = `<form class="form form-grid">
        <label>对象名称<input class="input" name="object_name" value="${esc(meta.object_name)}" placeholder="如：销售订单" data-auto-key="object_key"></label>
        <label>对象标识<input class="input" name="object_key" value="${esc(meta.object_key)}" ${isNew ? '' : 'disabled'} placeholder="自动生成，可修改"></label>
        <label>对象类型<select class="input" name="object_type" ${lockType ? 'disabled' : ''}>
          <option value="main" ${!isDetail ? 'selected' : ''}>独立对象（有自己的菜单和列表）</option>
          <option value="detail" ${isDetail ? 'selected' : ''}>明细对象（在主对象表单里编辑）</option></select></label>
        <label data-show="detail" ${isDetail ? '' : 'hidden'}>所属主对象<select class="input" name="parent_key" ${hasData ? 'disabled' : ''}>
          <option value="">请选择</option>
          ${mainMetas.map((o) => `<option value="${esc(o.object_key)}" ${o.object_key === meta.parent_key ? 'selected' : ''}>${esc(o.object_name)}</option>`).join('')}</select></label>
        <label data-show="detail" ${isDetail ? '' : 'hidden'}>最少明细行数<input class="input" type="number" name="min_rows" min="0" max="100" value="${esc(meta.min_rows || 0)}" title="0 表示保存主记录时可以不填明细"></label>
        <label data-show="main" ${isDetail ? 'hidden' : ''}>显示字段<input class="input" name="display_field" value="${esc(meta.display_field || '')}" placeholder="被关联时显示，默认第一个文本字段"></label>
        <label class="span-2">备注<input class="input" name="description" value="${esc(meta.description || '')}"></label>
        <label class="inline"><input type="checkbox" name="enable" ${meta.enable ? 'checked' : ''}> 启用</label>
        <label class="inline" data-show="main" ${isDetail ? 'hidden' : ''}><input type="checkbox" name="printA4" ${printA4 ? 'checked' : ''}> 启用 A4 打印</label>
        <label class="inline" data-show="main" ${isDetail ? 'hidden' : ''}><input type="checkbox" name="printReceipt" ${printReceipt ? 'checked' : ''}> 启用小票打印</label>
        ${isNew ? '<label class="inline" data-show="main"><input type="checkbox" name="createMenu" checked> 同时创建侧边菜单</label>' : ''}
      </form>
      ${lockType ? `<p class="hint">${hasData ? '已有数据，对象类型和所属主对象不能修改。' : '该对象下有明细对象，不能改为明细对象。'}</p>` : ''}
      <h4>字段配置</h4>
      <p class="hint">数字字段填写公式后自动计算且只读；关联对象可配置“带出”，选中后把关联记录的字段值填到本对象的字段。</p>
      <div class="table-wrap"><table class="table table-edit"><thead><tr>
        <th>显示名称</th><th>字段标识</th><th>类型</th><th>配置</th><th>必填</th><th>列表展示</th><th>只读</th><th>列宽</th><th></th>
      </tr></thead><tbody class="fields-tbody">${(meta.fields.length ? meta.fields : [null]).map((f) => fieldRowHtml(f, mainMetas)).join('')}</tbody></table></div>
      <button type="button" class="btn btn-sm" data-fact="add">+ 添加字段</button>
      <div class="rules-section" data-show="main" ${isDetail ? 'hidden' : ''}>
        <h4>汇总规则</h4>
        <p class="hint">把明细数据汇总到主对象的数字字段，例如“总金额 = 订单明细.小计 求和”。目标字段会自动变为只读。</p>
        ${detailMetas.length ? `<div class="table-wrap"><table class="table table-edit"><thead><tr>
            <th>目标字段</th><th>汇总方式</th><th>明细对象</th><th>明细字段</th><th></th>
          </tr></thead><tbody class="rules-tbody">${(meta.rules || []).map((r) => ruleRowHtml(r, detailMetas)).join('')}</tbody></table></div>
          <button type="button" class="btn btn-sm" data-fact="add-rule">+ 添加规则</button>`
        : `<p class="hint rules-hint">${isNew ? '先保存本对象，再新建“明细对象”并选择本对象为所属主对象，之后回来配置汇总规则。' : '还没有明细对象。新建一个明细对象并选择本对象为所属主对象后，可在这里配置汇总规则。'}</p>`}
      </div>
      ${printSectionHtml(meta, esc)}`;
    const fieldsTbody = body.querySelector('.fields-tbody');
    fieldsTbody.addEventListener('click', (e) => {
      if (e.target.dataset.fact !== 'restore') return;
      const tr = e.target.closest('tr');
      delete tr.dataset.deprecated;
      tr.classList.remove('row-deprecated');
      const tag = tr.querySelector('.field-hidden-tag');
      if (tag) tag.remove();
      App.UI.toast('已恢复，保存后生效', 'info');
    });
    const rulesTbody = body.querySelector('.rules-tbody');

    // 名称 → 标识自动生成（对象标识和每行字段标识）
    body.addEventListener('input', (e) => {
      const target = e.target.dataset.autoKey;
      if (!target) return;
      const tr = e.target.closest('tr');
      const keyInput = tr ? tr.querySelector(`[name="${target}"]`) : body.querySelector(`[name="${target}"]`);
      if (!keyInput || keyInput.disabled) return;
      if (!keyInput.value || keyInput.dataset.autoGenerated !== 'false') {
        keyInput.value = nameToKey(e.target.value);
        keyInput.dataset.autoGenerated = 'true';
        if (keyInput.name === 'object_key') keyInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    body.addEventListener('change', (e) => {
      const t = e.target;
      if ((t.name === 'object_key' || t.name === 'field_key') && t.dataset.autoGenerated !== 'true') t.dataset.autoGenerated = 'false';
      // 字段类型切换：只显示该类型的配置项
      if (t.name === 'type' && t.closest('.fields-tbody')) {
        t.closest('tr').querySelectorAll('[data-for]').forEach((el) => { el.hidden = el.dataset.for !== t.value; });
      }
      // 对象类型切换
      if (t.name === 'object_type') {
        body.querySelectorAll('[data-show]').forEach((el) => { el.hidden = el.dataset.show !== t.value; });
      }
    });

    // 对象标识实时校验
    if (isNew) {
      const keyInput = body.querySelector('[name="object_key"]');
      const keyLabel = keyInput.closest('label');
      let timer;
      const mark = (err) => {
        keyInput.style.borderColor = err ? 'var(--danger)' : 'var(--success)';
        keyLabel.style.color = err ? 'var(--danger)' : 'var(--success)';
        if (err) keyInput.dataset.error = err; else delete keyInput.dataset.error;
      };
      keyInput.addEventListener('input', () => {
        clearTimeout(timer);
        const val = keyInput.value.trim();
        if (!val) { keyInput.style.borderColor = ''; keyLabel.style.color = ''; delete keyInput.dataset.error; return; }
        if (!KEY_RE.test(val)) return mark('对象标识格式错误（小写字母开头，只能包含小写字母、数字、下划线）');
        if (App.Schema.BUILTIN_PAGES.includes(val)) return mark('对象标识与内置页面冲突');
        timer = setTimeout(async () => {
          const exists = await App.DB.get('SELECT object_name FROM sys_object_meta WHERE object_key=?', [val]);
          mark(exists ? `对象标识已存在（对象：${exists.object_name}）` : null);
        }, 300);
      });
    }

    body.addEventListener('click', (e) => {
      const act = e.target.dataset.fact;
      if (!act) return;
      const tr = e.target.closest('tr');
      if (act === 'add') fieldsTbody.insertAdjacentHTML('beforeend', fieldRowHtml(null, mainMetas));
      if (act === 'add-rule' && rulesTbody) rulesTbody.insertAdjacentHTML('beforeend', ruleRowHtml(null, detailMetas));
      if (act === 'del' && tr) tr.remove();
      if (act === 'up' && tr && tr.previousElementSibling) tr.parentNode.insertBefore(tr, tr.previousElementSibling);
      if (act === 'down' && tr && tr.nextElementSibling) tr.parentNode.insertBefore(tr.nextElementSibling, tr);
    });

    App.UI.modal({
      title: isNew ? '新增对象模型' : `编辑对象模型：${meta.object_name}`,
      wide: true,
      body,
      onOk: async () => {
        const form = body.querySelector('form');
        const keyInput = form.object_key;
        if (isNew && keyInput.dataset.error) {
          keyInput.focus();
          throw new Error(keyInput.dataset.error);
        }
        const objectType = form.object_type.value;
        const editedFields = [...fieldsTbody.querySelectorAll('tr')].map(readFieldRow);
        const data = {
          object_key: isNew ? keyInput.value.trim() : meta.object_key,
          object_name: form.object_name.value.trim(),
          description: form.description.value.trim(),
          object_type: objectType,
          parent_key: objectType === 'detail' ? form.parent_key.value : null,
          display_field: objectType === 'main' ? form.display_field.value.trim() : '',
          min_rows: objectType === 'detail' ? Number(form.min_rows.value) || 0 : 0,
          enable: form.enable.checked,
          createMenu: isNew && objectType === 'main' && form.createMenu.checked,
          print: objectType === 'main' ? {
            ...readPrintSection(body, meta && meta.print, editedFields),
            presets: [
              form.printA4.checked ? 'a4' : null,
              form.printReceipt.checked ? 'receipt80' : null,
            ].filter(Boolean),
          } : null,
          fields: editedFields,
          rules: objectType === 'main' && rulesTbody
            ? [...rulesTbody.querySelectorAll('tr')].map((tr) => {
              const v = (n) => tr.querySelector(`[name="${n}"]`).value.trim();
              return { target: v('target'), type: v('type'), detail: v('detail'), field: v('field') };
            }).filter((r) => r.target || r.detail || r.field)
            : [],
        };
        if (objectType === 'detail' && !data.parent_key) throw new Error('请选择明细对象所属的主对象');
        await save(data, isNew ? null : meta.id);
        App.UI.toast('已保存', 'success');
        await onSaved();
      },
    });
  }

  /* ---------- 页面 ---------- */
  async function renderPage(container) {
    const { esc, fmtTime, toast } = App.UI;
    container.innerHTML = `
      <div class="page-header"><h2>对象模型管理</h2>
        <button class="btn btn-primary" data-act="add">+ 新增对象</button></div>
      <p class="muted">定义业务对象和字段后，在“菜单配置”里绑定菜单，即可获得完整的增删改查页面。订单这类“一单多行”的业务，先建主对象，再建明细对象并选择所属主对象。</p>
      <div class="table-wrap"><table class="table"><thead><tr>
        <th>对象标识</th><th>对象名称</th><th>类型</th><th>字段数</th><th>数据量</th><th>状态</th><th>更新时间</th><th>操作</th>
      </tr></thead><tbody></tbody></table></div>`;
    const tbody = container.querySelector('tbody');
    let metas = [];

    async function load() {
      metas = await list();
      const counts = Object.fromEntries((await App.DB.all(
        'SELECT object_key, COUNT(*) AS c FROM sys_object_data GROUP BY object_key')).map((r) => [r.object_key, r.c]));
      const typeLabel = (m) => {
        if (m.object_type === 'detail') {
          const p = metas.find((x) => x.object_key === m.parent_key);
          return `明细 → ${p ? p.object_name : m.parent_key}`;
        }
        const n = metas.filter((x) => x.parent_key === m.object_key).length;
        return n ? `主对象（${n} 个明细）` : '独立对象';
      };
      tbody.innerHTML = metas.length ? metas.map((m, i) => `<tr>
          <td><code>${esc(m.object_key)}</code></td><td>${esc(m.object_name)}</td><td>${esc(typeLabel(m))}</td>
          <td>${m.fields.filter((f) => !f.deprecated).length}${m.fields.some((f) => f.deprecated) ? ` <span class="muted">（已隐藏 ${m.fields.filter((f) => f.deprecated).length}）</span>` : ''}</td><td>${counts[m.object_key] || 0}</td>
          <td>${m.enable ? '<span class="tag tag-success">启用</span>' : '<span class="tag">停用</span>'}</td>
          <td>${esc(fmtTime(m.updated_at))}</td>
          <td class="nowrap"><button class="link" data-edit="${i}">编辑</button>
            ${m.object_type === 'main' ? `<button class="link" data-open="${esc(m.object_key)}">数据</button>` : ''}
            <button class="link link-danger" data-del="${i}">删除</button></td></tr>`).join('')
        : '<tr><td colspan="8" class="empty">还没有业务对象，点击右上角新增</td></tr>';
    }

    const reload = async () => { await load(); App.Main.refreshSidebar(); };
    container.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (t.dataset.act === 'add') await openEditor(null, reload);
        if (t.dataset.edit !== undefined) await openEditor(metas[Number(t.dataset.edit)], reload);
        if (t.dataset.open) App.Main.navigate(t.dataset.open);
        if (t.dataset.del !== undefined) {
          const m = metas[Number(t.dataset.del)];
          if (!(await App.UI.confirm(`确定删除对象模型「${m.object_name}」？关联菜单也会删除。`))) return;
          await remove(m.id);
          toast('已删除', 'success');
          await reload();
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    await load();
  }

  App.Meta = { FIELD_TYPES, KEY_RE, nameToKey, list, get, details, save, remove, renderPage };
})();
