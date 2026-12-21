/*
 * 表结构与种子数据。
 * 版本号记录在 PRAGMA user_version；新增表/字段时在 MIGRATIONS 末尾追加一项，不要修改已发布的项。
 */
(function () {
  const App = (window.App = window.App || {});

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
  ];

  /** 内置页面的 menu_key，菜单管理里不允许删除或改 key */
  const BUILTIN_PAGES = ['object_meta', 'menu_setting', 'user_setting', 'system_setting', 'operation_log'];

  async function migrate() {
    const row = await App.DB.get('PRAGMA user_version');
    const current = row ? Number(row.user_version) : 0;
    for (let v = current; v < MIGRATIONS.length; v++) {
      await App.DB.tx(async () => {
        await App.DB.exec(MIGRATIONS[v]);
        await App.DB.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  /** 首次建库时写入 app.config.js 里声明的业务对象、菜单和示例数据 */
  async function seed() {
    const cfg = window.APP_CONFIG || {};
    await App.DB.tx(async () => {
      if (cfg.title) {
        await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)', ['app_title', cfg.title]);
      }
      const groupIds = {};
      for (const g of cfg.menuGroups || []) {
        const r = await App.DB.run(
          'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(0,?,?,?,0,?)',
          [g.name, g.key, g.icon || 'folder', g.sort || 10]
        );
        const m = await App.DB.get('SELECT id FROM sys_menu WHERE menu_key=?', [g.key]);
        groupIds[g.key] = m ? m.id : r.lastId;
      }
      let sort = 10;
      for (const obj of cfg.objects || []) {
        await App.DB.run(
          'INSERT OR IGNORE INTO sys_object_meta(object_key,object_name,description,field_json) VALUES(?,?,?,?)',
          [obj.object_key, obj.object_name, obj.description || '', JSON.stringify(App.Meta.normalizeFields(obj.fields || []))]
        );
        if (obj.menu !== false) {
          const menu = obj.menu || {};
          await App.DB.run(
            'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(?,?,?,?,1,?)',
            [groupIds[menu.group] || 0, menu.name || obj.object_name, obj.object_key, menu.icon || 'table', menu.sort || sort++]
          );
        }
        // 插入示例数据（主表）
        for (const rec of obj.sampleData || []) {
          const details = rec._details || [];
          delete rec._details; // 不要把 _details 存到主表 data_json 里
          const result = await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,creator) VALUES(?,?,NULL)',
            [obj.object_key, JSON.stringify(rec)]);
          const parentId = result.lastId;

          // 插入子模型明细数据
          if (obj.subModel && details.length > 0) {
            for (const detail of details) {
              await App.DB.run('INSERT INTO sys_object_data(object_key,data_json,parent_id,creator) VALUES(?,?,?,NULL)',
                [obj.object_key + '_detail', JSON.stringify(detail), parentId]);
            }
          }
        }
      }
    });
  }

  App.Schema = { migrate, seed, BUILTIN_PAGES };
})();
