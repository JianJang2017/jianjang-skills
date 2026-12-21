/*
 * 极简 zip（UMD）：只支持 STORE（不压缩），用于备份导出/导入，浏览器和 Node 测试共用。
 *   write([{ name, data }]) → Uint8Array（文件名按 UTF-8 写入）
 *   read(bytes) → [{ name, data }]，逐条校验 CRC32；遇到压缩条目直接报错
 *   isZip(bytes) → 是否以 PK\x03\x04 开头
 */
(function (root, factory) {
  const Zip = factory();
  if (typeof module === 'object' && module.exports) module.exports = Zip;
  else { root.App = root.App || {}; root.App.Zip = Zip; }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    TABLE[n] = c >>> 0;
  }
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function toBytes(d) {
    if (typeof d === 'string') return new TextEncoder().encode(d);
    if (d instanceof Uint8Array) return d;
    return new Uint8Array(d);
  }
  function dosTime(d) {
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    };
  }

  function write(entries, now = new Date()) {
    if (entries.length > 0xffff) throw new Error('备份文件数量过多（超过 65535 个）');
    const { time, date } = dosTime(now);
    const enc = new TextEncoder();
    const parts = [];
    const centrals = [];
    let offset = 0;
    for (const e of entries) {
      const name = enc.encode(e.name);
      const data = toBytes(e.data);
      const crc = crc32(data);
      const h = new Uint8Array(30 + name.length);
      const v = new DataView(h.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
      v.setUint16(8, 0, true); v.setUint16(10, time, true); v.setUint16(12, date, true);
      v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true);
      v.setUint16(26, name.length, true); h.set(name, 30);
      const c = new Uint8Array(46 + name.length);
      const w = new DataView(c.buffer);
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true);
      w.setUint16(8, 0x0800, true); w.setUint16(10, 0, true); w.setUint16(12, time, true);
      w.setUint16(14, date, true); w.setUint32(16, crc, true); w.setUint32(20, data.length, true);
      w.setUint32(24, data.length, true); w.setUint16(28, name.length, true); w.setUint32(42, offset, true);
      c.set(name, 46);
      parts.push(h, data);
      centrals.push(c);
      offset += h.length + data.length;
      if (offset > 0xffffffff) throw new Error('备份超过 4 GB，请改用数据目录备份');
    }
    const cdSize = centrals.reduce((s, c) => s + c.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + cdSize + 22);
    let p = 0;
    for (const part of [...parts, ...centrals, end]) { out.set(part, p); p += part.length; }
    return out;
  }

  function read(input) {
    const b = toBytes(input);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
      if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 zip 文件');
    const count = v.getUint16(eocd + 10, true);
    let p = v.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    const out = [];
    for (let n = 0; n < count; n++) {
      if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('zip 目录损坏');
      const method = v.getUint16(p + 10, true);
      const crc = v.getUint32(p + 16, true);
      const size = v.getUint32(p + 20, true);
      const nl = v.getUint16(p + 28, true);
      const off = v.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (name.endsWith('/')) continue; // 目录条目
      if (method !== 0) throw new Error(`不支持压缩的 zip 条目：${name}（请使用本应用导出的备份）`);
      if (v.getUint32(off, true) !== 0x04034b50) throw new Error(`zip 条目损坏：${name}`);
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      if (start + size > b.length) throw new Error(`zip 条目不完整：${name}`);
      const data = b.subarray(start, start + size);
      if (crc32(data) !== crc) throw new Error(`zip 条目校验失败：${name}`);
      out.push({ name, data });
    }
    return out;
  }

  function isZip(b) {
    return !!b && b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  }

  return { write, read, crc32, isZip };
});
