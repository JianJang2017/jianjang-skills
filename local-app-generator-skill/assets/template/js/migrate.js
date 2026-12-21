/*
 * spec 增量迁移：重新生成应用后，按 base（上次生效的快照）/ next（新 spec）/ current（库里当前元数据）三方合并。
 *   check()  启动时调用：比对 specHash，计算待迁移变更；旧库没有快照时以当前元数据为基线写入快照
 *   prompt() 登录后调用：弹出变更预览（执行 / 阻止 / 冲突及原因），可取消，下次登录再提示
 *   apply()  先保存迁移前备份，再在一个事务里写 sys_object_meta、sys_menu、快照和 migrate 日志，失败回滚
 * 新对象只建元数据和菜单，不插入示例数据；已有记录的数据不做任何改写。
 */
(function () {
  const App = (window.App = window.App || {});
  const BUILTIN = ['object_meta', 'menu_setting', 'user_setting', 'system_setting', 'operation_log'];
  let pending = null;
  let prompted = false;

  async function getSetting(k) {
    const r = await App.DB.get('SELECT setting_value FROM sys_setting WHERE setting_key=?', [k]);
    return r ? r.setting_value : null;
  }
  async function setSetting(k, v) {
    await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)', [k, v]);
  }
  function parse(s, fallback) {
    try { return JSON.parse(s || ''); } catch (e) { return fallback; }
  }

  /** 库里当前的元数据，结构与 spec 快照一致（不含 sampleData / menu） */
  async function currentModel() {
    const rows = await App.DB.all('SELECT * FROM sys_object_meta ORDER BY id');
    const objects = rows.map((r) => {
      const o = App.Model.normalizeObject({
        object_key: r.object_key, object_name: r.object_name, description: r.description || '',
        object_type: r.object_type, parent_key: r.parent_key, display_field: r.display_field || '',
        fields: parse(r.field_json, []), rules: parse(r.rules_json, []), min_rows: r.min_rows,
        enable: Number(r.enable) !== 0,
      });
      delete o.sampleData;
      delete o.menu;
      return o;
    });
    const groups = await App.DB.all('SELECT menu_key, menu_name, icon, sort FROM sys_menu WHERE parent_id=0 AND is_custom_object=0 ORDER BY sort, id');
    const menuGroups = groups.filter((g) => !BUILTIN.includes(g.menu_key))
      .map((g) => ({ key: g.menu_key, name: g.menu_name, icon: g.icon, sort: g.sort }));
    return { menuGroups, objects };
  }

  /** 启动时调用（seed 之后）。返回待迁移信息或 null */
  async function check() {
    pending = null;
    const cfg = window.APP_CONFIG || {};
    if (!cfg.specHash) return null; // 旧版生成的配置没有指纹，不做迁移
    if ((await getSetting('applied_spec_hash')) === cfg.specHash) return null;

    const current = await currentModel();
    let base = parse(await getSetting('applied_spec_json'), null);
    if (!base) {
      // 旧库没有快照：以新 spec 为基线写入，本次不产生变更提示
      // 这样保证用户之前在界面里的手工修改不会被覆盖
      const next = App.Schema.specSnapshot(App.Model.normalizeConfig(cfg));
      await App.DB.tx(() => App.Schema.writeSpecSnapshot(next, cfg.specHash));
      return null;
    }
    const next = App.Schema.specSnapshot(App.Model.normalizeConfig(cfg));
    const changes = App.Model.diffSpec(base, next, current);
    if (!changes.length) {
      // 只有示例数据、标题等不参与迁移的内容变化：直接对齐快照
      await App.DB.tx(() => App.Schema.writeSpecSnapshot(next, cfg.specHash));
      return null;
    }
    let merged = null;
    let error = '';
    try {
      merged = App.Model.mergeSpec(current, changes);
      App.Model.checkModel(merged);
    } catch (err) {
      error = err.message;
    }
    pending = { hash: cfg.specHash, base, next, current, changes, merged, error };
    return pending;
  }

  /* ---------- 预览 ---------- */
  const OP = {
    add_menu_group: '新增菜单分组', add_object: '新增对象', update_object: '修改对象', remove_object: '删除对象',
    add_field: '新增字段', update_field: '修改字段', change_type: '修改字段类型', deprecate_field: '隐藏字段', restore_field: '恢复字段',
  };
  const STATUS = {
    apply: ['执行', 'background:#ecfdf3;color:#027a48'],
    blocked: ['阻止', 'background:#fef3f2;color:#b42318'],
    conflict: ['冲突', 'background:#fffaeb;color:#b54708'],
  };
  const PROP = {
    object_name: '名称', description: '说明', display_field: '显示字段', rules: '汇总规则', min_rows: '最少行数', enable: '启用',
    object_type: '对象类型', parent_key: '所属主对象', label: '显示名称', type: '类型', required: '必填', options: '选项',
    show_table: '列表显示', width: '列宽', readonly: '只读', formula: '公式', maxSize: '大小上限',
    ref_object: '关联对象', ref_display_field: '关联显示字段', cascade_fields: '带出字段',
  };
  function brief(v) {
    if (v === null || v === undefined || v === '') return '空';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return s.length > 40 ? `${s.slice(0, 40)}…` : s;
  }
  function target(c, p) {
    if (c.op === 'add_menu_group') return (c.to && c.to.name) || c.group_key;
    const find = (m) => (m.objects || []).find((o) => o.object_key === c.object_key);
    const o = find(p.next) || find(p.current) || {};
    let s = o.object_name || c.object_key;
    if (c.field_key) {
      const f = (o.fields || []).find((x) => x.field_key === c.field_key) || ((find(p.current) || {}).fields || []).find((x) => x.field_key === c.field_key);
      s += ` · ${(f && f.label) || c.field_key}`;
    }
    return s;
  }
  function detail(c) {
    if (c.prop) return `${PROP[c.prop] || c.prop}：${brief(c.from)} → ${brief(c.to)}`;
    if (c.op === 'add_field' && c.to) return `类型：${c.to.type}`;
    return '';
  }

  function previewHtml(p) {
    const { esc } = App.UI;
    const n = (s) => p.changes.filter((c) => c.status === s).length;
    const rows = p.changes.map((c) => {
      const [label, style] = STATUS[c.status];
      return `<tr><td><span class="tag" style="${style}">${label}</span></td><td>${esc(OP[c.op] || c.op)}</td>
        <td>${esc(target(c, p))}</td><td>${esc(detail(c))}</td><td class="muted">${esc(c.reason || '')}</td></tr>`;
    }).join('');
    return `<p>应用配置已更新，检测到 <strong>${p.changes.length}</strong> 项元数据变更：执行 ${n('apply')} 项，阻止 ${n('blocked')} 项，冲突 ${n('conflict')} 项。
        阻止和冲突的项目保留当前库中的设置。已有业务数据不会被改写，删除的字段只会隐藏。</p>
      ${p.error ? `<div style="padding:10px;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;color:#991b1b;margin:8px 0;">合并后的模型校验失败，不能执行迁移：${esc(p.error)}</div>` : ''}
      <p class="hint">执行前会自动保存一份迁移前备份，可在“系统设置”中一键还原。</p>
      <div class="table-wrap" style="max-height:50vh;overflow:auto;"><table class="table"><thead><tr>
        <th style="width:64px">结果</th><th>变更</th><th>对象 / 字段</th><th>内容</th><th>原因</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  /** 登录后调用：有待迁移变更时弹出预览（每次启动只弹一次，非管理员不显示） */
  async function prompt() {
    if (!pending || prompted) return;
    // 非管理员不显示迁移预览
    if (!App.Auth.isAdmin()) return;
    prompted = true;
    const p = pending;
    App.UI.modal({
      title: '应用配置更新：迁移预览',
      body: previewHtml(p),
      wide: true,
      okText: p.error ? '关闭' : '执行迁移',
      cancelText: p.error ? false : '暂不迁移',
      onOk: async () => {
        if (p.error) return true;
        try {
          const r = await apply();
          App.UI.toast(`迁移完成：执行 ${r.applied} 项，备份 ${r.backup}`, 'success');
          setTimeout(() => location.reload(), 1000);
          return true;
        } catch (err) {
          App.UI.toast(`迁移失败，已回滚：${err.message}`, 'error');
          return false;
        }
      },
    });
  }

  /* ---------- 执行 ---------- */
  async function apply() {
    const p = pending;
    if (!p) throw new Error('没有待执行的迁移');
    if (p.error) throw new Error(p.error);
    const backup = await App.Backups.save(await App.DB.exportBytes());
    const applied = p.changes.filter((c) => c.status === 'apply');
    const touched = new Set(applied.map((c) => c.object_key).filter(Boolean));
    await App.DB.tx(async () => {
      for (const c of applied.filter((x) => x.op === 'add_menu_group')) {
        const g = c.to;
        await App.DB.run('INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(0,?,?,?,0,?)',
          [g.name || g.key, g.key, g.icon || 'folder', g.sort || 10]);
      }
      for (const o of p.merged.objects) {
        if (!touched.has(o.object_key)) continue;
        const vals = [o.object_name, o.description || '', JSON.stringify(o.fields), o.object_type, o.parent_key,
          o.display_field || '', JSON.stringify(o.rules || []), o.min_rows || 0, o.enable ? 1 : 0];
        const exists = await App.DB.get('SELECT id FROM sys_object_meta WHERE object_key=?', [o.object_key]);
        if (exists) {
          await App.DB.run('UPDATE sys_object_meta SET object_name=?,description=?,field_json=?,object_type=?,parent_key=?,display_field=?,rules_json=?,min_rows=?,enable=?,updated_at=CURRENT_TIMESTAMP WHERE object_key=?',
            [...vals, o.object_key]);
          continue;
        }
        await App.DB.run('INSERT INTO sys_object_meta(object_name,description,field_json,object_type,parent_key,display_field,rules_json,min_rows,enable,object_key) VALUES(?,?,?,?,?,?,?,?,?,?)',
          [...vals, o.object_key]);
        if (o.object_type === 'main' && o.menu !== false) {
          const menu = o.menu || {};
          const g = menu.group ? await App.DB.get('SELECT id FROM sys_menu WHERE menu_key=?', [menu.group]) : null;
          const s = await App.DB.get('SELECT COALESCE(MAX(sort),0) AS s FROM sys_menu WHERE parent_id=?', [g ? g.id : 0]);
          await App.DB.run('INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(?,?,?,?,1,?)',
            [g ? g.id : 0, menu.name || o.object_name, o.object_key, menu.icon || 'table', menu.sort || (Number(s.s) || 0) + 10]);
        }
      }
      await App.Schema.writeSpecSnapshot(p.next, p.hash);
      // 记录变更清单摘要（前 20 项）
      const summary = p.changes.slice(0, 20).map((c) => {
        const op = c.op.replace(/_/g, ' ');
        const target = c.field_key ? `${c.object_key}.${c.field_key}` : (c.object_key || c.group_key || '');
        const detail = c.prop ? ` (${c.prop})` : '';
        return `${c.status}:${op} ${target}${detail}`;
      }).join('; ');
      const n = (st) => p.changes.filter((c) => c.status === st).length;
      await App.Log.add('migrate', {
        content: `按新配置迁移元数据：执行 ${applied.length} 项，阻止 ${n('blocked')} 项，冲突 ${n('conflict')} 项（迁移前备份 ${backup}）[${summary}${p.changes.length > 20 ? '...' : ''}]`,
      });
    });
    pending = null;
    return { applied: applied.length, backup };
  }

  App.Migrate = { check, prompt, apply, currentModel, pending: () => pending };
})();
