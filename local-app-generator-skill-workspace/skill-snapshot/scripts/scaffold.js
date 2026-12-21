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
    maxSize: f.type === 'file' ? (Number(f.maxSize) || 5) : undefined,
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
      if (item === 'node_modules' || item === 'dist' || item === '.DS_Store') continue;
      copyRecursive(path.join(src, item), path.join(dest, item));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

const FRONTEND_ITEMS = ['js', 'css', 'lib', 'index.html'];

// npm 包名 / 可执行文件名：只保留小写字母数字和连字符，中文目录名回退为 local-app
function toPackageName(name) {
  const s = String(name || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || 'local-app';
}

function copyFrontend(dest, config) {
  for (const item of FRONTEND_ITEMS) copyRecursive(path.join(TEMPLATE, item), path.join(dest, item));
  fs.writeFileSync(path.join(dest, 'app.config.js'), config, 'utf-8');
}

// 同时放入 serve（macOS/Linux）和 serve.cmd（Windows），serve.js 本身三端通用
function copyServeScripts(dest) {
  for (const name of ['serve.js', 'serve', 'serve.cmd']) {
    const src = path.join(__dirname, name);
    if (!fs.existsSync(src)) continue;
    const target = path.join(dest, name);
    if (name === 'serve.cmd') {
      // .cmd 统一使用 CRLF 换行，避免 cmd.exe 解析异常
      fs.writeFileSync(target, fs.readFileSync(src, 'utf-8').replace(/\r?\n/g, '\r\n'), 'utf-8');
    } else {
      fs.copyFileSync(src, target);
    }
    if (name === 'serve' && process.platform !== 'win32') fs.chmodSync(target, 0o755);
  }
}

function buildReadme(title, appName, mode) {
  const parts = [`# ${title}\n\n支持 Windows / macOS / Linux。所有命令都需要先安装 Node.js（https://nodejs.org/ ，LTS 版本）。\n`];
  if (mode === 'browser' || mode === 'both') {
    parts.push(`## 浏览器版

直接双击 \`index.html\` 时浏览器会限制 OPFS 存储，请启动本地服务：

| 系统 | 启动方式 |
|------|----------|
| Windows | 双击 \`serve.cmd\`，或在命令行执行 \`serve.cmd\` |
| macOS / Linux | 终端执行 \`./serve\` |
| 通用 | \`node serve.js\`（指定端口：\`node serve.js 8080\`） |

然后访问 http://127.0.0.1:8000 。首次打开会要求设置管理员账号和密码。

数据保存在浏览器本地（OPFS，旧浏览器回退到 IndexedDB），清除浏览器站点数据会丢失，请定期在「系统设置」中导出备份。
`);
  }
  if (mode === 'electron' || mode === 'both') {
    parts.push(`## Electron 桌面版

\`\`\`bash
cd electron
npm install
npm start
\`\`\`

数据库文件 \`local_app.db\` 默认位置：

- Windows：\`%APPDATA%\\${appName}\\\`
- macOS：\`~/Library/Application Support/${appName}/\`
- Linux：\`~/.config/${appName}/\`

自定义数据目录：

\`\`\`bash
npm start -- --data-dir="D:\\data\\shop"     # Windows
npm start -- --data-dir=~/data/shop          # macOS / Linux
\`\`\`

也可以设置环境变量 \`DATA_DIR\`。

### 打包安装程序

\`\`\`bash
npm run dist:win     # Windows：NSIS 安装包 + 免安装 exe
npm run dist:mac     # macOS：dmg + zip
npm run dist:linux   # Linux：AppImage + deb
\`\`\`

产物在 \`electron/dist/\`。原生模块需要在目标系统上编译，请在对应系统上打包（Windows 包在 Windows 上打，依此类推），或使用 CI 分别构建。

**国内网络加速**：Electron 下载可能超时，可设置镜像：

\`\`\`bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
cd electron
npm install
npm run dist:mac
\`\`\`
`);
  }
  return parts.join('\n');
}

function scaffold(specPath, output, mode) {
  if (!fs.existsSync(specPath)) {
    throw new Error(`spec 文件不存在：${specPath}`);
  }

  const spec = JSON.parse(fs.readFileSync(specPath, 'utf-8'));
  const title = spec.title || '本地应用';
  const config = generateConfig(spec);
  const appName = toPackageName(path.basename(path.resolve(output)));
  fs.mkdirSync(output, { recursive: true });

  // 浏览器版：前端文件 + 三端启动脚本
  if (mode === 'browser' || mode === 'both') {
    copyFrontend(output, config);
    copyServeScripts(output);
  }

  // Electron 版：main.js 从自身目录加载 index.html，打包时也只包含 electron/ 内文件，
  // 所以前端文件统一复制一份到 electron/
  if (mode === 'electron' || mode === 'both') {
    const electronDir = path.join(output, 'electron');
    copyRecursive(path.join(TEMPLATE, 'electron'), electronDir);
    copyFrontend(electronDir, config);

    const pkgPath = path.join(electronDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    pkg.name = appName;
    pkg.productName = appName;
    pkg.description = title;
    pkg.build = { ...pkg.build, appId: `com.local.${appName.replace(/-/g, '')}`, productName: appName };
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
  }

  fs.writeFileSync(path.join(output, 'README.md'), buildReadme(title, appName, mode), 'utf-8');

  const isWin = process.platform === 'win32';
  console.log(`✓ 应用已生成到：${path.resolve(output)}`);
  if (mode === 'browser' || mode === 'both') {
    console.log(`  浏览器版：cd ${output} && ${isWin ? 'serve.cmd' : './serve'}   （或 node serve.js）`);
  }
  if (mode === 'electron' || mode === 'both') {
    console.log(`  Electron：cd ${path.join(output, 'electron')} && npm install && npm start`);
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
