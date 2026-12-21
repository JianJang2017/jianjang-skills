/*
 * Excel 导入向导与导入模板（浏览器端）。
 *   App.ImportWizard.open(meta, onDone)    选择文件 → 表头映射 → 错误预览 → 确认导入
 *   App.ImportWizard.downloadTemplate(meta) 下载 xlsx 导入模板（含“填写说明”工作表）
 * SheetJS（lib/xlsx.full.min.js）在这里按需动态加载，不进首屏。
 * 行转换和表头匹配用 App.Importer（纯函数），保存复用 App.Crud.prepare / insertRecord。
 */
(function () {
  const App = (window.App = window.App || {});
  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const TYPE_LABEL = { text: '文本', textarea: '多行文本', number: '数字', date: '日期', select: '下拉', switch: '开关', reference: '关联' };
  let xlsxPromise = null;

  /** 动态加载 SheetJS；失败后允许重试 */
  function loadXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!xlsxPromise) {
      xlsxPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'lib/xlsx.full.min.js';
        s.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('Excel 解析库加载失败')));
        s.onerror = () => {
          xlsxPromise = null;
          s.remove();
          reject(new Error('Excel 解析库加载失败：找不到 lib/xlsx.full.min.js'));
        };
        document.head.appendChild(s);
      });
    }
    return xlsxPromise;
  }

  function sheetName(name) {
    return String(name || '数据').replace(/[:\\/?*[\]]/g, '_').slice(0, 31) || '数据';
  }
  function xlsxBytes(XLSX, wb) {
    return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  }

  /** 读取第一个工作表：第一行为表头，跳过空行；line 为 Excel 中的行号 */
  async function readSheet(file) {
    const XLSX = await loadXlsx();
    const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array', cellDates: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) throw new Error('文件中没有工作表');
    const all = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    const headers = (all[0] || []).map((h) => String(h == null ? '' : h).trim());
    if (!headers.some(Boolean)) throw new Error('第一行应为表头（字段名称）');
    const rows = [];
    all.slice(1).forEach((cells, i) => {
      if (!App.Importer.isBlankRow(cells)) rows.push({ line: i + 2, cells });
    });
    if (!rows.length) throw new Error('文件中没有数据行');
    if (rows.length > App.Importer.MAX_ROWS) {
      throw new Error(`一次最多导入 ${App.Importer.MAX_ROWS} 行，当前 ${rows.length} 行，请拆分文件`);
    }
    return { headers, rows };
  }

  function fieldHint(f) {
    if (f.type === 'select') return `可选：${(f.options || []).join('、')}`;
    if (f.type === 'switch') return '填“是”或“否”，留空为否';
    if (f.type === 'date') return '如 2026-01-31，也支持 2026/1/31、2026年1月31日或 Excel 日期';
    if (f.type === 'number') return '数字，可带千分位';
    if (f.type === 'reference') return '填关联记录的显示名称，需唯一';
    return '';
  }

  async function downloadTemplate(meta) {
    const XLSX = await loadXlsx();
    const { Importer } = App;
    const skip = App.Model.computedKeys(meta);
    const fields = Importer.importable(meta.fields, skip);
    if (!fields.length) throw new Error(`「${meta.object_name}」没有可导入的字段`);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([Importer.templateHeaders(meta.fields, skip)]), sheetName(meta.object_name));
    const notes = [['字段', '类型', '必填', '说明'],
      ...fields.map((f) => [f.label, TYPE_LABEL[f.type] || f.type, f.required ? '是' : '否', fieldHint(f)])];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(notes), '填写说明');
    App.UI.download(`${meta.object_name}_导入模板.xlsx`, new Blob([xlsxBytes(XLSX, wb)], { type: XLSX_MIME }));
  }

  function open(meta, onDone) {
    const { esc, toast } = App.UI;
    const { Importer } = App;
    const skip = App.Model.computedKeys(meta);
    const fields = Importer.importable(meta.fields, skip);
    const st = { step: 'file', file: null, sheet: null, mapping: {}, results: [] };
    let body;
    let okBtn;

    function setOk(text, disabled) {
      okBtn.textContent = text;
      okBtn.dataset.wizDisabled = disabled ? '1' : '';
    }

    function drawFile() {
      st.step = 'file';
      body.innerHTML = `
        <p>导入到「${esc(meta.object_name)}」。第一行为表头，一次最多 ${Importer.MAX_ROWS} 行。附件和自动计算字段不支持导入。</p>
        <p><input class="input" type="file" data-role="file" accept=".xlsx,.xls,.csv"></p>
        <p class="hint">不确定格式？<button type="button" class="link" data-wiz="template">下载导入模板</button></p>`;
      setOk('下一步', false);
    }

    function drawMapping() {
      st.step = 'mapping';
      const { headers, rows } = st.sheet;
      const sample = rows[0].cells;
      body.innerHTML = `
        <p>文件「${esc(st.file.name)}」共 ${rows.length} 行数据。请确认每一列对应的字段：</p>
        <div class="table-wrap" style="max-height:50vh;overflow:auto;"><table class="table"><thead><tr>
          <th>文件中的列</th><th>导入到字段</th><th>第一行示例</th></tr></thead><tbody>
          ${headers.map((h, i) => `<tr><td>${esc(h || `（第 ${i + 1} 列）`)}</td>
            <td><select class="input input-sm" data-col="${i}"><option value="">不导入</option>
              ${fields.map((f) => `<option value="${esc(f.field_key)}" ${st.mapping[i] === f.field_key ? 'selected' : ''}>${esc(f.label)}${f.required ? ' *' : ''}</option>`).join('')}
            </select></td><td class="muted cell-ellipsis">${esc(sample[i] == null ? '' : String(sample[i]))}</td></tr>`).join('')}
        </tbody></table></div>
        <div data-role="missing" style="margin-top:8px;color:#b42318;"></div>`;
      checkMapping();
    }

    /** 读取映射，返回错误文本；必填未映射或重复映射时禁止下一步 */
    function checkMapping() {
      const mapping = {};
      const seen = {};
      const errs = [];
      body.querySelectorAll('[data-col]').forEach((s) => {
        if (!s.value) return;
        if (seen[s.value]) errs.push(`字段「${fields.find((f) => f.field_key === s.value).label}」被映射了多列`);
        seen[s.value] = true;
        mapping[s.dataset.col] = s.value;
      });
      const missing = fields.filter((f) => f.required && !seen[f.field_key]);
      if (missing.length) errs.push(`必填字段未映射：${missing.map((f) => f.label).join('、')}`);
      st.mapping = mapping;
      const box = body.querySelector('[data-role=missing]');
      if (box) box.textContent = errs.join('；');
      setOk('下一步：检查数据', errs.length > 0);
      return errs.join('；');
    }

    async function convertAll() {
      const refs = await App.Crud.loadRefs([meta.fields]);
      const refIndex = Importer.buildRefIndex(meta.fields, refs);
      st.results = st.sheet.rows.map((r) => {
        const { data, errors } = Importer.convertRow(r.cells, st.mapping, meta.fields, refIndex, skip);
        let prepared = null;
        if (!errors.length) {
          try { prepared = App.Crud.prepare(meta, data, {}); } catch (e) { errors.push(e.message); }
        }
        return { line: r.line, cells: r.cells, errors, prepared };
      });
    }

    function drawPreview() {
      st.step = 'preview';
      const bad = st.results.filter((r) => r.errors.length);
      const good = st.results.length - bad.length;
      const SHOW = 200;
      body.innerHTML = `
        <p>共 ${st.results.length} 行：<strong style="color:#027a48">可导入 ${good} 行</strong>，
          <strong style="color:#b42318">有错误 ${bad.length} 行</strong>${bad.length ? '（错误行不会导入）' : ''}。</p>
        ${bad.length ? `<div class="table-wrap" style="max-height:45vh;overflow:auto;"><table class="table"><thead><tr>
            <th style="width:80px">行号</th><th>错误原因</th></tr></thead><tbody>
            ${bad.slice(0, SHOW).map((r) => `<tr><td>第 ${r.line} 行</td><td>${esc(r.errors.join('；'))}</td></tr>`).join('')}
          </tbody></table></div>
          ${bad.length > SHOW ? `<p class="hint">仅显示前 ${SHOW} 条，完整列表请下载错误行。</p>` : ''}
          <p><button type="button" class="btn btn-sm" data-wiz="errors">下载错误行</button></p>` : ''}
        <p><button type="button" class="link" data-wiz="back">← 返回修改映射</button></p>`;
      setOk(good ? `确认导入 ${good} 行` : '没有可导入的行', !good);
    }

    async function downloadErrors() {
      const XLSX = await loadXlsx();
      const { headers } = st.sheet;
      const bad = st.results.filter((r) => r.errors.length);
      const aoa = [[...headers, '错误原因'],
        ...bad.map((r) => [...headers.map((_, i) => (r.cells[i] == null ? '' : r.cells[i])), `第 ${r.line} 行：${r.errors.join('；')}`])];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '错误行');
      App.UI.download(`${meta.object_name}_导入错误行.xlsx`, new Blob([xlsxBytes(XLSX, wb)], { type: XLSX_MIME }));
    }

    /** 一个事务内逐行 insertRecord，最后写 import 日志；任一行失败整体回滚 */
    async function doImport() {
      const ok = st.results.filter((r) => r.prepared);
      const skipped = st.results.length - ok.length;
      const u = App.Auth.current();
      await App.DB.tx(async () => {
        for (const r of ok) {
          try {
            await App.Crud.insertRecord(meta, r.prepared.data, r.prepared.details, u ? u.id : null);
          } catch (err) {
            throw new Error(`第 ${r.line} 行写入失败：${err.message}`);
          }
        }
        await App.Log.add('import', { objectKey: meta.object_key,
          content: `导入${meta.object_name} ${ok.length} 条（文件「${st.file.name}」${skipped ? `，跳过错误行 ${skipped} 条` : ''}）` });
      });
      return ok.length;
    }

    App.UI.modal({
      title: `导入${meta.object_name}`,
      body: '',
      wide: true,
      okText: '下一步',
      cancelText: '取消',
      onInit: (el) => {
        body = el;
        okBtn = el.closest('.modal').querySelector('[data-act="ok"]');
        drawFile();
        el.addEventListener('change', (e) => { if (e.target.dataset.col !== undefined) checkMapping(); });
        el.addEventListener('click', async (e) => {
          const w = e.target.dataset.wiz;
          if (!w) return;
          try {
            if (w === 'template') await downloadTemplate(meta);
            if (w === 'errors') await downloadErrors();
            if (w === 'back') drawMapping();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
      onOk: async () => {
        if (okBtn.dataset.wizDisabled === '1') {
          if (st.step === 'mapping') toast(checkMapping(), 'error');
          return false;
        }
        if (st.step === 'file') {
          const input = body.querySelector('[data-role=file]');
          const file = input && input.files[0];
          if (!file) { toast('请先选择 Excel 或 CSV 文件', 'info'); return false; }
          setOk('读取中…', true);
          try {
            st.sheet = await readSheet(file);
          } catch (err) {
            setOk('下一步', false);
            throw err;
          }
          st.file = file;
          st.mapping = Importer.mapHeaders(st.sheet.headers, meta.fields, skip).mapping;
          drawMapping();
          return false;
        }
        if (st.step === 'mapping') {
          if (checkMapping()) return false;
          setOk('检查中…', true);
          await convertAll();
          drawPreview();
          return false;
        }
        const n = await doImport();
        toast(`已导入 ${n} 条${meta.object_name}`, 'success');
        if (onDone) await onDone();
        return true;
      },
    });
  }

  App.ImportWizard = { open, downloadTemplate, loadXlsx, readSheet };
})();
