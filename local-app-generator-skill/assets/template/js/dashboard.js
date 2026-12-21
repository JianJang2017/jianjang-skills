/*
 * 统计看板：聚合查询构建 + 数据格式化。
 * 纯函数 buildAggQuery() 可在 Node 测试。
 */
(function (root) {
  /**
   * 构建看板指标卡的聚合 SQL。
   * @param {Object} card - { object, agg, field, where, period }
   * @param {Object} meta - { object_key, fields }
   * @returns {{ sql, params }}
   */
  function buildCardQuery(card, meta) {
    const where = ['d.object_key = ?', 'd.parent_id IS NULL'];
    const params = [card.object];

    // period → created_at 范围
    if (card.period && card.period !== 'all') {
      const start = periodStart(card.period);
      where.push('d.created_at >= ?');
      params.push(toUtc(start));
    }

    // where 固定值过滤
    if (card.where) {
      for (const [fk, vals] of Object.entries(card.where)) {
        if (!Array.isArray(vals) || !vals.length) continue;
        const placeholders = vals.map(() => '?').join(',');
        where.push(`json_extract(d.data_json,'$.${fk}') IN (${placeholders})`);
        params.push(...vals);
      }
    }

    let aggExpr;
    if (card.agg === 'count') {
      aggExpr = 'COUNT(*)';
    } else if (card.field) {
      const f = `json_extract(d.data_json,'$.${card.field}')`;
      aggExpr = card.agg === 'avg' ? `AVG(CAST(${f} AS REAL))` : `SUM(CAST(${f} AS REAL))`;
    } else {
      aggExpr = 'COUNT(*)';
    }

    const sql = `SELECT ${aggExpr} AS value FROM sys_object_data d WHERE ${where.join(' AND ')}`;
    return { sql, params };
  }

  /**
   * 构建图表聚合 SQL。
   */
  function buildAggQuery(chart, meta) {
    const where = ['d.object_key = ?', 'd.parent_id IS NULL'];
    const params = [chart.object];

    if (chart.period && chart.period !== 'all') {
      const start = periodStart(chart.period);
      where.push('d.created_at >= ?');
      params.push(toUtc(start));
    }

    if (chart.where) {
      for (const [fk, vals] of Object.entries(chart.where)) {
        if (!Array.isArray(vals) || !vals.length) continue;
        const placeholders = vals.map(() => '?').join(',');
        where.push(`json_extract(d.data_json,'$.${fk}') IN (${placeholders})`);
        params.push(...vals);
      }
    }

    let aggExpr;
    if (chart.agg === 'count') {
      aggExpr = 'COUNT(*)';
    } else if (chart.field) {
      const f = `json_extract(d.data_json,'$.${chart.field}')`;
      aggExpr = chart.agg === 'avg' ? `AVG(CAST(${f} AS REAL))` : `SUM(CAST(${f} AS REAL))`;
    } else {
      aggExpr = 'COUNT(*)';
    }

    const whereClause = where.join(' AND ');

    if (chart.type === 'line') {
      const [, unit] = (chart.x || 'created_at:month').split(':');
      const fmt = unit === 'day' ? '%Y-%m-%d' : '%Y-%m';
      const sql = `SELECT strftime('${fmt}', d.created_at, 'localtime') AS period, ${aggExpr} AS value
        FROM sys_object_data d WHERE ${whereClause}
        GROUP BY period ORDER BY period`;
      return { sql, params, unit };
    }

    // pie / bar: group_by
    if (chart.group_by) {
      const sql = `SELECT json_extract(d.data_json,'$.${chart.group_by}') AS group_key, ${aggExpr} AS value
        FROM sys_object_data d WHERE ${whereClause}
        GROUP BY group_key ORDER BY value DESC`;
      return { sql, params, groupBy: chart.group_by };
    }

    // fallback
    const sql = `SELECT ${aggExpr} AS value FROM sys_object_data d WHERE ${whereClause}`;
    return { sql, params };
  }

  /** 计算 period 对应的本地时间起点 */
  function periodStart(period) {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    const w = now.getDay() || 7;
    switch (period) {
      case 'today': return new Date(y, m, d);
      case 'this_week': return new Date(y, m, d - w + 1);
      case 'this_month': return new Date(y, m, 1);
      case 'this_year': return new Date(y, 0, 1);
      default: return null;
    }
  }

  /** 本地时间 → UTC 字符串 */
  function toUtc(date) {
    if (!date) return null;
    return date.toISOString().slice(0, 19).replace('T', ' ');
  }

  /**
   * 补全折线图缺失的周期（月份/日期），缺失填 0。
   * @param {Array} rows - SQL 返回的 { period, value }
   * @param {string} unit - 'day' | 'month'
   * @param {number} range - 最近 N 个周期
   */
  function fillPeriods(rows, unit, range) {
    const map = new Map(rows.map((r) => [r.period, Number(r.value) || 0]));
    const now = new Date();
    const result = [];
    for (let i = range - 1; i >= 0; i--) {
      let key;
      if (unit === 'day') {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      } else {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      }
      result.push({ period: key, value: map.get(key) || 0 });
    }
    return result;
  }

  /** 饼图超过 8 组时合并为"其他" */
  function mergePieSlices(rows, maxSlices) {
    if (!rows || rows.length <= maxSlices) return rows;
    const main = rows.slice(0, maxSlices - 1);
    const others = rows.slice(maxSlices - 1).reduce((s, r) => s + (Number(r.value) || 0), 0);
    return [...main, { group_key: '其他', value: others }];
  }

  /** 数字保留两位小数 */
  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /** 统计看板页面渲染 */
  async function renderPage(container) {
    const { esc } = App.UI;
    const cfg = window.APP_CONFIG || {};
    const dashboard = cfg.dashboard;
    if (!dashboard) {
      container.innerHTML = '<div class="empty">未配置统计看板</div>';
      return;
    }

    container.innerHTML = `
      <div class="page-header"><h2>统计看板</h2>
        <button class="btn" data-act="refresh">🔄 刷新</button>
      </div>
      <div class="dashboard-cards" style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:24px;"></div>
      <div class="dashboard-charts" style="display:flex;gap:24px;flex-wrap:wrap;"></div>`;

    const cardsEl = container.querySelector('.dashboard-cards');
    const chartsEl = container.querySelector('.dashboard-charts');

    async function loadCards() {
      cardsEl.innerHTML = '<p class="muted">加载中…</p>';
      const htmls = [];
      for (const card of (dashboard.cards || [])) {
        const q = buildCardQuery(card, {});
        const r = await App.DB.get(q.sql, q.params);
        const val = App.Dashboard.round2(r ? r.value : 0);
        htmls.push(`<div class="dashboard-card">
          <div class="dashboard-card-title">${esc(card.title)}</div>
          <div class="dashboard-card-value">${esc(String(val))}</div>
        </div>`);
      }
      cardsEl.innerHTML = htmls.join('');
    }

    async function loadCharts() {
      chartsEl.innerHTML = '<p class="muted">加载中…</p>';
      const htmls = [];
      const metas = {};
      for (const chart of (dashboard.charts || [])) {
        if (!metas[chart.object]) {
          metas[chart.object] = await App.DB.get('SELECT object_key, field_json FROM sys_object_meta WHERE object_key=?', [chart.object]);
        }
        const meta = metas[chart.object];
        const q = buildAggQuery(chart, meta);
        let rows = await App.DB.all(q.sql, q.params);

        // 关联字段替换显示值
        if (q.groupBy && meta) {
          const fields = JSON.parse(meta.field_json || '[]');
          const gf = fields.find((f) => f.field_key === q.groupBy);
          if (gf && gf.type === 'reference') {
            for (const r of rows) {
              const ref = await App.DB.get('SELECT data_json FROM sys_object_data WHERE id=? AND object_key=?', [r.group_key, gf.ref_object]);
              if (ref) {
                const rd = JSON.parse(ref.data_json || '{}');
                const lf = gf.ref_display_field || '';
                r.group_key = lf && rd[lf] ? rd[lf] : `#${r.group_key}`;
              }
            }
          }
        }

        if (chart.type === 'line') {
          rows = App.Dashboard.fillPeriods(rows, q.unit, chart.range || 12);
          htmls.push(App.Chart.renderLine(rows, { title: chart.title }));
        } else if (chart.type === 'pie') {
          rows = App.Dashboard.mergePieSlices(rows, 8);
          htmls.push(App.Chart.renderPie(rows, { title: chart.title }));
        } else {
          htmls.push(App.Chart.renderBar(rows, { title: chart.title }));
        }
      }
      chartsEl.innerHTML = htmls.join('');
    }

    container.querySelector('[data-act="refresh"]').addEventListener('click', async () => {
      await loadCards();
      await loadCharts();
      App.UI.toast('已刷新', 'success');
    });

    await loadCards();
    await loadCharts();
    App.Chart.initTooltips();
  }

  const mod = { buildCardQuery, buildAggQuery, fillPeriods, mergePieSlices, round2, periodStart, toUtc, renderPage };

  // UMD
  if (typeof window !== 'undefined' && window.App) {
    window.App.Dashboard = mod;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = mod;
  }
})(typeof self !== 'undefined' ? self : this);
