/*
 * 数据模型：配置规范化、验证、公式计算。
 * 供 scaffold.js (Node) 和浏览器共用（UMD）。
 */
(function (root) {
  const Formula = root && root.App ? root.App.Formula : require('./formula.js');

  const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
  const FIELD_TYPES = ['text', 'number', 'date', 'select', 'textarea', 'switch', 'file', 'reference'];
  const BUILTIN_PAGES = ['object_meta', 'menu_setting', 'user_setting', 'system_setting', 'operation_log'];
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
      const cascade = f.cascade_fields || f.cascadeFields || {};
      field.cascade_fields = typeof cascade === 'string' ? parseCascade(cascade) : cascade;
    }
    if (type === 'number' && f.formula) {
      field.formula = String(f.formula).trim();
      field.readonly = true;
    }

    // 兼容旧的 computed 标记
    if (f.computed && !field.formula && type === 'number') {
      field.readonly = true;
    }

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
  function normalizeObject(obj, allObjects) {
    const o = {
      object_key: String(obj.object_key || '').trim(),
      object_name: String(obj.object_name || '').trim(),
      description: String(obj.description || '').trim(),
      object_type: obj.object_type === 'detail' ? 'detail' : 'main',
      parent_key: obj.object_type === 'detail' ? String(obj.parent_key || obj.parent || '').trim() : null,
      fields: (obj.fields || []).map(normalizeField),
      rules: Array.isArray(obj.rules) ? obj.rules : [],
      enable: obj.enable !== false,
      menu: obj.menu !== false ? (obj.menu || {}) : false,
      sampleData: obj.sampleData || [],
    };

    // 推断 display_field
    o.display_field = obj.display_field || o.fields.find(f => f.type === 'text')?.field_key || o.fields[0]?.field_key || '';

    return o;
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

        Object.entries(f.cascade_fields || {}).forEach(([src, tgt]) => {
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

    if (obj.object_type === 'detail') {
      if (!obj.parent_key) throw new Error(`明细对象「${obj.object_key}」缺少父对象`);
      const parent = lookup[obj.parent_key];
      if (!parent) throw new Error(`明细对象「${obj.object_key}」的父对象「${obj.parent_key}」不存在`);
      if (parent.object_type === 'detail') throw new Error(`明细对象「${obj.object_key}」的父对象「${obj.parent_key}」也是明细对象`);
      if (obj.parent_key === obj.object_key) throw new Error(`明细对象「${obj.object_key}」的父对象不能是自己`);
      if (obj.fields.find(f => f.type === 'file')) throw new Error(`明细对象「${obj.object_key}」不能包含附件字段`);
      if (obj.rules.length) throw new Error(`明细对象「${obj.object_key}」不能配置汇总规则`);
    }

    obj.rules.forEach((rule, i) => {
      if (!['sum', 'count'].includes(rule.type)) throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则类型「${rule.type}」无效`);
      if (!keys.has(rule.target)) throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则目标字段「${rule.target}」不存在`);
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
        if (!detailField || detailField.type !== 'number') {
          throw new Error(`对象「${obj.object_key}」的第 ${i + 1} 条规则引用的明细字段「${rule.field}」不存在或不是数字字段`);
        }
      }
    });
  }

  /** 规范化完整配置（包括遗留 subModel 转换） */
  function normalizeConfig(cfg) {
    const title = cfg.title || '本地应用';
    const menuGroups = cfg.menuGroups || [];
    const objects = [];

    (cfg.objects || []).forEach(obj => {
      const main = normalizeObject(obj);
      objects.push(main);

      // 转换 subModel
      if (obj.subModel) {
        const detailKey = `${obj.object_key}_detail`;
        const detailFields = (obj.subModel.fields || []).map(normalizeField);

        // 推断 subtotal 公式
        detailFields.forEach(f => {
          if (f.field_key === 'subtotal' && f.type === 'number' && !f.formula) {
            const qty = detailFields.find(df => df.field_key === 'quantity');
            const price = detailFields.find(df => df.field_key === 'unit_price');
            if (qty && price) f.formula = 'quantity * unit_price';
          }
        });

        const detail = {
          object_key: detailKey,
          object_name: obj.subModel.name || '明细',
          description: '',
          object_type: 'detail',
          parent_key: obj.object_key,
          fields: detailFields,
          rules: [],
          enable: true,
          menu: false,
          sampleData: [],
          display_field: detailFields[0]?.field_key || '',
        };
        objects.push(detail);

        // 转换 computed_fields 为 rules
        if (obj.computed_fields) {
          Object.entries(obj.computed_fields).forEach(([target, cfg]) => {
            if (cfg.type === 'sum' && cfg.source === 'subModel') {
              main.rules.push({ type: 'sum', target, detail: detailKey, field: cfg.field });
              const targetField = main.fields.find(f => f.field_key === target);
              if (targetField) targetField.readonly = true;
            }
          });
        }

        // 转换 sampleData 的 _details
        main.sampleData = (obj.sampleData || []).map(rec => {
          const details = rec._details || [];
          delete rec._details;
          return { ...rec, _details: { [detailKey]: details } };
        });
      }
    });

    return { title, menuGroups, objects };
  }

  /** 验证完整配置 */
  function checkModel(cfg) {
    const keys = new Set();
    cfg.objects.forEach(obj => {
      if (keys.has(obj.object_key)) throw new Error(`对象标识「${obj.object_key}」重复`);
      keys.add(obj.object_key);
    });
    cfg.objects.forEach(obj => checkObject(obj, cfg.objects));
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
    computeFormulas, applyRules, computedKeys,
    KEY_RE, FIELD_TYPES, RESERVED, BUILTIN_PAGES,
  };

  if (typeof module === 'object' && module.exports) module.exports = Model;
  if (root) {
    root.App = root.App || {};
    root.App.Model = Model;
  }
})(typeof window !== 'undefined' ? window : null);
