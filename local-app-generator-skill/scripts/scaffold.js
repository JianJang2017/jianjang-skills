#!/usr/bin/env node
/**
 * 本地应用脚手架：从 spec.json 生成完整可运行的应用。
 * 用法：node scaffold.js spec.json output-dir [--mode browser|electron|both]
 */
const fs = require('fs');
const path = require('path');

const TEMPLATE = path.join(__dirname, '..', 'assets', 'template');

function validateKey(key, name = '标识') {
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) {
    throw new Error(`${name}「${key}」不合法：小写字母开头，仅含小写字母、数字、下划线，最长40字符`);
  }
}

function normalizeField(f) {
  return {
    field_key: String(f.field_key || '').trim(),
    label: String(f.label || f.field_key || '').trim(),
    type: f.type || 'text',
    required: Boolean(f.required),
    show_table: f.show_table !== false,
    width: f.width ? parseInt(f.width) : null,
    options: f.type === 'select' ? (f.options || []) : undefined,
  };
}

function generateConfig(spec) {
  const title = spec.title || '本地应用';
  const groups = spec.menuGroups || [];
  const objects = [];

  for (const obj of spec.objects || []) {
    validateKey(obj.object_key, '对象标识');
    const fields = (obj.fields || []).map(normalizeField);
    for (const f of fields) {
      validateKey(f.field_key, `字段标识（对象 ${obj.object_key}）`);
    }

    objects.push({
      object_key: obj.object_key,
      object_name: obj.object_name,
      description: obj.description || '',
      fields,
      menu: obj.menu || {},
      sampleData: obj.sampleData || [],
    });
  }

  const config = { title, menuGroups: groups, objects };
  return `window.APP_CONFIG = ${JSON.stringify(config, null, 2)};\n`;
}

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const item of fs.readdirSync(src)) {
      copyRecursive(path.join(src, item), path.join(dest, item));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

function scaffold(specPath, output, mode) {
  if (!fs.existsSync(specPath)) {
    throw new Error(`spec 文件不存在：${specPath}`);
  }

  const spec = JSON.parse(fs.readFileSync(specPath, 'utf-8'));
  fs.mkdirSync(output, { recursive: true });

  // 拷贝浏览器版核心文件
  if (mode === 'browser' || mode === 'both') {
    for (const item of ['js', 'css', 'lib', 'index.html']) {
      const src = path.join(TEMPLATE, item);
      const dest = path.join(output, item);
      copyRecursive(src, dest);
    }

    // 生成 app.config.js
    fs.writeFileSync(path.join(output, 'app.config.js'), generateConfig(spec), 'utf-8');

    // 拷贝 serve.js 和 serve 脚本
    const serveJs = path.join(__dirname, 'serve.js');
    const serveSh = path.join(__dirname, 'serve');
    if (fs.existsSync(serveJs)) {
      fs.copyFileSync(serveJs, path.join(output, 'serve.js'));
    }
    if (fs.existsSync(serveSh)) {
      const dest = path.join(output, 'serve');
      fs.copyFileSync(serveSh, dest);
      fs.chmodSync(dest, 0o755);
    }

    // 写入启动说明
    const readme = `# ${spec.title || '本地应用'}

## 浏览器版运行方式

由于浏览器安全限制，直接双击 \`index.html\` 时 OPFS 可能不可用。建议启动本地 HTTP 服务：

\`\`\`bash
./serve
\`\`\`

或者：
\`\`\`bash
node serve.js
\`\`\`

然后访问 http://localhost:8000

首次打开会要求设置管理员账号和密码。

**注意**：如果提示 "node: command not found"，请先安装 Node.js (https://nodejs.org/)
`;
    fs.writeFileSync(path.join(output, 'README.md'), readme, 'utf-8');
  }

  // 拷贝 Electron 版
  if (mode === 'electron' || mode === 'both') {
    const electronDir = path.join(output, 'electron');
    copyRecursive(path.join(TEMPLATE, 'electron'), electronDir);

    // 如果是 both 模式，Electron 复用浏览器版的前端文件
    if (mode === 'both') {
      const pkgJson = JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf-8'));
      pkgJson.name = path.basename(output);
      fs.writeFileSync(path.join(electronDir, 'package.json'), JSON.stringify(pkgJson, null, 2), 'utf-8');

      const readmeElectron = `
## Electron 版运行方式

\`\`\`bash
cd electron
npm install
npm start
\`\`\`

数据库文件保存在系统用户数据目录（macOS: \`~/Library/Application Support/local-app/\`）。
`;
      fs.appendFileSync(path.join(output, 'README.md'), readmeElectron, 'utf-8');
    } else {
      // electron-only 模式：复制前端文件到 electron 目录
      for (const item of ['js', 'css', 'lib', 'index.html']) {
        copyRecursive(path.join(TEMPLATE, item), path.join(electronDir, item));
      }
      fs.writeFileSync(path.join(electronDir, 'app.config.js'), generateConfig(spec), 'utf-8');
    }
  }

  console.log(`✓ 应用已生成到：${path.resolve(output)}`);
  if (mode === 'browser' || mode === 'both') {
    console.log(`  浏览器版：cd ${output} && node serve.js`);
  }
  if (mode === 'electron' || mode === 'both') {
    console.log(`  Electron：cd ${output}/electron && npm install && npm start`);
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length < 2) {
    console.log('用法: node scaffold.js spec.json output-dir [--mode browser|electron|both]');
    process.exit(1);
  }

  const specFile = args[0];
  const outDir = args[1];
  const mode = args[2] || 'both';

  if (!['browser', 'electron', 'both'].includes(mode)) {
    console.error('--mode 参数只能是 browser、electron 或 both');
    process.exit(1);
  }

  try {
    scaffold(specFile, outDir, mode);
  } catch (err) {
    console.error('错误：', err.message);
    console.error(err.stack);
    process.exit(1);
  }
}

module.exports = { scaffold, generateConfig };
