/*
 * 数据库驱动层：上层模块只调用 App.DB 的异步接口，不关心底层是哪种驱动。
 *   - 浏览器：sql.js(wasm) 内存库 + 每次写入后整库持久化到 OPFS（不可用时回退 IndexedDB）
 *   - 浏览器（局域网）：HttpAdapter，通过 /api 接口访问服务端数据库
 *   - Electron：同样用 sql.js，每次写入后经 preload 的 window.nativeStore 原子写回磁盘上的 .db 文件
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

  // 版本 2 新增 attachments（附件）和 backups（迁移前备份）两个 store；db.js 和 files.js 共用这一个入口，版本号必须一致
  const IDB_STORES = ['files', 'attachments', 'backups'];
  function idbOpen() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 2);
      req.onupgradeneeded = () => {
        IDB_STORES.forEach((n) => { if (!req.result.objectStoreNames.contains(n)) req.result.createObjectStore(n); });
      };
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

  /* ---------- Electron 持久化：主进程读写真实的 .db 文件 ---------- */
  const fileStore = {
    name: 'file',
    path: '',
    async available() {
      return !!window.nativeStore;
    },
    async load() {
      const info = await window.nativeStore.info();
      this.path = info.dbPath;
      const bytes = await window.nativeStore.load();
      return bytes && bytes.length ? new Uint8Array(bytes) : null;
    },
    async save(bytes) {
      await window.nativeStore.save(bytes);
    },
  };

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* ---------- HttpAdapter：局域网模式 ---------- */
  function createHttpDriver() {
    let txId = null;
    let txDepth = 0;
    const TOKEN_KEY = 'local_app_token';

    function getToken() {
      return sessionStorage.getItem(TOKEN_KEY);
    }

    function setToken(token) {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
    }

    async function request(method, path, body) {
      const headers = { 'Content-Type': 'application/json' };
      const token = getToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });

      if (res.status === 401) {
        setToken(null);
        // 触发重新登录
        if (App.Auth && App.Auth.handleUnauthorized) {
          App.Auth.handleUnauthorized();
        }
        throw new Error('登录已过期，请重新登录');
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `请求失败 (${res.status})`);
      }
      return data;
    }

    return {
      kind: 'http',
      async open() {
        const info = await request('GET', '/api/info');
        return { isNew: info.isNew, title: info.title };
      },
      async all(sql, params = []) {
        const data = await request('POST', '/api/query', { sql, params, tx_id: txId });
        return data.rows || [];
      },
      async run(sql, params = []) {
        const data = await request('POST', '/api/exec', { sql, params, tx_id: txId });
        return { lastId: data.lastId, changes: data.changes };
      },
      async exec(sql) {
        await request('POST', '/api/exec', { sql, params: [], tx_id: txId });
      },
      async begin() {
        txDepth++;
        if (txDepth === 1) {
          const data = await request('POST', '/api/tx/begin');
          txId = data.tx_id;
        }
      },
      async commit() {
        txDepth--;
        if (txDepth === 0 && txId) {
          await request('POST', '/api/tx/commit', { tx_id: txId });
          txId = null;
        }
      },
      async rollback() {
        if (txId) {
          try {
            await request('POST', '/api/tx/rollback', { tx_id: txId });
          } catch (e) { /* 忽略 */ }
          txId = null;
        }
        txDepth = 0;
      },
      async exportBytes() {
        // 局域网模式下不支持直接导出字节，需要走备份接口
        throw new Error('局域网模式请使用"下载备份"功能');
      },
      async importBytes(bytes) {
        throw new Error('局域网模式请使用"还原备份"功能');
      },
      storageInfo() {
        return { store: 'lan', path: '' };
      },
      getToken,
      setToken,
      request,
    };
  }

  /* ---------- SAHPool Worker 驱动 ---------- */
  function createWorkerDriver() {
    let worker = null;
    let pending = new Map();
    let reqId = 0;
    let fallbackReason = '';

    function postMessage(op, data = {}) {
      return new Promise((resolve, reject) => {
        const id = ++reqId;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('Worker 操作超时'));
        }, 30000);
        pending.set(id, { resolve, reject, timer });
        worker.postMessage({ id, op, ...data });
      });
    }

    return {
      kind: 'sqlite-wasm',
      fallbackReason: () => fallbackReason,
      async open() {
        // 检查 SAHPool 可用性
        if (!navigator.storage?.getDirectory) {
          fallbackReason = '浏览器不支持 OPFS';
          throw new Error(fallbackReason);
        }

        // 检查 sqlite-wasm 是否已加载
        if (!window.sqlite3InitModule) {
          fallbackReason = 'sqlite-wasm 未加载';
          throw new Error(fallbackReason);
        }

        // Web Locks：检测多标签页
        try {
          const lock = await navigator.locks.request('local-app-db', { ifAvailable: true }, (lock) => {
            if (!lock) {
              throw new Error('应用已在其他标签页打开');
            }
            return lock;
          });
          if (!lock) {
            fallbackReason = '应用已在其他标签页打开';
            throw new Error(fallbackReason);
          }
        } catch (e) {
          if (e.message.includes('其他标签页')) {
            fallbackReason = e.message;
            throw e;
          }
          // Web Locks API 不可用，继续
        }

        // 申请持久化存储
        try {
          if (navigator.storage?.persist) {
            await navigator.storage.persist();
          }
        } catch (e) {
          // 忽略
        }

        // 启动 Worker
        worker = new Worker('js/db-worker.js');
        worker.onmessage = (e) => {
          const { id, ok, result, error, ready } = e.data;
          if (ready) return; // Worker 就绪通知
          const p = pending.get(id);
          if (p) {
            pending.delete(id);
            clearTimeout(p.timer);
            if (ok) p.resolve(result);
            else p.reject(new Error(error));
          }
        };
        worker.onerror = (e) => {
          fallbackReason = `Worker 错误: ${e.message}`;
          // 拒绝所有待处理请求
          for (const [id, p] of pending) {
            clearTimeout(p.timer);
            p.reject(new Error(fallbackReason));
          }
          pending.clear();
        };

        // 等待 Worker 就绪
        await new Promise((resolve, reject) => {
          const handler = (e) => {
            if (e.data.ready) {
              worker.removeEventListener('message', handler);
              resolve();
            }
          };
          worker.addEventListener('message', handler);
          setTimeout(() => reject(new Error('Worker 启动超时')), 5000);
        });

        // 初始化 SAHPool
        try {
          await postMessage('init');
        } catch (e) {
          fallbackReason = `SAHPool 初始化失败: ${e.message}`;
          throw e;
        }

        return { isNew: false }; // 暂时假设不是新库
      },
      async all(sql, params = []) {
        return postMessage('all', { sql, params });
      },
      async run(sql, params = []) {
        return postMessage('run', { sql, params });
      },
      async exec(sql) {
        return postMessage('exec', { sql });
      },
      async begin() {
        return postMessage('begin');
      },
      async commit() {
        return postMessage('commit');
      },
      async rollback() {
        return postMessage('rollback');
      },
      async exportBytes() {
        return postMessage('export');
      },
      async importBytes(bytes) {
        return postMessage('import', { bytes });
      },
      storageInfo() {
        return { store: 'SAHPool', path: 'OPFS (sqlite-wasm)' };
      },
    };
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
        if (await fileStore.available()) store = fileStore;
        else store = (await opfsStore.available()) ? opfsStore : idbStore;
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
        return { store: store ? store.name : '未知', path: store && store.path };
      },
    };
  }

  const SQLITE_HEADER = 'SQLite format 3\u0000';

  let driver = null;
  let lanInfo = null; // 局域网模式信息
  let workerDriver = null; // Worker 驱动实例
  let workerFallbackReason = ''; // Worker 回退原因

  App.DB = {
    async init() {
      // Electron 模式
      if (window.nativeStore) {
        driver = createSqlJsDriver();
        return driver.open();
      }

      // 检查是否为局域网模式：通过 http(s) 打开时尝试请求 /api/info
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        try {
          const res = await fetch('/api/info', { method: 'GET' });
          if (res.ok) {
            const info = await res.json();
            if (info.mode === 'lan') {
              lanInfo = info;
              driver = createHttpDriver();
              return { isNew: info.isNew, title: info.title };
            }
          }
        } catch (e) {
          // 不是局域网模式，继续尝试本地驱动
        }
      }

      // 尝试 SAHPool Worker 驱动
      try {
        workerDriver = createWorkerDriver();
        const result = await workerDriver.open();
        driver = workerDriver;
        return result;
      } catch (e) {
        workerFallbackReason = workerDriver?.fallbackReason?.() || e.message;
        console.warn('SAHPool 不可用，回退到 sql.js:', workerFallbackReason);
        workerDriver = null;
      }

      // 回退到 sql.js
      driver = createSqlJsDriver();
      return driver.open();
    },
    get kind() {
      return driver && driver.kind;
    },
    get lanInfo() {
      return lanInfo;
    },
    get workerFallbackReason() {
      return workerFallbackReason;
    },
    isLan: () => driver && driver.kind === 'http',
    isWorker: () => driver && driver.kind === 'sqlite-wasm',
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
    /** 当前使用的持久化方式：'file'（Electron）| 'OPFS' | 'IndexedDB' | 'lan'（局域网）；附件和备份存储跟随它 */
    storeName: () => driver.storageInfo().store,
    idbOpen,
    /** 导入前校验文件头，防止把任意文件当数据库覆盖掉现有数据 */
    async importBytes(bytes) {
      const head = String.fromCharCode.apply(null, Array.from(bytes.slice(0, 16)));
      if (head !== SQLITE_HEADER) throw new Error('不是有效的 SQLite 数据库文件');
      await driver.importBytes(bytes);
    },
    async storageInfo() {
      if (driver.kind === 'http') {
        return {
          type: '局域网模式',
          location: location.origin,
          engine: '服务端 SQLite (node:sqlite)',
          size: 'N/A',
          description: '数据存储在服务端，由管理员统一管理',
        };
      }
      if (driver.kind === 'sqlite-wasm') {
        const bytes = await driver.exportBytes().catch(() => null);
        const size = bytes ? `${(bytes.length / 1024 / 1024).toFixed(2)} MB` : 'N/A';
        return {
          type: '浏览器（SAHPool）',
          location: 'Origin Private File System (sqlite-wasm)',
          engine: 'sqlite-wasm SAHPool VFS (Web Worker)',
          size,
          description: '数据存储在浏览器私有文件系统，增量写盘性能更好',
        };
      }
      const bytes = await driver.exportBytes();
      const size = `${(bytes.length / 1024 / 1024).toFixed(2)} MB`;
      const { store, path } = driver.storageInfo();
      if (store === 'file') {
        return {
          type: '桌面版（本地文件）',
          location: path || '未知路径',
          engine: 'sql.js (WebAssembly)',
          size,
          description: '数据保存在这个 .db 文件里，可直接复制备份',
        };
      }
      // sql.js 回退模式
      const fallbackInfo = workerFallbackReason ? `（回退原因：${workerFallbackReason}）` : '';
      return {
        type: `浏览器（${store}${fallbackInfo}）`,
        location: store === 'OPFS' ? 'Origin Private File System' : 'IndexedDB (local-app-store)',
        engine: 'sql.js (WebAssembly)（兼容模式）',
        size,
        description: store === 'OPFS'
          ? '数据存储在浏览器私有文件系统，性能更好'
          : '数据存储在浏览器 IndexedDB，作为 OPFS 的兜底方案',
      };
    },
    // 导出给 auth.js 用的 HTTP 驱动接口
    http: {
      getToken: () => driver && driver.getToken ? driver.getToken() : null,
      setToken: (token) => driver && driver.setToken && driver.setToken(token),
      request: (method, path, body) => driver && driver.request ? driver.request(method, path, body) : null,
    },
  };
})();
