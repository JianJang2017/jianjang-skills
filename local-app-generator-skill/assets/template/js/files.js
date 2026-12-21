/*
 * 附件存储：二进制不进数据库，data_json 里只存 { file_id, name, size, mime, path }。
 *   - Electron：主进程写数据目录 attachments/YYYY-MM/<file_id>（渲染进程只传 file_id）
 *   - 浏览器：OPFS attachments/YYYY-MM/<file_id>，不可用时存 IndexedDB 的 attachments store
 * 存储选择跟随 App.DB（同一顺序：file → OPFS → IndexedDB）。
 * 接口：put / get / remove / list / storageInfo / migrateLegacy / cleanOrphans，以及内部用的 Backups。
 */
(function () {
  const App = (window.App = window.App || {});
  const ID_RE = /^\d{6}-[0-9a-f]{32}$/;

  function checkId(id) {
    if (!ID_RE.test(String(id))) throw new Error(`无效的附件标识：${id}`);
  }
  function newId() {
    const d = new Date();
    const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    const rnd = crypto.getRandomValues(new Uint8Array(16));
    return `${ym}-${Array.from(rnd, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  /** 展示和备份用的相对路径；读写一律按 file_id 计算 */
  function pathOf(id) {
    return `attachments/${id.slice(0, 4)}-${id.slice(4, 6)}/${id}`;
  }
  async function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    return new Uint8Array(await data.arrayBuffer());
  }

  /* ---------- OPFS ---------- */
  async function opfsDir(parts, create) {
    let dir = await navigator.storage.getDirectory();
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
    return dir;
  }
  const opfs = {
    async save(id, bytes) {
      const dir = await opfsDir(['attachments', `${id.slice(0, 4)}-${id.slice(4, 6)}`], true);
      const w = await (await dir.getFileHandle(id, { create: true })).createWritable();
      await w.write(bytes);
      await w.close();
    },
    async load(id) {
      try {
        const dir = await opfsDir(['attachments', `${id.slice(0, 4)}-${id.slice(4, 6)}`], false);
        return await (await dir.getFileHandle(id)).getFile();
      } catch (e) {
        return null;
      }
    },
    async remove(id) {
      try {
        const dir = await opfsDir(['attachments', `${id.slice(0, 4)}-${id.slice(4, 6)}`], false);
        await dir.removeEntry(id);
      } catch (e) { /* 已不存在 */ }
    },
    async list() {
      const out = [];
      let root;
      try { root = await opfsDir(['attachments'], false); } catch (e) { return out; }
      for await (const [, month] of root.entries()) {
        if (month.kind !== 'directory') continue;
        for await (const [name, fh] of month.entries()) {
          if (fh.kind === 'file' && ID_RE.test(name)) out.push({ file_id: name, size: (await fh.getFile()).size });
        }
      }
      return out;
    },
  };

  /* ---------- IndexedDB（库和版本由 db.js 统一管理） ---------- */
  function idbReq(storeName, mode, fn) {
    return App.DB.idbOpen().then((idb) => new Promise((resolve, reject) => {
      const tx = idb.transaction(storeName, mode);
      const req = fn(tx.objectStore(storeName));
      let result;
      if (req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    }));
  }
  const idb = (storeName) => ({
    save: (id, bytes) => idbReq(storeName, 'readwrite', (s) => s.put(new Blob([bytes]), id)),
    async load(id) {
      const v = await idbReq(storeName, 'readonly', (s) => s.get(id));
      return v ? (v instanceof Blob ? v : new Blob([v])) : null;
    },
    remove: (id) => idbReq(storeName, 'readwrite', (s) => s.delete(id)),
    async list() {
      const out = [];
      await idbReq(storeName, 'readonly', (s) => {
        const req = s.openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return;
          out.push({ file_id: String(c.key), size: c.value && c.value.size != null ? c.value.size : 0 });
          c.continue();
        };
        return null;
      });
      return out;
    },
  });

  /* ---------- Electron ---------- */
  const native = {
    save: (id, bytes) => window.nativeStore.fileSave(id, bytes),
    async load(id) {
      const bytes = await window.nativeStore.fileLoad(id);
      return bytes ? new Blob([bytes]) : null;
    },
    remove: (id) => window.nativeStore.fileRemove(id),
    list: () => window.nativeStore.fileList(),
  };

  /* ---------- HTTP（局域网模式） ---------- */
  const http = {
    async save(id, bytes) {
      const formData = new FormData();
      formData.append('file', new Blob([bytes]), id);
      const token = App.DB.http.getToken();
      const res = await fetch(`/api/files/${id}`, {
        method: 'PUT',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
        body: formData,
      });
      if (!res.ok) throw new Error(`上传失败: ${res.status}`);
    },
    async load(id) {
      const token = App.DB.http.getToken();
      const res = await fetch(`/api/files/${id}`, {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
      });
      if (!res.ok) return null;
      return await res.blob();
    },
    async remove(id) {
      const token = App.DB.http.getToken();
      await fetch(`/api/files/${id}`, {
        method: 'DELETE',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
      });
    },
    async list() {
      // 局域网模式下从 sys_attachment 获取列表
      const rows = await App.DB.all('SELECT file_id, size FROM sys_attachment');
      return rows.map((r) => ({ file_id: r.file_id, size: r.size || 0 }));
    },
  };

  function backend() {
    if (App.DB.isLan()) return http;
    const s = App.DB.storeName();
    if (s === 'file') return native;
    if (s === 'OPFS') return opfs;
    return idb('attachments');
  }

  /** 写入附件，返回要存进 data_json 的元信息。fileId 只在还原备份时传入 */
  async function put(data, { name, mime } = {}, fileId) {
    const id = fileId || newId();
    checkId(id);
    const bytes = await toBytes(data);
    await backend().save(id, bytes);
    return { file_id: id, name: name || (data && data.name) || id, size: bytes.length, mime: mime || (data && data.type) || 'application/octet-stream', path: pathOf(id) };
  }

  /** 读取附件，返回 Blob；不存在时返回 null */
  async function get(id, mime) {
    checkId(id);
    const blob = await backend().load(id);
    if (!blob) return null;
    return mime ? blob.slice(0, blob.size, mime) : blob;
  }

  async function remove(id) {
    checkId(id);
    await backend().remove(id);
  }

  /** 删除一组附件，失败只记录不抛出（最多留下孤儿文件，可手动清理） */
  async function removeQuietly(ids) {
    for (const id of ids || []) {
      try { await remove(id); } catch (e) { console.warn('删除附件失败', id, e); }
    }
  }

  /** 附件存储里的全部文件：[{ file_id, size }] */
  const list = () => backend().list();

  /** 附件统计：已登记数量与大小，以及浏览器的存储配额 */
  async function storageInfo() {
    const r = await App.DB.get('SELECT COUNT(*) AS c, COALESCE(SUM(size),0) AS s FROM sys_attachment');
    const info = { store: App.DB.storeName(), count: Number(r.c) || 0, size: Number(r.s) || 0, quota: null, usage: null };
    if (info.store !== 'file' && navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        info.quota = est.quota;
        info.usage = est.usage;
      } catch (e) { /* 部分浏览器不支持 */ }
    }
    return info;
  }

  /** 删除附件存储里没有在 sys_attachment 登记的文件，返回 { count, size } */
  async function cleanOrphans() {
    const known = new Set((await App.DB.all('SELECT file_id FROM sys_attachment')).map((r) => r.file_id));
    let count = 0;
    let size = 0;
    for (const f of await list()) {
      if (known.has(f.file_id)) continue;
      await remove(f.file_id);
      count++;
      size += f.size || 0;
    }
    return { count, size };
  }

  /** 旧版附件：data_json 里带 Base64 data 的文件对象 */
  function isLegacyFile(v) {
    return !!(v && typeof v === 'object' && typeof v.data === 'string' && v.name && !v.file_id);
  }
  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** 还有多少条记录带旧版 Base64 附件（LIKE 粗筛，JS 精确判断） */
  async function legacyCandidates(afterId, limit) {
    const rows = await App.DB.all(
      `SELECT id, object_key, data_json FROM sys_object_data WHERE id > ? AND data_json LIKE '%"data":"%' ORDER BY id LIMIT ?`,
      [afterId, limit]
    );
    return rows;
  }

  /**
   * 把旧版 Base64 附件迁移到附件存储：每批 20 条记录、一批一个事务。
   * 中途关闭页面也没关系，已迁移的记录不再含 data，下次启动从剩余记录继续。
   * onProgress({ done, total })；返回迁移的附件数。
   */
  async function migrateLegacy(onProgress) {
    const BATCH = 20;
    const total = Number((await App.DB.get(`SELECT COUNT(*) AS c FROM sys_object_data WHERE data_json LIKE '%"data":"%'`)).c) || 0;
    if (!total) return 0;
    let done = 0;
    let moved = 0;
    let lastId = 0;
    for (;;) {
      const rows = await legacyCandidates(lastId, BATCH);
      if (!rows.length) break;
      lastId = rows[rows.length - 1].id;
      const written = [];
      const updates = [];
      try {
        for (const r of rows) {
          let data;
          try { data = JSON.parse(r.data_json || '{}'); } catch (e) { continue; }
          let changed = false;
          for (const [k, v] of Object.entries(data)) {
            if (!isLegacyFile(v)) continue;
            const m = await put(base64ToBytes(v.data), { name: v.name, mime: v.type || v.mime });
            written.push(m.file_id);
            data[k] = m;
            updates.push({ r, k, m });
            changed = true;
          }
          if (changed) r.next = JSON.stringify(data);
        }
        await App.DB.tx(async () => {
          for (const r of rows) {
            if (r.next) await App.DB.run('UPDATE sys_object_data SET data_json=? WHERE id=?', [r.next, r.id]);
          }
          for (const { r, k, m } of updates) {
            await App.DB.run('INSERT OR REPLACE INTO sys_attachment(file_id,object_key,record_id,field_key,name,size,mime,path) VALUES(?,?,?,?,?,?,?,?)',
              [m.file_id, r.object_key, r.id, k, m.name, m.size, m.mime, m.path]);
          }
        });
      } catch (err) {
        await removeQuietly(written);
        throw new Error(`旧附件迁移失败：${err.message}`);
      }
      moved += written.length;
      done += rows.length;
      if (onProgress) onProgress({ done: Math.min(done, total), total });
    }
    return moved;
  }

  /* ---------- 迁移前备份：OPFS backups/、IndexedDB backups store、Electron 数据目录 backups/ ---------- */
  const BACKUP_RE = /^pre-migrate-\d{8}-\d{6}\.db$/;
  const BACKUP_KEEP = 5;
  function backupBackend() {
    // 局域网模式：使用服务端备份接口
    if (App.DB.isLan()) {
      return {
        async save(n, b) {
          // 局域网模式下备份由服务端管理，这里调用预迁移备份接口
          const token = App.DB.http.getToken();
          await fetch('/api/backup/pre-migrate', {
            method: 'POST',
            headers: token ? { 'Authorization': `Bearer ${token}` } : {},
          });
        },
        load: async () => { throw new Error('局域网模式请在系统设置中下载备份'); },
        remove: async () => { /* 服务端管理 */ },
        list: async () => [],
      };
    }
    const s = App.DB.storeName();
    if (s === 'file') {
      return {
        save: (n, b) => window.nativeStore.backupSave(n, b),
        load: async (n) => { const b = await window.nativeStore.backupLoad(n); return b ? new Uint8Array(b) : null; },
        remove: (n) => window.nativeStore.backupRemove(n),
        list: () => window.nativeStore.backupList(),
      };
    }
    if (s === 'OPFS') {
      return {
        async save(n, b) {
          const w = await (await (await opfsDir(['backups'], true)).getFileHandle(n, { create: true })).createWritable();
          await w.write(b);
          await w.close();
        },
        async load(n) {
          try { return new Uint8Array(await (await (await opfsDir(['backups'], false)).getFileHandle(n)).getFile().then((f) => f.arrayBuffer())); } catch (e) { return null; }
        },
        async remove(n) { try { await (await opfsDir(['backups'], false)).removeEntry(n); } catch (e) { /* 已不存在 */ } },
        async list() {
          const out = [];
          let dir;
          try { dir = await opfsDir(['backups'], false); } catch (e) { return out; }
          for await (const [name, fh] of dir.entries()) if (fh.kind === 'file') out.push({ name, size: (await fh.getFile()).size });
          return out;
        },
      };
    }
    const b = idb('backups');
    return {
      save: b.save,
      load: async (n) => { const blob = await b.load(n); return blob ? new Uint8Array(await blob.arrayBuffer()) : null; },
      remove: b.remove,
      list: async () => (await b.list()).map((x) => ({ name: x.file_id, size: x.size })),
    };
  }

  const Backups = {
    /** 保存一份迁移前备份，返回文件名；超过 5 份删除最旧的 */
    async save(bytes) {
      const d = new Date();
      const p = (n) => String(n).padStart(2, '0');
      const name = `pre-migrate-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.db`;
      const be = backupBackend();
      await be.save(name, bytes);
      const all = await Backups.list();
      for (const old of all.slice(BACKUP_KEEP)) await be.remove(old.name);
      return name;
    },
    /** 新的在前 */
    async list() {
      return (await backupBackend().list()).filter((x) => BACKUP_RE.test(x.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
    },
    async load(name) {
      if (!BACKUP_RE.test(name)) throw new Error('无效的备份文件名');
      return backupBackend().load(name);
    },
  };

  App.Files = { put, get, remove, removeQuietly, list, storageInfo, cleanOrphans, migrateLegacy, isLegacyFile, pathOf, ID_RE };
  App.Backups = Backups;
})();
