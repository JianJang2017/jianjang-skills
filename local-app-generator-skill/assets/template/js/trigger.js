/*
 * 跨对象触发器：计算主记录保存时对目标记录的贡献值。
 * 纯函数，Node 可测试。
 */
(function (root) {
  /**
   * 计算一份数据（主+明细）对所有目标记录的贡献。
   * @param {Object} obj - 主对象元数据（含 triggers、fields）
   * @param {Object} mainData - 主记录数据
   * @param {Object} detailsMap - { [detail_object_key]: [row, ...] }
   * @returns {Map<targetRecordId, Map<targetField, number>>}
   */
  function contributions(obj, mainData, detailsMap) {
    const result = new Map();
    if (!obj || !Array.isArray(obj.triggers) || !mainData) return result;

    for (const tr of obj.triggers) {
      // 检查 when 条件
      if (tr.when && !matchesWhen(obj, mainData, tr.when)) continue;

      const sourceData = tr.source === 'self' ? [mainData] : (detailsMap[tr.source] || []);
      const rows = Array.isArray(sourceData) ? sourceData : [];

      for (const row of rows) {
        const targetId = row[tr.ref_field];
        if (!targetId) continue;
        const value = Number(row[tr.value_field]) || 0;
        const signed = tr.op === 'subtract' ? -value : value;
        if (!signed) continue;

        if (!result.has(targetId)) result.set(targetId, new Map());
        const m = result.get(targetId);
        m.set(tr.target_field, (m.get(tr.target_field) || 0) + signed);
      }
    }
    return result;
  }

  /**
   * 检查主记录是否满足 when 条件。
   */
  function matchesWhen(obj, data, when) {
    for (const [fieldKey, values] of Object.entries(when)) {
      const v = data[fieldKey];
      const matches = (Array.isArray(values) ? values : []).some((opt) => {
        if (typeof v === 'boolean') return opt === String(v);
        return String(v) === String(opt);
      });
      if (matches) return true;
    }
    return false;
  }

  /**
   * 计算修改前后的差值贡献。
   * @returns {Map<targetRecordId, Map<targetField, number>>}
   */
  function diffContributions(obj, beforeMain, beforeDetails, afterMain, afterDetails) {
    const before = contributions(obj, beforeMain, beforeDetails);
    const after = contributions(obj, afterMain, afterDetails);
    const diff = new Map();

    // 合并所有涉及的 targetId
    const allIds = new Set([...before.keys(), ...after.keys()]);
    for (const id of allIds) {
      const bm = before.get(id) || new Map();
      const am = after.get(id) || new Map();
      const allFields = new Set([...bm.keys(), ...am.keys()]);
      const rowDiff = new Map();
      for (const field of allFields) {
        const d = (am.get(field) || 0) - (bm.get(field) || 0);
        if (d !== 0) rowDiff.set(field, d);
      }
      if (rowDiff.size > 0) diff.set(id, rowDiff);
    }
    return diff;
  }

  const mod = { contributions, diffContributions, matchesWhen };

  // UMD
  if (typeof window !== 'undefined' && window.App) {
    window.App.Trigger = mod;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = mod;
  }
})(typeof self !== 'undefined' ? self : this);
