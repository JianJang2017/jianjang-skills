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
    // v2：附件登记表。附件二进制存在附件存储（OPFS / IndexedDB / Electron 数据目录），这里只记元信息
    `
    CREATE TABLE IF NOT EXISTS sys_attachment (
      file_id TEXT PRIMARY KEY,
      object_key TEXT NOT NULL,
      record_id INTEGER,
      field_key TEXT NOT NULL,
      name TEXT,
      size INTEGER,
      mime TEXT,
      path TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_attachment_record ON sys_attachment(object_key, record_id);
    `,
    // v3：用户角色。旧用户全部为 admin，保持升级前行为
    `
    ALTER TABLE sys_user ADD COLUMN role TEXT DEFAULT 'admin';
    `,
    // v4：乐观锁版本号。旧记录版本号为 1
    `
    ALTER TABLE sys_object_data ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
    `,
  ];

  /** 按 PRAGMA user_version 执行未执行过的建表脚本；以后新增表或字段时在 MIGRATIONS 末尾追加 */
  /** 补齐 sys_object_meta 的状态锁定/触发器/打印列（局域网服务端建表时已带，单机版旧库可能缺） */
  async function ensureMetaColumns() {
    const cols = new Set((await App.DB.all('PRAGMA table_info(sys_object_meta)')).map((c) => c.name));
    for (const col of ['lock_when', 'triggers', 'print']) {
      if (!cols.has(col)) await App.DB.exec(`ALTER TABLE sys_object_meta ADD COLUMN ${col} TEXT`);
    }
  }

  async function migrate() {
    const current = Number((await App.DB.get('PRAGMA user_version')).user_version) || 0;
    if (current >= MIGRATIONS.length) { await ensureMetaColumns(); return; }
    await App.DB.tx(async () => {
      for (let v = current; v < MIGRATIONS.length; v++) {
        await App.DB.exec(MIGRATIONS[v]);
        await App.DB.exec(`PRAGMA user_version = ${v + 1}`);
      }
    });
    await ensureMetaColumns();
    // 迁移完成后同步索引
    await syncIndexes();
    // 修复旧菜单图标（ticket → file-text）
    await fixMenuIcons();
  }

  /** 修复旧版菜单中不支持的图标名 */
  async function fixMenuIcons() {
    const iconMap = { ticket: 'file-text', order: 'cart', product: 'box' };
    for (const [oldIcon, newIcon] of Object.entries(iconMap)) {
      await App.DB.run("UPDATE sys_menu SET icon=? WHERE icon=?", [newIcon, oldIcon]);
    }
  }

  /**
   * 同步表达式索引：根据元数据中 indexed: true 的字段创建或删除索引。
   * 索引命名规则：idx_od_<object_key>_<field_key>
   */
  async function syncIndexes() {
    // 读取当前所有索引
    const existing = await App.DB.all("SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_od_%'");
    const existingSet = new Set(existing.map((r) => r.name));
    const needed = new Set();

    // 读取所有对象的元数据
    const metas = await App.DB.all('SELECT object_key, field_json FROM sys_object_meta WHERE object_type="main"');
    for (const m of metas) {
      const fields = JSON.parse(m.field_json || '[]');
      for (const f of fields) {
        if (f.indexed && !f.deprecated) {
          const idxName = `idx_od_${m.object_key}_${f.field_key}`;
          needed.add(idxName);
          if (!existingSet.has(idxName)) {
            // 创建索引
            const sql = `CREATE INDEX IF NOT EXISTS ${idxName} ON sys_object_data(json_extract(data_json,'$.${f.field_key}')) WHERE object_key='${m.object_key}'`;
            await App.DB.exec(sql);
          }
        }
      }
    }

    // 删除不再需要的索引
    for (const name of existingSet) {
      if (!needed.has(name)) {
        await App.DB.exec(`DROP INDEX IF EXISTS ${name}`);
      }
    }
  }

  /** 首次建库时写入 app.config.js 里声明的业务对象、菜单和示例数据 */
  async function seed() {
    const cfg = window.APP_CONFIG || {};
    const normalized = App.Model.normalizeConfig(cfg);

    await App.DB.tx(async () => {
      if (normalized.title) {
        await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)', ['app_title', normalized.title]);
      }
      if (normalized.company) {
        for (const k of ['name', 'address', 'phone']) {
          await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)', [`company_${k}`, normalized.company[k] || '']);
        }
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

      // 如果配置了看板，添加看板菜单项
      if (normalized.dashboard && (normalized.dashboard.cards || normalized.dashboard.charts)) {
        await App.DB.run(
          'INSERT OR IGNORE INTO sys_menu(parent_id,menu_name,menu_key,icon,is_custom_object,sort) VALUES(0,?,?,?,0,?)',
          ['统计看板', 'dashboard', 'chart', 1]
        );
      }

      let sort = 10;
      for (const obj of normalized.objects || []) {
        await App.DB.run(
          'INSERT OR IGNORE INTO sys_object_meta(object_key,object_name,description,field_json,object_type,parent_key,display_field,rules_json,min_rows,enable,lock_when,triggers,print) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [obj.object_key, obj.object_name, obj.description || '', JSON.stringify(obj.fields), obj.object_type, obj.parent_key, obj.display_field, JSON.stringify(obj.rules), obj.min_rows || 0, obj.enable ? 1 : 0,
           obj.lock_when ? JSON.stringify(obj.lock_when) : null,
           obj.triggers ? JSON.stringify(obj.triggers) : null,
           obj.print ? JSON.stringify(obj.print) : null]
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

      // 记录本次生效的 spec 快照，作为以后重新生成时增量迁移的三方合并基线
      await writeSpecSnapshot(normalized, cfg.specHash);
    });
  }

  /** 快照不含示例数据：示例数据只在首次建库时写入，不参与迁移比对 */
  function specSnapshot(normalized) {
    const { sampleData, specHash, ...rest } = normalized || {};
    return {
      ...rest,
      objects: (rest.objects || []).map(({ sampleData: _s, ...o }) => o),
    };
  }

  /** 写入 applied_spec_json / applied_spec_hash；必须在事务内调用 */
  async function writeSpecSnapshot(normalized, hash) {
    await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)',
      ['applied_spec_json', JSON.stringify(specSnapshot(normalized))]);
    await App.DB.run('INSERT OR REPLACE INTO sys_setting(setting_key,setting_value) VALUES(?,?)',
      ['applied_spec_hash', hash || '']);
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

  App.Schema = { migrate, seed, specSnapshot, writeSpecSnapshot, syncIndexes, BUILTIN_PAGES };
})();
