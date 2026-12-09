/*
 * 数据库 schema：建表 + 种子数据。
 */
(function () {
  const App = (window.App = window.App || {});

  const { BUILTIN_PAGES } = App.Model;

  const MIGRATIONS = [
    // v1：用户、菜单、对象元数据、对象数据、操作日志、系统设置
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
      object_type TEXT DEFAULT 'main',      -- main 独立对象 / detail 明细对象
      parent_key TEXT DEFAULT NULL,         -- 明细对象所属的主对象
      display_field TEXT DEFAULT '',        -- 被关联时显示的字段
      rules_json TEXT DEFAULT '[]',         -- 汇总规则
      min_rows INTEGER DEFAULT 0,           -- 明细对象最少行数
      enable INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sys_object_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      object_key TEXT NOT NULL,
      data_json TEXT NOT NULL,
      parent_id INTEGER DEFAULT NULL,       -- 明细记录指向主记录
      creator INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(object_key) REFERENCES sys_object_meta(object_key)
    );
    CREATE INDEX IF NOT EXISTS idx_object_data_key ON sys_object_data(object_key);
    CREATE INDEX IF NOT EXISTS idx_object_data_parent ON sys_object_data(parent_id);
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
  ];

  /** 按 PRAGMA user_version 执行未执行过的建表脚本；以后新增表或字段时在 MIGRATIONS 末尾追加 */
  async function migrate() {
    const current = Number((await App.DB.get('PRAGMA user_version')).user_version) || 0;
    if (current >= MIGRATIONS.length) return;
    await App.DB.tx(async () => {
      for (let v = current; v < MIGRATIONS.length; v++) {
        await App.DB.exec(MIGRATIONS[v]);
        await App.DB.exec(`PRAGMA user_version = ${v + 1}`);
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
          'INSERT OR IGNORE INTO sys_object_meta(object_key,object_name,description,field_json,object_type,parent_key,display_field,rules_json,min_rows,enable) VALUES(?,?,?,?,?,?,?,?,?,?)',
          [obj.object_key, obj.object_name, obj.description || '', JSON.stringify(obj.fields), obj.object_type, obj.parent_key, obj.display_field, JSON.stringify(obj.rules), obj.min_rows || 0, obj.enable ? 1 : 0]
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
