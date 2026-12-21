/*
 * Excel/CSV 导入的纯函数（UMD）：导入向导和 Node 单元测试共用，不依赖 DOM 和数据库。
 *   mapHeaders(headers, fields)              → { mapping: {列序号: field_key}, unmatched: [列名], missingRequired: [field] }
 *   convertRow(row, mapping, fields, refIndex, skip) → { data, errors: [原因] }
 *   buildRefIndex(fields, refs)              → { field_key: Map(显示文本 → [id]) }
 *   templateHeaders(fields, skip)            → 模板表头（必填字段带 *）
 * 可导入字段：未隐藏、非公式/汇总目标、非附件。
 */
(function (root, factory) {
  const Importer = factory();
  if (typeof module === 'object' && module.exports) module.exports = Importer;
  else { root.App = root.App || {}; root.App.Importer = Importer; }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const MAX_ROWS = 10000;
  const TRUE_WORDS = ['是', 'true', '1', 'y', 'yes', '√', '✓', '启用', '开'];
  const FALSE_WORDS = ['否', 'false', '0', 'n', 'no', '×', '✗', '停用', '关'];

  /** 全角转半角、去空白和必填星号、转小写 */
  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/　/g, ' ')
      .replace(/[\s*]/g, '')
      .toLowerCase();
  }

  function importable(fields, skip) {
    return (fields || []).filter((f) => !f.deprecated && !f.formula && f.type !== 'file' && !(skip && skip.has(f.field_key)));
  }

  function templateHeaders(fields, skip) {
    return importable(fields, skip).map((f) => (f.required ? `${f.label}*` : f.label));
  }

  /** 三级匹配：显示名称 → field_key → 规范化文本。每个字段只匹配第一列 */
  function mapHeaders(headers, fields, skip) {
    const list = importable(fields, skip);
    const mapping = {};
    const used = new Set();
    const cols = (headers || []).map((h) => String(h == null ? '' : h).trim());
    const levels = [
      (h, f) => h.replace(/\*$/, '') === f.label,
      (h, f) => h === f.field_key,
      (h, f) => norm(h) === norm(f.label) || norm(h) === norm(f.field_key),
    ];
    for (const match of levels) {
      cols.forEach((h, i) => {
        if (!h || mapping[i] !== undefined) return;
        const f = list.find((x) => !used.has(x.field_key) && match(h, x));
        if (f) { mapping[i] = f.field_key; used.add(f.field_key); }
      });
    }
    const unmatched = cols.filter((h, i) => h && mapping[i] === undefined);
    const missingRequired = list.filter((f) => f.required && !used.has(f.field_key));
    return { mapping, unmatched, missingRequired };
  }

  function buildRefIndex(fields, refs) {
    const out = {};
    for (const f of fields || []) {
      if (f.type !== 'reference') continue;
      const lf = f.ref_display_field || (refs && refs.label && refs.label[f.ref_object]) || '';
      const m = new Map();
      for (const r of (refs && refs.records && refs.records[f.ref_object]) || []) {
        const k = String(lf && r.data[lf] != null ? r.data[lf] : '').trim();
        if (!k) continue;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(r.id);
      }
      out[f.field_key] = m;
    }
    return out;
  }

  const pad = (n) => String(n).padStart(2, '0');
  function validDate(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  /** Excel 序列号（1900 日期系统）、Date 对象、2026-1-2 / 2026/1/2 / 2026.1.2 / 2026年1月2日 */
  function toDate(v) {
    if (v instanceof Date && !isNaN(v)) return validDate(v.getFullYear(), v.getMonth() + 1, v.getDate());
    if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v).trim())) {
      const n = Number(v);
      if (n < 1 || n > 2958465) return null;
      const t = new Date(Math.round((Math.floor(n) - 25569) * 86400000));
      return validDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
    }
    const m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(?:[ T].*)?$/.exec(String(v).trim());
    return m ? validDate(Number(m[1]), Number(m[2]), Number(m[3])) : null;
  }

  function toNumber(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v).replace(/[,，\s¥￥$]/g, '');
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
    return Number(s);
  }

  /** 转换一行。row 为单元格数组（与表头同序），空单元格按未填写处理 */
  function convertRow(row, mapping, fields, refIndex, skip) {
    const data = {};
    const errors = [];
    const byKey = new Map(importable(fields, skip).map((f) => [f.field_key, f]));
    const cells = {};
    Object.entries(mapping || {}).forEach(([i, k]) => { cells[k] = row ? row[Number(i)] : undefined; });
    for (const f of byKey.values()) {
      let v = cells[f.field_key];
      if (typeof v === 'string') v = v.trim();
      const empty = v === undefined || v === null || v === '';
      if (f.type === 'switch') {
        if (empty) { data[f.field_key] = false; continue; }
        if (typeof v === 'boolean') { data[f.field_key] = v; continue; }
        const w = norm(v);
        if (TRUE_WORDS.includes(w)) data[f.field_key] = true;
        else if (FALSE_WORDS.includes(w)) data[f.field_key] = false;
        else errors.push(`「${f.label}」应填写“是”或“否”，实际为「${v}」`);
        continue;
      }
      if (empty) {
        if (f.required) errors.push(`「${f.label}」为必填`);
        data[f.field_key] = f.type === 'number' || f.type === 'reference' ? null : '';
        continue;
      }
      if (f.type === 'number') {
        const n = toNumber(v);
        if (n === null) errors.push(`「${f.label}」必须是数字，实际为「${v}」`);
        else data[f.field_key] = n;
      } else if (f.type === 'date') {
        const d = toDate(v);
        if (!d) errors.push(`「${f.label}」日期无法识别：「${v}」`);
        else data[f.field_key] = d;
      } else if (f.type === 'select') {
        const s = String(v);
        const opt = (f.options || []).find((o) => o === s) || (f.options || []).find((o) => norm(o) === norm(s));
        if (opt === undefined) errors.push(`「${f.label}」的值「${s}」不在可选项中（${(f.options || []).join('、')}）`);
        else data[f.field_key] = opt;
      } else if (f.type === 'reference') {
        const ids = (refIndex && refIndex[f.field_key] && refIndex[f.field_key].get(String(v))) || [];
        if (!ids.length) errors.push(`「${f.label}」找不到「${v}」`);
        else if (ids.length > 1) errors.push(`「${f.label}」中「${v}」有 ${ids.length} 条同名记录，无法确定`);
        else data[f.field_key] = ids[0];
      } else {
        data[f.field_key] = typeof v === 'number' ? String(v) : (v instanceof Date ? toDate(v) || String(v) : String(v));
      }
    }
    return { data, errors };
  }

  /** 整行都是空单元格 */
  function isBlankRow(row) {
    return !row || row.every((c) => c === undefined || c === null || String(c).trim() === '');
  }

  return { mapHeaders, convertRow, buildRefIndex, templateHeaders, importable, isBlankRow, toDate, toNumber, norm, MAX_ROWS };
});
