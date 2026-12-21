/*
 * 内置 SVG 图表：折线图、饼图、柱状图。
 * 约 200 行，复用 CSS 变量做主题色，无额外依赖。
 */
(function () {
  const App = (window.App = window.App || {});

  const COLORS = [
    '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
    '#06b6d4', '#f97316', '#ec4899', '#6b7280', '#14b8a6',
  ];

  function color(i) {
    return COLORS[i % COLORS.length];
  }

  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function empty(w, h, msg) {
    return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
      <text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="currentColor" opacity="0.4" font-size="14">${esc(msg || '暂无数据')}</text>
    </svg>`;
  }

  /* ---------- 折线图 ---------- */
  function renderLine(data, opts = {}) {
    const { width = 480, height = 240, title } = opts;
    if (!data || !data.length) return empty(width, height);
    const pad = { t: 32, r: 16, b: 36, l: 48 };
    const w = width - pad.l - pad.r;
    const h = height - pad.t - pad.b;
    const rawMax = Math.max(...data.map((d) => Number(d.value) || 0), 1);
    // 整数刻度：刻度数不超过最大值，避免出现 2、2、1、1、0 这样的重复标签
    const yTicks = Math.max(1, Math.min(4, Math.ceil(rawMax)));
    const tickStep = rawMax <= 4 ? 1 : Math.ceil(rawMax / yTicks);
    const maxV = tickStep * yTicks;
    const xStep = data.length > 1 ? w / (data.length - 1) : 0;

    const points = data.map((d, i) => {
      const x = pad.l + i * xStep;
      const y = pad.t + h - ((Number(d.value) || 0) / maxV) * h;
      return { x, y, ...d };
    });

    const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
    const areaD = `${pathD} L${points[points.length - 1].x},${pad.t + h} L${points[0].x},${pad.t + h} Z`;

    // 坐标轴
    const yLines = [];
    for (let i = 0; i <= yTicks; i++) {
      const y = pad.t + (h / yTicks) * i;
      const v = maxV - tickStep * i;
      yLines.push(`<line x1="${pad.l}" y1="${y}" x2="${pad.l + w}" y2="${y}" stroke="currentColor" opacity="0.1"/>
        <text x="${pad.l - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity="0.5">${Math.round(v)}</text>`);
    }

    // x 轴标签
    const xLabels = points.map((p, i) => {
      if (data.length > 12 && i % Math.ceil(data.length / 6) !== 0) return '';
      return `<text x="${p.x}" y="${pad.t + h + 18}" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.5">${esc(String(p.period).slice(5))}</text>`;
    }).join('');

    // 悬停点
    const dots = points.map((p, i) => `
      <circle cx="${p.x}" cy="${p.y}" r="3" fill="${color(0)}" stroke="#fff" stroke-width="1.5"/>
      <circle cx="${p.x}" cy="${p.y}" r="12" fill="transparent" class="chart-hover" data-tip="${esc(p.period)}: ${p.value}"/>
    `).join('');

    return `<div class="chart-wrap" style="position:relative">
      ${title ? `<div class="chart-title">${esc(title)}</div>` : ''}
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
        ${yLines.join('')}
        <path d="${areaD}" fill="${color(0)}" opacity="0.12"/>
        <path d="${pathD}" fill="none" stroke="${color(0)}" stroke-width="2" stroke-linejoin="round"/>
        ${dots}
        ${xLabels}
      </svg>
    </div>`;
  }

  /* ---------- 饼图 ---------- */
  function renderPie(data, opts = {}) {
    const { width = 320, height = 240, title } = opts;
    if (!data || !data.length) return empty(width, height);
    const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
    if (total === 0) return empty(width, height);
    const cx = width / 2 - 60;
    const cy = height / 2;
    const r = Math.min(cx, cy) - 16;
    let angle = -Math.PI / 2;
    const slices = data.map((d, i) => {
      const v = Number(d.value) || 0;
      const pct = v / total;
      const a1 = angle;
      const a2 = angle + pct * Math.PI * 2;
      angle = a2;
      const x1 = cx + r * Math.cos(a1);
      const y1 = cy + r * Math.sin(a1);
      const x2 = cx + r * Math.cos(a2);
      const y2 = cy + r * Math.sin(a2);
      const large = pct > 0.5 ? 1 : 0;
      const path = `M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${large},1 ${x2},${y2} Z`;
      return { path, label: d.group_key, value: v, pct, color: color(i) };
    });

    const legend = data.map((d, i) => {
      const pct = ((d.value / total) * 100).toFixed(1);
      return `<div class="chart-legend-item"><span class="chart-legend-dot" style="background:${color(i)}"></span>
        <span class="chart-legend-label">${esc(d.group_key)}</span>
        <span class="chart-legend-value">${d.value} (${pct}%)</span></div>`;
    }).join('');

    const paths = slices.map((s) => `<path d="${s.path}" fill="${s.color}" class="chart-hover" data-tip="${esc(s.label)}: ${s.value} (${(s.pct * 100).toFixed(1)}%)"/>`).join('');

    return `<div class="chart-wrap chart-with-legend">
      ${title ? `<div class="chart-title">${esc(title)}</div>` : ''}
      <div style="display:flex;align-items:center;gap:16px;min-width:0;">
        <svg class="chart-svg" style="flex:1 1 0;min-width:0;" viewBox="0 0 ${width - 140} ${height}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${paths}</svg>
        <div class="chart-legend" style="flex:0 1 auto;min-width:0;max-width:50%">${legend}</div>
      </div>
    </div>`;
  }

  /* ---------- 柱状图 ---------- */
  function renderBar(data, opts = {}) {
    const { title } = opts;
    const width = 360;
    const height = 200;
    if (!data || !data.length) return empty(width, height);
    const pad = { t: 20, r: 10, b: 36, l: 32 };
    const w = width - pad.l - pad.r;
    const h = height - pad.t - pad.b;
    const maxV = Math.max(...data.map((d) => Number(d.value) || 0), 1);

    // 智能 Y 轴刻度
    const niceMax = Math.ceil(maxV * 1.2);
    const yTicks = Math.max(2, Math.min(4, niceMax));
    const step = niceMax / yTicks;

    const barW = Math.min(32, Math.max(16, (w / data.length) * 0.6));
    const totalBarWidth = barW * data.length;
    const gap = (w - totalBarWidth) / (data.length + 1);

    const yLines = [];
    for (let i = 0; i <= yTicks; i++) {
      const y = pad.t + h - (h / yTicks) * i;
      const v = step * i;
      yLines.push(`<line x1="${pad.l}" y1="${y}" x2="${width - pad.r}" y2="${y}" stroke="#e5e7eb" stroke-width="1"/>
        <text x="${pad.l - 6}" y="${y + 3}" text-anchor="end" font-size="10" fill="#9ca3af">${v % 1 === 0 ? v : v.toFixed(1)}</text>`);
    }

    const bars = data.map((d, i) => {
      const v = Number(d.value) || 0;
      const barH = niceMax > 0 ? (v / niceMax) * h : 0;
      const x = pad.l + gap + i * (barW + gap);
      const y = pad.t + h - barH;
      return `<rect x="${x}" y="${y}" width="${barW}" height="${Math.max(barH, 1)}" fill="${color(i)}" rx="3" class="chart-hover" data-tip="${esc(d.group_key)}: ${v}"/>
        <text x="${x + barW / 2}" y="${height - 6}" text-anchor="middle" font-size="10" fill="#6b7280">${esc(String(d.group_key).slice(0, 6))}</text>`;
    }).join('');

    return `<div class="chart-wrap">
      ${title ? `<div class="chart-title">${esc(title)}</div>` : ''}
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
        ${yLines.join('')}
        ${bars}
      </svg>
    </div>`;
  }

  /* ---------- 通用提示框 ---------- */
  function initTooltips() {
    let tip = document.getElementById('chart-tooltip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'chart-tooltip';
      tip.className = 'chart-tooltip';
      document.body.appendChild(tip);
    }
    document.addEventListener('mouseover', (e) => {
      const el = e.target.closest('.chart-hover');
      if (!el) return;
      tip.textContent = el.dataset.tip || '';
      tip.style.display = 'block';
    });
    document.addEventListener('mousemove', (e) => {
      if (tip.style.display === 'block') {
        tip.style.left = `${e.pageX + 12}px`;
        tip.style.top = `${e.pageY + 12}px`;
      }
    });
    document.addEventListener('mouseout', (e) => {
      if (e.target.classList && e.target.classList.contains('chart-hover')) {
        tip.style.display = 'none';
      }
    });
  }

  App.Chart = { renderLine, renderPie, renderBar, initTooltips, COLORS };
})();
