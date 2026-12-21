/*
 * 数据模型：配置规范化、验证、公式计算。
 * 供 scaffold.js (Node) 和浏览器共用（UMD）。
 */
(function (root) {
  const Formula = root && root.App ? root.App.Formula : require('./formula.js');

  const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
  const FIELD_TYPES = ['text', 'number', 'date', 'select', 'textarea', 'switch', 'file', 'reference'];
  const BUILTIN_PAGES = ['object_meta', 'menu_setting', 'user_setting', 'system_setting', 'operation_log', 'dashboard'];
  const RESERVED = ['id', 'created_at', 'updated_at', 'creator', 'object_key', 'data_json', 'parent_id'];

  /** 规范化字段定义 */
  function normalizeField(f) {
    const type = FIELD_TYPES.includes(f.type) ? f.type : 'text';
    const field = {
      field_key: String(f.field_key || '').trim(),
      label: String(f.label || f.field_key || '').trim(),
      type,
      required: !!f.required,
      show_table: f.show_table !== false,
      width: f.width ? Number(f.width) || null : null,
      readonly: !!f.readonly,
      indexed: !!f.indexed,
    };

    if (type === 'select') {
      field.options = Array.isArray(f.options) ? f.options : String(f.options || '').split(/[,，\n]/).map(s => s.trim()).filter(Boolean);
    }
    if (type === 'file') {
      field.maxSize = Number(f.maxSize) || 5;
    }
    if (type === 'reference') {
      field.ref_object = String(f.ref_object || '').trim();
      field.ref_display_field = String(f.ref_display_field || '').trim();
      const cascade = f.cascade_fields || {};
      field.cascade_fields = typeof cascade === 'string' ? parseCascade(cascade) : cascade;
    }
    if (type === 'number' && f.formula) {
      field.formula = String(f.formula).trim();
      field.readonly = true;
    }
    // 软隐藏：spec 删除字段后保留定义和历史数据，只是不再显示
    if (f.deprecated) field.deprecated = true;

    return field;
  }

  function parseCascade(str) {
    const out = {};
    String(str).split(/[,，]/).forEach(pair => {
      const [src, tgt] = pair.split(/[=:：]/).map(s => s.trim());
      if (src && tgt) out[src] = tgt;
    });
    return out;
  }

  /** 规范化对象定义 */
  function normalizeObject(obj) {
    const o = {
      object_key: String(obj.object_key || '').trim(),
      object_name: String(obj.object_name || '').trim(),
      description: String(obj.description || '').trim(),
      object_type: obj.object_type === 'detail' ? 'detail' : 'main',
      parent_key: obj.object_type === 'detail' ? String(obj.parent_key || '').trim() : null,
      fields: (obj.fields || []).map(normalizeField),
      rules: Array.isArray(obj.rules) ? obj.rules : [],
      enable: obj.enable !== false,
      menu: obj.menu !== false ? (obj.menu || {}) : false,
      sampleData: obj.sampleData || [],
    };

    // 明细对象最少行数：0 表示可以不填明细（如工单处理记录），1 表示至少一行（如订单明细）
    if (o.object_type === 'detail') o.min_rows = Math.max(0, parseInt(obj.min_rows, 10) || 0);

    // 未指定 display_field 时取第一个文本字段
    o.display_field = obj.display_field || o.fields.find(f => f.type === 'text')?.field_key || o.fields[0]?.field_key || '';

    // 状态锁：lock_when = { <field_key>: [values...] }，只允许一个字段
    if (obj.lock_when && typeof obj.lock_when === 'object' && !Array.isArray(obj.lock_when)) {
      const lockKeys = Object.keys(obj.lock_when).filter((k) => {
        const v = obj.lock_when[k];
        return Array.isArray(v) && v.length > 0;
      });
      if (lockKeys.length) {
        o.lock_when = { [lockKeys[0]]: obj.lock_when[lockKeys[0]].map(String) };
      }
    }

    // 跨对象触发器
    if (Array.isArray(obj.triggers)) {
      o.triggers = obj.triggers.map((t) => ({
        source: String(t.source || '').trim(),
        ref_field: String(t.ref_field || '').trim(),
        value_field: String(t.value_field || '').trim(),
        target_field: String(t.target_field || '').trim(),
        op: t.op === 'subtract' ? 'subtract' : 'add',
        allow_negative: t.allow_negative !== false,
        when: t.when && typeof t.when === 'object' && !Array.isArray(t.when) ? t.when : null,
      })).filter((t) => t.source && t.ref_field && t.value_field && t.target_field);
    }

    // 打印配置
    if (obj.print && typeof obj.print === 'object') {
      o.print = {
        presets: Array.isArray(obj.print.presets) && obj.print.presets.length ? obj.print.presets.filter((p) => ['a4', 'receipt80'].includes(p)) : ['a4'],
        title: String(obj.print.title || '').trim() || null,
        header_fields: Array.isArray(obj.print.header_fields) ? obj.print.header_fields.map(String) : null,
        detail: Array.isArray(obj.print.detail) ? obj.print.detail.map(String) : null,
        footer: String(obj.print.footer || '').trim() || null,
        columns: obj.print.columns ? Math.min(4, Math.max(1, parseInt(obj.print.columns, 10) || 3)) : null,
        no_field: obj.print.no_field ? String(obj.print.no_field) : null,
        date_field: obj.print.date_field ? String(obj.print.date_field) : null,
        total_field: obj.print.total_field ? String(obj.print.total_field) : null,
        bottom_fields: Array.isArray(obj.print.bottom_fields) ? obj.print.bottom_fields.map(String) : null,
        detail_rows: obj.print.detail_rows ? Math.min(50, Math.max(0, parseInt(obj.print.detail_rows, 10) || 0)) : null,
        signatures: Array.isArray(obj.print.signatures) ? obj.print.signatures
          .map((x) => (typeof x === 'string' ? { label: x } : x && { label: String(x.label || ''), field: x.field ? String(x.field) : undefined }))
          .filter((x) => x && x.label) : null,
        bottom: String(obj.print.bottom || '').trim() || null,
      };
      Object.keys(o.print).forEach((k) => { if (o.print[k] === null) delete o.print[k]; });
    }

    return o;
  }

  /**
   * 判断一条记录是否处于锁定状态（纯函数）。
   * @param {Object} obj - 对象元数据（含 lock_when）
   * @param {Object} data - 记录数据
   * @returns {boolean}
   */
  function isLocked(obj, data) {
    if (!obj || !obj.lock_when || !data) return false;
    for (const [fieldKey, values] of Object.entries(obj.lock_when)) {
      const v = data[fieldKey];
      // 开关字段：JSON 里 true/false，配置里写 "true"/"false"
      const matches = (Array.isArray(values) ? values : []).some((opt) => {
        if (typeof v === 'boolean') return opt === String(v);
        return String(v) === opt;
      });
      if (matches) return true;
    }
    return false;
  }

  /** 验证单个对象（需要全部对象列表做交叉检查） */
  function checkObject(obj, allObjects) {
    const all = allObjects || [obj];
    const lookup = {};
    all.forEach(o => { lookup[o.object_key] = o; });

    if (!KEY_RE.test(obj.object_key)) throw new Error(`对象标识「${obj.object_key}」不合法`);
    if (RESERVED.includes(obj.object_key)) throw new Error(`对象标识「${obj.object_key}」是保留字`);
    if (BUILTIN_PAGES.includes(obj.object_key)) throw new Error(`对象标识「${obj.object_key}」与内置页面冲突`);
    if (!obj.fields.length) throw new Error(`对象「${obj.object_key}」至少需要一个字段`);
    if (!obj.object_name) throw new Error(`对象「${obj.object_key}」缺少名称`);

    const keys = new Set();
    const allKeys = new Set(obj.fields.map(f => f.field_key)); // 带出目标可以排在关联字段后面
    const hidden = new Set(obj.fields.filter(f => f.deprecated).map(f => f.field_key));
    const hiddenErr = (what, k) => new Error(`对象「${obj.object_key}」的${what}引用了已隐藏的字段「${k}」，请先恢复该字段或修改引用`);
    obj.fields.forEach(f => {
      if (!KEY_RE.test(f.field_key)) throw new Error(`对象「${obj.object_key}」的字段「${f.field_key}」标识不合法`);
      if (RESERVED.includes(f.field_key)) throw new Error(`对象「${obj.object_key}」的字段「${f.field_key}」是保留字`);
      if (keys.has(f.field_key)) throw new Error(`对象「${obj.object_key}」的字段「${f.field_key}」重复`);
      keys.add(f.field_key);
      if (!f.label) throw new Error(`对象「${obj.object_key}」的字段「${f.field_key}」缺少显示名称`);

      if (f.type === 'select' && !f.options.length) {
        throw new Error(`对象「${obj.object_key}」的下拉字段「${f.label}」缺少选项`);
      }

      if (f.type === 'reference') {
        if (!f.ref_object) throw new Error(`对象「${obj.object_key}」的关联字段「${f.label}」缺少关联对象`);
        const target = lookup[f.ref_object];
        if (!target) throw new Error(`对象「${obj.object_key}」的关联字段「${f.label}」关联的对象「${f.ref_object}」不存在`);
        if (target.object_type === 'detail') throw new Error(`对象「${obj.object_key}」的关联字段「${f.label}」不能关联明细对象「${f.ref_object}」`);

        if (!f.deprecated && f.ref_display_field && (target.fields.find(tf => tf.field_key === f.ref_display_field) || {}).deprecated) {
          throw new Error(`对象「${obj.object_key}」的关联字段「${f.label}」的显示字段「${f.ref_display_field}」在「${f.ref_object}」中已隐藏`);
        }
        Object.entries(f.cascade_fields || {}).forEach(([src, tgt]) => {
          if (!f.deprecated && hidden.has(tgt)) throw hiddenErr(`关联字段「${f.label}」的带出目标`, tgt);
          if (!f.deprecated && (target.fields.find(tf => tf.field_key === src) || {}).deprecated) {
            throw new Error(`对象「${obj.object_key}」的关联字段「${f.label}」的带出字段「${src}」在「${f.ref_object}」中已隐藏`);
          }
          if (!target.fields.find(tf => tf.field_key === src)) {
            throw new Error(`对象「${obj.object_key}」的关联字段「${f.label}」的带出字段「${src}」在关联对象「${f.ref_object}」中不存在`);
          }
          if (!allKeys.has(tgt)) {
            throw new Error(`对象「${obj.object_key}」的关联字段「${f.label}」的带出目标「${tgt}」不存在`);
          }
        });
      }

      if (f.formula) {
        if (f.type !== 'number') throw new Error(`对象「${obj.object_key}」的字段「${f.label}」有公式但类型不是数字`);
        const vars = Formula.fieldsOf(f.formula);
        vars.forEach(v => {
          if (v === f.field_key) throw new Error(`对象「${obj.object_key}」的公式字段「${f.label}」不能引用自己`);
          if (!f.deprecated && hidden.has(v)) throw hiddenErr(`公式字段「${f.label}」`, v);
          const ref = obj.fields.find(rf => rf.field_key === v);
          if (!ref || (ref.type !== 'number' && !ref.formula)) {
            throw new Error(`对象「${obj.object_key}」的公式字段「${f.label}」引用的字段「${v}」不存在或不是数字字段`);
          }
        });
      }
    });

    if (obj.display_field && !keys.has(obj.display_field)) {
      throw new Error(`对象「${obj.object_key}」的显示字段「${obj.display_field}」不存在`);
    }
    if (obj.display_field && hidden.has(obj.display_field)) throw hiddenErr('显示字段', obj.display_field);

    if (obj.object_type === 'detail') {
      if (!obj.parent_key) throw new Error(`明细对象「${obj.object_key}」缺少父对象`);
      const parent = lookup[obj.parent_key];
      if (!parent) throw new Error(`明细对象「${obj.object_key}」的父对象「${obj.parent_key}」不存在`);
      if (parent.object_type === 'detail') throw new Error(`明细对象「${obj.object_key}」的父对象「${obj.parent_key}」也是明细对象`);
      if (obj.parent_key === obj.object_key) throw new Error(`明细对象「${obj.object_key}」的父对象不能是自己`);
      if (obj.fields.find(f => f.type === 'file')) throw new Error(`明细对象「${obj.object_key}」不能包含附件字段`);
      if (obj.rules.length) throw new Error(`明细对象「${obj.object_key}」不能配置汇总规则`);
      if (obj.min_rows > 100) throw new Error(`明细对象「${obj.object_key}」的最少行数 ${obj.min_rows} 过大`);
    }

    obj.rules.forEach((rule, i) => {
      if (!['sum', 'count'].includes(rule.type)) throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则类型「${rule.type}」无效`);
      if (!keys.has(rule.target)) throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则目标字段「${rule.target}」不存在`);
      if (hidden.has(rule.target)) throw hiddenErr(`第 ${i + 1} 条规则`, rule.target);
      const targetField = obj.fields.find(f => f.field_key === rule.target);
      if (targetField.type !== 'number' || targetField.formula) {
        throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则目标字段「${rule.target}」必须是非公式的数字字段`);
      }

      const detail = lookup[rule.detail];
      if (!detail) throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则引用的明细对象「${rule.detail}」不存在`);
      if (detail.parent_key !== obj.object_key) {
        throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则引用的明细对象「${rule.detail}」的父对象不是当前对象`);
      }

      if (rule.type === 'sum') {
        if (!rule.field) throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则缺少明细字段`);
        const detailField = detail.fields.find(f => f.field_key === rule.field);
        if (detailField && detailField.deprecated) {
          throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则引用的明细字段「${rule.field}」已隐藏`);
        }
        if (!detailField || detailField.type !== 'number') {
          throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则引用的明细字段「${rule.field}」不存在或不是数字字段`);
        }
      }
    });

    // lock_when 校验
    if (obj.lock_when) {
      const lockEntries = Object.entries(obj.lock_when);
      if (lockEntries.length > 1) {
        throw new Error(`对象「${obj.object_key}」的 lock_when 只能配置一个字段`);
      }
      const [lockField, lockValues] = lockEntries[0];
      if (!keys.has(lockField)) {
        throw new Error(`对象「${obj.object_key}」的 lock_when 字段「${lockField}」不存在`);
      }
      if (hidden.has(lockField)) {
        throw hiddenErr('lock_when', lockField);
      }
      const field = obj.fields.find(f => f.field_key === lockField);
      if (field.type !== 'select' && field.type !== 'switch') {
        throw new Error(`对象「${obj.object_key}」的 lock_when 字段「${lockField}」必须是下拉或开关类型`);
      }
      if (!Array.isArray(lockValues) || !lockValues.length) {
        throw new Error(`对象「${obj.object_key}」的 lock_when 缺少锁定值`);
      }
      if (field.type === 'switch') {
        lockValues.forEach((v) => {
          if (v !== 'true' && v !== 'false') {
            throw new Error(`对象「${obj.object_key}」的 lock_when 开关字段「${lockField}」的值只能是 "true" 或 "false"`);
          }
        });
      } else {
        lockValues.forEach((v) => {
          if (!field.options.includes(v)) {
            throw new Error(`对象「${obj.object_key}」的 lock_when 值「${v}」不在字段「${lockField}」的选项内`);
          }
        });
      }
    }

    // triggers 校验
    if (obj.triggers && obj.triggers.length) {
      if (obj.object_type === 'detail') {
        throw new Error(`明细对象「${obj.object_key}」不能配置触发器`);
      }
      const details = all.filter((o) => o.parent_key === obj.object_key);
      const detailKeys = new Set(details.map((d) => d.object_key));
      obj.triggers.forEach((tr, i) => {
        const n = i + 1;
        const prefix = `对象「${obj.object_key}」的第 ${n} 条触发器`;
        if (tr.source !== 'self' && !detailKeys.has(tr.source)) {
          throw new Error(`${prefix}的来源「${tr.source}」不是当前对象的明细对象`);
        }
        const sourceObj = tr.source === 'self' ? obj : lookup[tr.source];
        if (!sourceObj) throw new Error(`${prefix}的来源对象「${tr.source}」不存在`);

        const refField = sourceObj.fields.find((f) => f.field_key === tr.ref_field);
        if (!refField) throw new Error(`${prefix}的关联字段「${tr.ref_field}」不存在`);
        if (refField.type !== 'reference') throw new Error(`${prefix}的关联字段「${tr.ref_field}」不是关联类型`);
        if (!refField.ref_object) throw new Error(`${prefix}的关联字段「${tr.ref_field}」缺少关联对象`);

        const valueField = sourceObj.fields.find((f) => f.field_key === tr.value_field);
        if (!valueField) throw new Error(`${prefix}的数值字段「${tr.value_field}」不存在`);
        if (valueField.type !== 'number') throw new Error(`${prefix}的数值字段「${tr.value_field}」不是数字类型`);

        const targetObj = lookup[refField.ref_object];
        if (!targetObj) throw new Error(`${prefix}的目标对象「${refField.ref_object}」不存在`);
        if (refField.ref_object === obj.object_key) {
          throw new Error(`${prefix}的目标对象不能是当前对象自己`);
        }

        const targetField = targetObj.fields.find((f) => f.field_key === tr.target_field);
        if (!targetField) throw new Error(`${prefix}的目标字段「${tr.target_field}」在目标对象「${refField.ref_object}」中不存在`);
        if (targetField.type !== 'number') throw new Error(`${prefix}的目标字段「${tr.target_field}」不是数字类型`);
        if (targetField.formula) throw new Error(`${prefix}的目标字段「${tr.target_field}」是公式字段，不能作为触发器目标`);
        if (targetObj.rules.some((r) => r.target === tr.target_field)) {
          throw new Error(`${prefix}的目标字段「${tr.target_field}」是汇总规则目标，不能同时作为触发器目标`);
        }

        if (tr.when) {
          for (const [wk, wv] of Object.entries(tr.when)) {
            const wf = obj.fields.find((f) => f.field_key === wk);
            if (!wf) throw new Error(`${prefix}的 when 字段「${wk}」不存在`);
            if (wf.type !== 'select' && wf.type !== 'switch') {
              throw new Error(`${prefix}的 when 字段「${wk}」必须是下拉或开关类型`);
            }
            if (!Array.isArray(wv) || !wv.length) {
              throw new Error(`${prefix}的 when 字段「${wk}」缺少值列表`);
            }
            if (wf.type === 'select') {
              wv.forEach((v) => {
                if (!wf.options.includes(String(v))) {
                  throw new Error(`${prefix}的 when 值「${v}」不在字段「${wk}」的选项内`);
                }
              });
            }
          }
        }
      });
    }

    // print 校验
    if (obj.print && typeof obj.print === 'object') {
      const p = obj.print;
      if (p.presets) {
        if (!Array.isArray(p.presets)) throw new Error(`对象「${obj.object_key}」的 print.presets 必须是数组`);
        p.presets.forEach((preset) => {
          if (!['a4', 'receipt80'].includes(preset)) {
            throw new Error(`对象「${obj.object_key}」的 print.presets 包含无效预设「${preset}」`);
          }
        });
      }
      if (p.header_fields) {
        if (!Array.isArray(p.header_fields)) throw new Error(`对象「${obj.object_key}」的 print.header_fields 必须是数组`);
        p.header_fields.forEach((fk) => {
          if (!keys.has(fk)) throw new Error(`对象「${obj.object_key}」的 print.header_fields 包含不存在的字段「${fk}」`);
        });
      }
      ['no_field', 'date_field', 'total_field'].forEach((k) => {
        if (p[k] && !keys.has(p[k])) throw new Error(`对象「${obj.object_key}」的 print.${k} 是不存在的字段「${p[k]}」`);
      });
      if (p.bottom_fields) {
        if (!Array.isArray(p.bottom_fields)) throw new Error(`对象「${obj.object_key}」的 print.bottom_fields 必须是数组`);
        p.bottom_fields.forEach((fk) => {
          if (!keys.has(fk)) throw new Error(`对象「${obj.object_key}」的 print.bottom_fields 包含不存在的字段「${fk}」`);
        });
      }
      if (p.signatures) {
        if (!Array.isArray(p.signatures)) throw new Error(`对象「${obj.object_key}」的 print.signatures 必须是数组`);
        p.signatures.forEach((x) => {
          if (x && typeof x === 'object' && x.field && !keys.has(x.field)) {
            throw new Error(`对象「${obj.object_key}」的 print.signatures 包含不存在的字段「${x.field}」`);
          }
        });
      }
      if (p.detail) {
        if (!Array.isArray(p.detail)) throw new Error(`对象「${obj.object_key}」的 print.detail 必须是数组`);
        const detailKeys = new Set(all.filter((o) => o.parent_key === obj.object_key).map((o) => o.object_key));
        p.detail.forEach((dk) => {
          if (!detailKeys.has(dk)) throw new Error(`对象「${obj.object_key}」的 print.detail 包含非明细对象「${dk}」`);
        });
      }
    }
  }

  /** 规范化完整配置 */
  function normalizeConfig(cfg) {
    const out = {
      title: cfg.title || '本地应用',
      menuGroups: cfg.menuGroups || [],
      objects: (cfg.objects || []).map((o) => normalizeObject(o)),
    };
    // 单位信息（打印抬头和底部地址电话）
    if (cfg.company && typeof cfg.company === 'object') {
      out.company = {
        name: String(cfg.company.name || '').trim(),
        address: String(cfg.company.address || '').trim(),
        phone: String(cfg.company.phone || '').trim(),
      };
    }
    // 统计看板
    if (cfg.dashboard && typeof cfg.dashboard === 'object') {
      out.dashboard = {
        cards: Array.isArray(cfg.dashboard.cards) ? cfg.dashboard.cards.map((c) => ({
          title: String(c.title || '').trim(),
          object: String(c.object || '').trim(),
          agg: ['count', 'sum', 'avg'].includes(c.agg) ? c.agg : 'count',
          field: c.field ? String(c.field).trim() : null,
          where: c.where && typeof c.where === 'object' ? c.where : null,
          period: ['all', 'today', 'this_week', 'this_month', 'this_year'].includes(c.period) ? c.period : 'all',
        })) : [],
        charts: Array.isArray(cfg.dashboard.charts) ? cfg.dashboard.charts.map((c) => ({
          title: String(c.title || '').trim(),
          type: ['line', 'pie', 'bar'].includes(c.type) ? c.type : 'bar',
          object: String(c.object || '').trim(),
          agg: ['count', 'sum', 'avg'].includes(c.agg) ? c.agg : 'count',
          field: c.field ? String(c.field).trim() : null,
          where: c.where && typeof c.where === 'object' ? c.where : null,
          x: c.x ? String(c.x).trim() : null,
          range: c.range ? Math.max(1, parseInt(c.range, 10) || 12) : 12,
          group_by: c.group_by ? String(c.group_by).trim() : null,
        })) : [],
      };
    }
    return out;
  }

  /** 验证完整配置 */
  function checkModel(cfg) {
    const keys = new Set();
    cfg.objects.forEach(obj => {
      if (keys.has(obj.object_key)) throw new Error(`对象标识「${obj.object_key}」重复`);
      keys.add(obj.object_key);
    });
    // 菜单分组和对象菜单共用 sys_menu.menu_key（唯一），重名时对象菜单会被静默跳过
    const groupKeys = new Set();
    (cfg.menuGroups || []).forEach(g => {
      if (!g.key) throw new Error(`菜单分组「${g.name || ''}」缺少 key`);
      if (groupKeys.has(g.key)) throw new Error(`菜单分组 key「${g.key}」重复`);
      if (keys.has(g.key)) throw new Error(`菜单分组 key「${g.key}」与对象标识重名，请换一个分组 key（如 ${g.key}_group）`);
      if (BUILTIN_PAGES.includes(g.key)) throw new Error(`菜单分组 key「${g.key}」与内置页面冲突`);
      groupKeys.add(g.key);
    });
    cfg.objects.forEach(obj => {
      const group = obj.menu && obj.menu.group;
      if (group && !groupKeys.has(group)) throw new Error(`对象「${obj.object_key}」的菜单分组「${group}」不存在`);
    });
    cfg.objects.forEach(obj => checkObject(obj, cfg.objects));

    // dashboard 校验
    if (cfg.dashboard) {
      const objByKey = Object.fromEntries(cfg.objects.map((o) => [o.object_key, o]));
      const mains = new Set(cfg.objects.filter((o) => o.object_type === 'main').map((o) => o.object_key));
      (cfg.dashboard.cards || []).forEach((card, i) => {
        const n = i + 1;
        const p = `看板第 ${n} 个指标卡`;
        if (!card.title) throw new Error(`${p}缺少标题`);
        if (!card.object) throw new Error(`${p}缺少对象`);
        const obj = objByKey[card.object];
        if (!obj) throw new Error(`${p}的对象「${card.object}」不存在`);
        if (!mains.has(card.object)) throw new Error(`${p}的对象「${card.object}」不是主对象`);
        if (card.agg !== 'count' && !card.field) throw new Error(`${p}缺少数值字段`);
        if (card.field) {
          const f = obj.fields.find((x) => x.field_key === card.field);
          if (!f) throw new Error(`${p}的字段「${card.field}」不存在`);
          if (f.type !== 'number') throw new Error(`${p}的字段「${card.field}」不是数字类型`);
        }
        if (card.where) {
          for (const [wk, wv] of Object.entries(card.where)) {
            const wf = obj.fields.find((f) => f.field_key === wk);
            if (!wf) throw new Error(`${p}的 where 字段「${wk}」不存在`);
          }
        }
      });
      (cfg.dashboard.charts || []).forEach((chart, i) => {
        const n = i + 1;
        const p = `看板第 ${n} 个图表`;
        if (!chart.title) throw new Error(`${p}缺少标题`);
        if (!chart.object) throw new Error(`${p}缺少对象`);
        const obj = objByKey[chart.object];
        if (!obj) throw new Error(`${p}的对象「${chart.object}」不存在`);
        if (!mains.has(chart.object)) throw new Error(`${p}的对象「${chart.object}」不是主对象`);
        if (chart.field) {
          const f = obj.fields.find((x) => x.field_key === chart.field);
          if (!f) throw new Error(`${p}的字段「${chart.field}」不存在`);
          if (f.type !== 'number') throw new Error(`${p}的字段「${chart.field}」不是数字类型`);
        }
        if (chart.type === 'line') {
          if (!chart.x) throw new Error(`${p}折线图缺少 x 轴配置`);
          if (!/^created_at:(day|month)$/.test(chart.x)) {
            throw new Error(`${p}折线图的 x 必须是 "created_at:day" 或 "created_at:month"`);
          }
        }
        if (['pie', 'bar'].includes(chart.type)) {
          if (!chart.group_by) throw new Error(`${p}缺少 group_by 配置`);
          const gf = obj.fields.find((f) => f.field_key === chart.group_by);
          if (!gf) throw new Error(`${p}的 group_by 字段「${chart.group_by}」不存在`);
          if (!['select', 'switch', 'reference'].includes(gf.type)) {
            throw new Error(`${p}的 group_by 字段「${chart.group_by}」必须是下拉、开关或关联类型`);
          }
        }
      });
    }
  }

  /* ---------- spec 增量迁移：base（上次生效的快照）/ next（新 spec）/ current（库里当前元数据）三方比对 ---------- */
  // 兼容的类型变更：已有数据无需转换即可按新类型展示
  const COMPATIBLE_TYPES = { text: ['textarea'], textarea: ['text'], select: ['text'], number: ['text'] };
  const OBJECT_PROPS = ['object_name', 'description', 'display_field', 'rules', 'min_rows', 'enable', 'lock_when', 'triggers', 'print'];
  const LOCKED_OBJECT_PROPS = ['object_type', 'parent_key'];
  const FIELD_SKIP = ['field_key', 'deprecated'];
  const KEEP_CURRENT = '当前库中已手动修改，保留当前值';

  /** 键名排序的稳定序列化，用于判断两个值是否相同 */
  function canon(v) {
    if (v === undefined) return 'undefined';
    if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
    if (v && typeof v === 'object') {
      return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
    }
    return JSON.stringify(v);
  }
  const same = (a, b) => canon(a) === canon(b);
  function byKey(list, key) {
    const m = new Map();
    (list || []).forEach((x) => m.set(x[key], x));
    return m;
  }
  function fieldCore(f) {
    const { deprecated, ...rest } = f || {};
    return rest;
  }
  function objectDef(o) {
    const { sampleData, ...rest } = o || {};
    return rest;
  }

  /** 单个值的三方判定：null 无需处理；apply 采用新值；conflict 两边都改了且不同，保留当前值 */
  function threeWay(b, n, c) {
    if (same(n, b) || same(n, c)) return null;
    return same(c, b) ? 'apply' : 'conflict';
  }

  function diffFieldProps(out, objectKey, b, n, c) {
    const props = new Set([...Object.keys(b || {}), ...Object.keys(n || {})]);
    for (const p of props) {
      if (FIELD_SKIP.includes(p)) continue;
      let status = threeWay(b[p], n[p], c[p]);
      if (!status) continue;
      let reason;
      if (status === 'conflict') reason = KEEP_CURRENT;
      else if (p === 'type' && !(COMPATIBLE_TYPES[c.type] || []).includes(n.type)) {
        status = 'blocked';
        reason = `字段类型从「${c.type}」改为「${n.type}」可能导致已有数据无法解析，不自动迁移`;
      }
      out.push({ op: p === 'type' ? 'change_type' : 'update_field', object_key: objectKey, field_key: n.field_key,
        prop: p, from: c[p], to: n[p], status, ...(reason ? { reason } : {}) });
    }
  }

  function diffObject(out, b, n, c) {
    const k = n.object_key;
    for (const p of LOCKED_OBJECT_PROPS) {
      if (!same(n[p], b[p]) && !same(n[p], c[p])) {
        out.push({ op: 'update_object', object_key: k, prop: p, from: c[p], to: n[p], status: 'blocked', reason: '不支持修改对象类型或所属主对象' });
      }
    }
    for (const p of OBJECT_PROPS) {
      const status = threeWay(b[p], n[p], c[p]);
      if (status) out.push({ op: 'update_object', object_key: k, prop: p, from: c[p], to: n[p], status, ...(status === 'conflict' ? { reason: KEEP_CURRENT } : {}) });
    }
    const bF = byKey(b.fields, 'field_key');
    const cF = byKey(c.fields, 'field_key');
    const nF = byKey(n.fields, 'field_key');
    for (const nf of n.fields || []) {
      const fk = nf.field_key;
      const bf = bF.get(fk);
      const cf = cF.get(fk);
      if (!bf) {
        if (!cf) out.push({ op: 'add_field', object_key: k, field_key: fk, from: null, to: fieldCore(nf), status: 'apply' });
        else if (cf.deprecated) {
          // 上一版 spec 删掉、这一版又加回来：恢复显示，属性以新 spec 为准
          out.push({ op: 'restore_field', object_key: k, field_key: fk, from: true, to: false, status: 'apply' });
          diffFieldProps(out, k, cf, nf, cf);
        } else if (!same(fieldCore(cf), fieldCore(nf))) {
          out.push({ op: 'add_field', object_key: k, field_key: fk, from: fieldCore(cf), to: fieldCore(nf), status: 'conflict', reason: '当前库中已手动添加同名字段，保留当前定义' });
        }
        continue;
      }
      if (!cf) {
        if (!same(fieldCore(bf), fieldCore(nf))) {
          out.push({ op: 'update_field', object_key: k, field_key: fk, from: null, to: fieldCore(nf), status: 'conflict', reason: '当前库中已删除该字段，不自动重建' });
        }
        continue;
      }
      diffFieldProps(out, k, bf, nf, cf);
    }
    for (const bf of b.fields || []) {
      if (nF.has(bf.field_key)) continue;
      const cf = cF.get(bf.field_key);
      if (cf && !cf.deprecated) {
        out.push({ op: 'deprecate_field', object_key: k, field_key: bf.field_key, from: false, to: true, status: 'apply', reason: '新 spec 中已删除，改为隐藏，历史数据保留' });
      }
    }
  }

  /**
   * 计算从 current 迁移到 next 需要的变更列表（纯函数）。base 为空时（旧库没有快照）以 current 为基线。
   * 返回 [{ op, object_key?, field_key?, group_key?, prop?, from, to, status: 'apply'|'blocked'|'conflict', reason? }]
   */
  function diffSpec(base, next, current) {
    const cur = current || { menuGroups: [], objects: [] };
    const bas = base || cur;
    const out = [];
    const bG = byKey(bas.menuGroups, 'key');
    const cG = byKey(cur.menuGroups, 'key');
    for (const g of next.menuGroups || []) {
      if (!bG.has(g.key) && !cG.has(g.key)) out.push({ op: 'add_menu_group', group_key: g.key, from: null, to: g, status: 'apply' });
    }
    const bObj = byKey(bas.objects, 'object_key');
    const cObj = byKey(cur.objects, 'object_key');
    const nObj = byKey(next.objects, 'object_key');
    for (const n of next.objects || []) {
      const k = n.object_key;
      const b = bObj.get(k);
      const c = cObj.get(k);
      if (!c) {
        // 新对象只建元数据和菜单，不插入 sampleData
        if (b) out.push({ op: 'add_object', object_key: k, from: null, to: objectDef(n), status: 'conflict', reason: '当前库中已删除该对象，不自动重建' });
        else out.push({ op: 'add_object', object_key: k, from: null, to: objectDef(n), status: 'apply' });
        continue;
      }
      if (!b) {
        if (!same(objectDef(c), objectDef(n))) {
          out.push({ op: 'update_object', object_key: k, from: objectDef(c), to: objectDef(n), status: 'conflict', reason: '当前库中已手动创建同名对象，保留当前定义' });
        }
        continue;
      }
      diffObject(out, b, n, c);
    }
    for (const b of bas.objects || []) {
      if (!nObj.has(b.object_key) && cObj.has(b.object_key)) {
        out.push({ op: 'remove_object', object_key: b.object_key, from: b.object_key, to: null, status: 'blocked', reason: '不支持自动删除对象，如需停用请在对象模型管理中操作' });
      }
    }
    return out;
  }

  /**
   * 把 diffSpec 中 status 为 apply 的变更应用到 current，返回新的元数据（不修改入参）。
   * blocked / conflict 一律保留当前值。调用方需再执行 checkModel，失败则整体不迁移。
   */
  function mergeSpec(current, changes) {
    const out = JSON.parse(JSON.stringify(current || { menuGroups: [], objects: [] }));
    out.menuGroups = out.menuGroups || [];
    out.objects = out.objects || [];
    const obj = (k) => out.objects.find((o) => o.object_key === k);
    const field = (k, fk) => ((obj(k) || {}).fields || []).find((f) => f.field_key === fk);
    const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
    for (const c of changes || []) {
      if (c.status !== 'apply') continue;
      switch (c.op) {
        case 'add_menu_group':
          if (!out.menuGroups.find((g) => g.key === c.group_key)) out.menuGroups.push(copy(c.to));
          break;
        case 'add_object':
          if (!obj(c.object_key)) out.objects.push({ ...copy(c.to), sampleData: [] });
          break;
        case 'update_object': {
          const o = obj(c.object_key);
          if (o && c.prop) { if (c.to === undefined) delete o[c.prop]; else o[c.prop] = copy(c.to); }
          break;
        }
        case 'add_field': {
          const o = obj(c.object_key);
          if (o && !field(c.object_key, c.field_key)) o.fields.push(copy(c.to));
          break;
        }
        case 'update_field':
        case 'change_type': {
          const f = field(c.object_key, c.field_key);
          if (f && c.prop) { if (c.to === undefined) delete f[c.prop]; else f[c.prop] = copy(c.to); }
          break;
        }
        case 'deprecate_field': {
          const f = field(c.object_key, c.field_key);
          if (f) f.deprecated = true;
          break;
        }
        case 'restore_field': {
          const f = field(c.object_key, c.field_key);
          if (f) delete f.deprecated;
          break;
        }
        default: break;
      }
    }
    // 类型变更后去掉不相干的属性（如 select 改 text 后的 options）
    out.objects.forEach((o) => { o.fields = (o.fields || []).map(normalizeField); });
    return out;
  }

  /** 计算公式字段（按依赖顺序） */
  function computeFormulas(fields, data) {
    const formulaFields = fields.filter(f => f.formula);
    if (!formulaFields.length) return;

    const done = new Set();
    const computing = new Set();

    function compute(f) {
      if (done.has(f.field_key)) return;
      if (computing.has(f.field_key)) throw new Error(`公式字段「${f.field_key}」存在循环依赖`);
      computing.add(f.field_key);

      const vars = Formula.fieldsOf(f.formula);
      vars.forEach(v => {
        const dep = formulaFields.find(df => df.field_key === v);
        if (dep) compute(dep);
      });

      data[f.field_key] = Formula.evaluate(f.formula, data);
      computing.delete(f.field_key);
      done.add(f.field_key);
    }

    formulaFields.forEach(compute);
  }

  /**
   * 应用汇总规则。detailsMap 里没有的明细对象（例如已停用）跳过，目标字段保留原值，
   * 避免按 0 行汇总把已有的合计清零。
   */
  function applyRules(obj, mainData, detailsMap) {
    obj.rules.forEach(rule => {
      if (!Object.prototype.hasOwnProperty.call(detailsMap, rule.detail)) return;
      const rows = detailsMap[rule.detail];
      if (rule.type === 'count') {
        mainData[rule.target] = rows.length;
      } else if (rule.type === 'sum') {
        mainData[rule.target] = Formula.round2(rows.reduce((sum, row) => sum + (Number(row[rule.field]) || 0), 0));
      }
    });
  }

  /** 返回计算字段的 key 集合 */
  function computedKeys(obj) {
    const keys = new Set();
    obj.fields.forEach(f => { if (f.formula) keys.add(f.field_key); });
    obj.rules.forEach(r => keys.add(r.target));
    return keys;
  }

  const Model = {
    normalizeField, normalizeObject, normalizeConfig, checkObject, checkModel,
    computeFormulas, applyRules, computedKeys, diffSpec, mergeSpec, canon, COMPATIBLE_TYPES,
    isLocked,
    KEY_RE, FIELD_TYPES, RESERVED, BUILTIN_PAGES,
  };

  if (typeof module === 'object' && module.exports) module.exports = Model;
  if (root) {
    root.App = root.App || {};
    root.App.Model = Model;
  }
})(typeof window !== 'undefined' ? window : null);
