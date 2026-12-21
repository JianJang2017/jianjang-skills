/*
 * 列表查询构建器：把筛选、关键字搜索、排序、分页下推到 SQLite JSON1 执行。
 * 纯函数，Node 可测试。
 */
(function (root) {
  const KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;

  /** 校验字段标识，防止 SQL 注入 */
  function assertKey(k, label) {
    if (!KEY_RE.test(k)) throw new Error(`${label}标识不合法：${k}`);
    return k;
  }

  /** LIKE 转义：把 % _ \ 转义，配合 ESCAPE '\' 使用 */
  function escapeLike(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
  }

  /** 生成字段的 json_extract 表达式 */
  function fieldExpr(fieldKey) {
    assertKey(fieldKey, '字段');
    return `json_extract(d.data_json,'$.${fieldKey}')`;
  }

  /**
   * 构建列表查询 SQL。
   * @param {Object} meta - 对象元数据（object_key, fields）
   * @param {Object} opts - { filters, keyword, sort, page, size }
   * @param {Object} refMetas - { [ref_object_key]: { display_field, fields } }
   * @returns {{ sql, params, countSql, countParams }}
   */
  function buildListQuery(meta, opts = {}, refMetas = {}) {
    const { object_key, fields = [] } = meta;
    const { filters = {}, keyword, sort, page = 1, size = 20 } = opts;

    const where = ['d.object_key = ?', 'd.parent_id IS NULL'];
    const params = [object_key];

    const byKey = Object.fromEntries(fields.map((f) => [f.field_key, f]));

    // 字段筛选：下拉/开关/日期/文本
    for (const [key, value] of Object.entries(filters)) {
      if (value === undefined || value === null || value === '') continue;
      const f = byKey[key];
      if (!f) continue;
      assertKey(key, '筛选字段');
      const expr = fieldExpr(key);
      if (f.type === 'switch') {
        // JSON true 在 json_extract 后返回 1，false 返回 0
        const v = value === true || value === 'true' || value === 1 ? 1 : 0;
        where.push(`${expr} = ?`);
        params.push(v);
      } else if (f.type === 'reference') {
        // 关联字段按 id 精确匹配
        where.push(`${expr} = ?`);
        params.push(value);
      } else {
        // 文本/下拉/数字/日期按字符串精确匹配
        where.push(`${expr} = ?`);
        params.push(String(value));
      }
    }

    // 关键字搜索
    if (keyword && String(keyword).trim()) {
      const kw = String(keyword).trim();
      const ors = [];
      for (const f of fields) {
        if (f.deprecated) continue;
        if (f.type === 'file') continue;
        const expr = fieldExpr(f.field_key);
        if (f.type === 'reference') {
          // 关联字段按目标记录的显示字段搜索
          const refMeta = refMetas[f.ref_object];
          if (!refMeta) continue;
          const displayField = f.ref_display_field || refMeta.display_field || '';
          if (!displayField) continue;
          assertKey(displayField, '关联显示字段');
          ors.push(`EXISTS (SELECT 1 FROM sys_object_data r WHERE r.id = ${expr} AND r.object_key = ? AND json_extract(r.data_json,'$.${displayField}') LIKE ? ESCAPE '\\')`);
          params.push(f.ref_object, '%' + escapeLike(kw) + '%');
        } else if (f.type === 'number' || f.type === 'decimal') {
          // 数字字段按文本比较
          ors.push(`CAST(${expr} AS TEXT) LIKE ? ESCAPE '\\'`);
          params.push('%' + escapeLike(kw) + '%');
        } else {
          // 文本/多行文本/下拉/日期按字符串匹配
          ors.push(`${expr} LIKE ? ESCAPE '\\'`);
          params.push('%' + escapeLike(kw) + '%');
        }
      }
      if (ors.length) {
        where.push('(' + ors.join(' OR ') + ')');
      }
    }

    const whereClause = 'WHERE ' + where.join(' AND ');

    // 计数查询
    const countSql = `SELECT COUNT(*) AS c FROM sys_object_data d ${whereClause}`;
    const countParams = [...params];

    // 排序
    let orderBy = 'd.id DESC';
    if (sort && sort.field) {
      const f = byKey[sort.field];
      if (f) {
        assertKey(sort.field, '排序字段');
        const expr = fieldExpr(sort.field);
        const dir = sort.order === 'asc' ? 'ASC' : 'DESC';
        if (f.type === 'number' || f.type === 'decimal') {
          orderBy = `CAST(${expr} AS REAL) ${dir}`;
        } else {
          orderBy = `${expr} ${dir}`;
        }
      }
    }

    // 分页
    const offset = (Math.max(1, page) - 1) * size;
    const sql = `SELECT d.* FROM sys_object_data d ${whereClause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`;
    params.push(size, offset);

    return { sql, params, countSql, countParams };
  }

  /**
   * 构建只返回 id 的查询（用于全选、批量操作、导出）。
   */
  function buildIdQuery(meta, opts = {}, refMetas = {}) {
    const { sql, params } = buildListQuery(meta, opts, refMetas);
    // 把 SELECT d.* 替换为 SELECT d.id
    const idSql = sql.replace(/^SELECT d\.\*/, 'SELECT d.id').replace(/ ORDER BY .*$/, '');
    return { sql: idSql, params: params.slice(0, -2) }; // 去掉 LIMIT/OFFSET 参数
  }

  const mod = { buildListQuery, buildIdQuery, escapeLike };

  // UMD: 浏览器挂在 App.Query，Node 导出
  if (typeof window !== 'undefined' && window.App) {
    window.App.Query = mod;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = mod;
  }
})(typeof self !== 'undefined' ? self : this);
