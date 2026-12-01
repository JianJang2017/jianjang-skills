/*
 * 数据库驱动层：上层模块只调用 App.DB 的异步接口，不关心底层是哪种驱动。
 *   - 浏览器：sql.js(wasm) 内存库 + 每次写入后整库持久化到 OPFS（不可用时回退 IndexedDB）
 *   - Electron：preload 暴露的 window.nativeDB（主进程 better-sqlite3 直接读写磁盘文件）
 * 接口：init / all / get / run / exec / tx / exportBytes / importBytes / storageInfo
 */
(function () {
  const App = (window.App = window.App || {});
  const DB_FILE = 'local_app.db';
  const IDB_NAME = 'local-app-store';

  /* ---------- 浏览器持久化：OPFS 优先，IndexedDB 兜底 ---------- */
  const opfsStore = {
    name: 'OPFS',
    async available() {
      try {
        if (!navigator.storage || !navigator.storage.getDirectory) return false;
        await navigator.storage.getDirectory();
        return true;
      } catch (e) {
        return false;
      }
    },
    async load() {
      const root = await navigator.storage.getDirectory();
      const fh = await root.getFileHandle(DB_FILE, { create: true });
      const buf = await (await fh.getFile()).arrayBuffer();
      return buf.byteLength ? new Uint8Array(buf) : null;
    },
    async save(bytes) {
      const root = await navigator.storage.getDirectory();
      const fh = await root.getFileHandle(DB_FILE, { create: true });
      const w = await fh.createWritable();
      await w.write(bytes);
      await w.close();
    },
  };

  function idbOpen() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('files');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  const idbStore = {
    name: 'IndexedDB',
    async available() {
      return typeof indexedDB !== 'undefined';
    },
    async load() {
      const idb = await idbOpen();
      return new Promise((resolve, reject) => {
        const req = idb.transaction('files', 'readonly').objectStore('files').get(DB_FILE);
        req.onsuccess = () => resolve(req.result ? new Uint8Array(req.result) : null);
        req.onerror = () => reject(req.error);
      });
    },
    async save(bytes) {
      const idb = await idbOpen();
      return new Promise((resolve, reject) => {
        const tx = idb.transaction('files', 'readwrite');
        tx.objectStore('files').put(bytes, DB_FILE);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
  };

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* ---------- sql.js 驱动 ---------- */
  function createSqlJsDriver() {
    let SQL = null;
    let db = null;
    let store = null;
    let txDepth = 0;
    let saving = Promise.resolve();

    function persist() {
      // 串行化写盘，避免并发 createWritable 冲突
      const bytes = db.export();
      saving = saving.then(() => store.save(bytes));
      return saving;
    }

    return {
      kind: 'sql.js',
      async open() {
        SQL = await window.initSqlJs({ wasmBinary: base64ToBytes(window.SQL_WASM_BASE64) });
        store = (await opfsStore.available()) ? opfsStore : idbStore;
        const bytes = await store.load();
        db = bytes ? new SQL.Database(bytes) : new SQL.Database();
        db.run('PRAGMA foreign_keys = ON');
        return { isNew: !bytes };
      },
      async all(sql, params = []) {
        const stmt = db.prepare(sql);
        try {
          stmt.bind(params);
          const rows = [];
          while (stmt.step()) rows.push(stmt.getAsObject());
          return rows;
        } finally {
          stmt.free();
        }
      },
      async run(sql, params = []) {
        db.run(sql, params);
        const changes = db.getRowsModified();
        const lastId = db.exec('SELECT last_insert_rowid() AS id')[0].values[0][0];
        if (txDepth === 0) await persist();
        return { lastId, changes };
      },
      async exec(sql) {
        db.exec(sql);
        if (txDepth === 0) await persist();
      },
      async begin() {
        txDepth++;
        if (txDepth === 1) db.run('BEGIN');
      },
      async commit() {
        txDepth--;
        if (txDepth === 0) {
          db.run('COMMIT');
          await persist();
        }
      },
      async rollback() {
        txDepth = 0;
        try { db.run('ROLLBACK'); } catch (e) { /* 已无活动事务 */ }
      },
      async exportBytes() {
        return db.export();
      },
      async importBytes(bytes) {
        const next = new SQL.Database(bytes);
        db.close();
        db = next;
        db.run('PRAGMA foreign_keys = ON');
        await persist();
      },
      storageInfo() {
        return {
          type: `浏览器（${store ? store.name : '未知'}）`,
          location: store ? store.name : '未知',
          engine: 'sql.js'
        };
      },
    };
  }

  /* ---------- Electron 驱动：所有调用经 IPC 转给主进程 better-sqlite3 ---------- */
  function createNativeDriver(native) {
    return {
      kind: 'better-sqlite3',
      open: () => native.open(),
      all: (sql, params = []) => native.all(sql, params),
      run: (sql, params = []) => native.run(sql, params),
      exec: (sql) => native.exec(sql),
      begin: () => native.exec('BEGIN'),
      commit: () => native.exec('COMMIT'),
      rollback: () => native.exec('ROLLBACK').catch(() => {}),
      exportBytes: () => native.exportBytes(),
      importBytes: (bytes) => native.importBytes(bytes),
      storageInfo: () => ({
        type: 'Electron（本地文件）',
        location: native.dbPath || '未知路径',
        engine: 'better-sqlite3'
      }),
    };
  }

  const SQLITE_HEADER = 'SQLite format 3\u0000';

  let driver = null;
  App.DB = {
    async init() {
      driver = window.nativeDB ? createNativeDriver(window.nativeDB) : createSqlJsDriver();
      return driver.open();
    },
    get kind() {
      return driver && driver.kind;
    },
    all: (sql, params) => driver.all(sql, params),
    async get(sql, params) {
      const rows = await driver.all(sql, params);
      return rows[0] || null;
    },
    run: (sql, params) => driver.run(sql, params),
    exec: (sql) => driver.exec(sql),
    /** 事务：fn 内的写操作要么全部成功，要么全部回滚 */
    async tx(fn) {
      await driver.begin();
      try {
        const result = await fn();
        await driver.commit();
        return result;
      } catch (e) {
        await driver.rollback();
        throw e;
      }
    },
    exportBytes: () => driver.exportBytes(),
    /** 导入前校验文件头，防止把任意文件当数据库覆盖掉现有数据 */
    async importBytes(bytes) {
      const head = String.fromCharCode.apply(null, Array.from(bytes.slice(0, 16)));
      if (head !== SQLITE_HEADER) throw new Error('不是有效的 SQLite 数据库文件');
      await driver.importBytes(bytes);
    },
    async storageInfo() {
      if (window.nativeDB) {
        const path = window.nativeDB.dbPath || '';
        return {
          type: 'Electron（本地文件）',
          location: path,
          engine: 'better-sqlite3',
          description: '数据存储在系统用户目录',
        };
      }
      const bytes = await driver.exportBytes();
      const sizeMB = (bytes.length / 1024 / 1024).toFixed(2);
      const storeName = driver.storageInfo ? driver.storageInfo().location : '未知';
      return {
        type: `浏览器（${storeName}）`,
        location: storeName === 'OPFS'
          ? 'Origin Private File System'
          : 'IndexedDB (local-app-store)',
        engine: 'sql.js (WebAssembly)',
        size: `${sizeMB} MB`,
        description: storeName === 'OPFS'
          ? '数据存储在浏览器私有文件系统，性能更好'
          : '数据存储在浏览器 IndexedDB，作为 OPFS 的兜底方案',
      };
    },
  };
})();
