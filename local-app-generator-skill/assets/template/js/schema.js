/*
 * 数据库 schema：建表 + 迁移 + 种子数据。
 */
(function () {
  const App = (window.App = window.App || {});

  const BUILTIN_PAGES = ['object_meta', 'menu_setting', 'user_setting', 'system_setting', 'operation_log'];

  const MIGRATIONS = [
    // v1：5 张核心表 + 系统设置表
    `
    CREATE TABLE IF NOT EXISTS sys_user (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      pwd_hash TEXT NOT NULL,
      pwd_salt TEXT NOT NULL,
      nickname TEXT,
      enable INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sys_menu (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER DEFAULT 0,
      menu_name TEXT NOT NULL,
      menu_key TEXT NOT NULL UNIQUE,
      icon TEXT,
      sort INTEGER DEFAULT 0,
      is_custom_object INTEGER DEFAULT 0,
      enable INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sys_object_meta (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      object_key TEXT NOT NULL UNIQUE,
      object_name TEXT NOT NULL,
      description TEXT,
      field_json TEXT NOT NULL,
      enable INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sys_object_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      object_key TEXT NOT NULL,
      data_json TEXT NOT NULL,
      creator INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(object_key) REFERENCES sys_object_meta(object_key)
    );
    CREATE INDEX IF NOT EXISTS idx_object_data_key ON sys_object_data(object_key);
    CREATE TABLE IF NOT EXISTS sys_operation_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      operate_type TEXT NOT NULL,
      object_key TEXT,
      record_id INTEGER,
      content TEXT,
      diff_json TEXT,
      ip_info TEXT,
      operate_time DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_log_time ON sys_operation_log(operate_time);
    CREATE TABLE IF NOT EXISTS sys_setting (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT
    );
    INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES
      (0,'对象模型管理','object_meta','table',0,1),
      (0,'菜单配置','menu_setting','list',0,2),
      (0,'用户管理','user_setting','user',0,3),
      (0,'系统设置','system_setting','setting',0,98),
      (0,'操作日志','operation_log','file-text',0,99);
    `,
    // v2：添加 parent_id 支持主从模型
    `
    ALTER TABLE sys_object_data ADD COLUMN parent_id INTEGER DEFAULT NULL;
    CREATE INDEX IF NOT EXISTS idx_object_data_parent ON sys_object_data(parent_id);
    `,
    // v3：添加对象类型、父对象、显示字段、汇总规则
    `
    ALTER TABLE sys_object_meta ADD COLUMN object_type TEXT DEFAULT 'main';
    ALTER TABLE sys_object_meta ADD COLUMN parent_key TEXT DEFAULT NULL;
    ALTER TABLE sys_object_meta ADD COLUMN display_field TEXT DEFAULT '';
    ALTER TABLE sys_object_meta ADD COLUMN rules_json TEXT DEFAULT '[]';
    `,
  ];

  async function migrate() {
    const current = (await App.DB.get('PRAGMA user_version')).user_version;
    if (current >= MIGRATIONS.length) return;

    await App.DB.tx(async () => {
      for (let v = current; v < MIGRATIONS.length; v++) {
        await App.DB.exec(MIGRATIONS[v]);
        await App.DB.exec(`PRAGMA user_version = ${v + 1}`);
      }
    });

    // v3 升级后，同步缺失的配置对象
    const newVersion = (await App.DB.get('PRAGMA user_version')).user_version;
    if (current < 3 && newVersion >= 3) {
      await syncConfig();
    }
  }

  /**
   * v3 升级时把 app.config.js 里的对象同步进库：插入缺失的对象（旧版 subModel 会被 Model 转成独立的明细对象，
   * object_key 仍是 `<主对象>_detail`，与旧数据一致），并给还没有汇总规则的已有主对象补上规则。
   */
  async function syncConfig() {
    const cfg = window.APP_CONFIG || {};
    const normalized = App.Model.normalizeConfig(cfg);

    await App.DB.tx(async () => {
      // 插入缺失的菜单分组
      for (const g of normalized.menuGroups || []) {
        await App.DB.run(
          'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(0,?,?,?,0,?)',
          [g.name, g.key, g.icon || 'folder', g.sort || 10]
        );
      }

      const groupIds = {};
      const groups = await App.DB.all('SELECT id, menu_key FROM sys_menu WHERE parent_id=0');
      groups.forEach(g => { groupIds[g.menu_key] = g.id; });

      // 插入缺失的对象元数据
      let sort = 10;
      for (const obj of normalized.objects || []) {
        const exists = await App.DB.get('SELECT id, rules_json FROM sys_object_meta WHERE object_key=?', [obj.object_key]);
        if (exists) {
          const hasRules = (() => { try { return JSON.parse(exists.rules_json || '[]').length > 0; } catch (e) { return false; } })();
          if (obj.object_type === 'main' && obj.rules.length && !hasRules) {
            await App.DB.run('UPDATE sys_object_meta SET rules_json=? WHERE id=?', [JSON.stringify(obj.rules), exists.id]);
          }
        } else {
          await App.DB.run(
            'INSERT INTO sys_object_meta(object_key,object_name,description,field_json,object_type,parent_key,display_field,rules_json,enable) VALUES(?,?,?,?,?,?,?,?,?)',
            [obj.object_key, obj.object_name, obj.description || '', JSON.stringify(obj.fields), obj.object_type, obj.parent_key, obj.display_field, JSON.stringify(obj.rules), obj.enable ? 1 : 0]
          );

          // 只为主对象创建菜单
          if (obj.object_type === 'main' && obj.menu !== false) {
            const menu = obj.menu || {};
            await App.DB.run(
              'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(?,?,?,?,1,?)',
              [groupIds[menu.group] || 0, menu.name || obj.object_name, obj.object_key, menu.icon || 'table', menu.sort || sort++]
            );
          }
        }
      }
    });
  }

  /** 首次建库时写入 app.config.js 里声明的业务对象、菜单和示例数据 */
  async function seed() {
    const cfg = window.APP_CONFIG || {};
    const normalized = App.Model.normalizeConfig(cfg);

    await App.DB.tx(async () => {
      if (normalized.title) {
        await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)', ['app_title', normalized.title]);
      }

      const groupIds = {};
      for (const g of normalized.menuGroups || []) {
        const r = await App.DB.run(
          'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(0,?,?,?,0,?)',
          [g.name, g.key, g.icon || 'folder', g.sort || 10]
        );
        const m = await App.DB.get('SELECT id FROM sys_menu WHERE menu_key=?', [g.key]);
        groupIds[g.key] = m ? m.id : r.lastId;
      }

      let sort = 10;
      for (const obj of normalized.objects || []) {
        await App.DB.run(
          'INSERT OR IGNORE INTO sys_object_meta(object_key,object_name,description,field_json,object_type,parent_key,display_field,rules_json,enable) VALUES(?,?,?,?,?,?,?,?,?)',
          [obj.object_key, obj.object_name, obj.description || '', JSON.stringify(obj.fields), obj.object_type, obj.parent_key, obj.display_field, JSON.stringify(obj.rules), obj.enable ? 1 : 0]
        );

        if (obj.object_type === 'main' && obj.menu !== false) {
          const menu = obj.menu || {};
          await App.DB.run(
            'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(?,?,?,?,1,?)',
            [groupIds[menu.group] || 0, menu.name || obj.object_name, obj.object_key, menu.icon || 'table', menu.sort || sort++]
          );
        }
      }

      // 插入示例数据：被关联的对象先插，sampleData 里的关联值按“目标对象 sampleData 的序号（从 1 开始）”解析成真实 id
      const sampleIds = {};
      const resolveRefs = (fields, rec) => {
        const out = { ...rec };
        fields.forEach((f) => {
          const ids = f.type === 'reference' && sampleIds[f.ref_object];
          const n = out[f.field_key];
          if (ids && Number.isInteger(n) && ids[n - 1]) out[f.field_key] = ids[n - 1];
        });
        return out;
      };
      for (const obj of sampleOrder(normalized.objects)) {
        sampleIds[obj.object_key] = [];
        const detailObjs = normalized.objects.filter((o) => o.parent_key === obj.object_key);
        for (const sample of obj.sampleData || []) {
          const { _details: rawDetails = {}, ...rest } = sample;
          const rec = resolveRefs(obj.fields, rest);
          const details = {};
          for (const d of detailObjs) {
            details[d.object_key] = (rawDetails[d.object_key] || []).map((row) => {
              const r = resolveRefs(d.fields, row);
              App.Model.computeFormulas(d.fields, r);
              return r;
            });
          }
          App.Model.applyRules(obj, rec, details);
          App.Model.computeFormulas(obj.fields, rec);

          const result = await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,creator) VALUES(?,?,NULL)',
            [obj.object_key, JSON.stringify(rec)]);
          sampleIds[obj.object_key].push(result.lastId);
          for (const d of detailObjs) {
            for (const row of details[d.object_key]) {
              await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,parent_id,creator) VALUES(?,?,?,NULL)',
                [d.object_key, JSON.stringify(row), result.lastId]);
            }
          }
        }
      }
    });
  }

  /** 主对象排序：被关联的对象排在前面（含明细字段的关联），有循环时保持原顺序 */
  function sampleOrder(objects) {
    const mains = objects.filter((o) => o.object_type === 'main');
    const deps = {};
    mains.forEach((o) => {
      const fields = [o, ...objects.filter((d) => d.parent_key === o.object_key)].flatMap((x) => x.fields);
      deps[o.object_key] = new Set(fields.filter((f) => f.type === 'reference' && f.ref_object !== o.object_key).map((f) => f.ref_object));
    });
    const out = [];
    const state = {};
    const visit = (o) => {
      if (state[o.object_key] === 2) return;
      if (state[o.object_key] === 1) return; // 循环引用：跳过，保持原顺序
      state[o.object_key] = 1;
      deps[o.object_key].forEach((k) => { const t = mains.find((m) => m.object_key === k); if (t) visit(t); });
      state[o.object_key] = 2;
      out.push(o);
    };
    mains.forEach(visit);
    return out;
  }

  App.Schema = { migrate, seed, BUILTIN_PAGES };
})();
