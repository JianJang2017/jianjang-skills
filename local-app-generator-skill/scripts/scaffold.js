#!/usr/bin/env node
/**
 * 本地应用脚手架：从 spec.json 生成完整可运行的应用。
 * 用法：node scaffold.js spec.json output-dir [browser|electron|both]
 *       node scaffold.js spec.json output-dir --mode browser
 * 重新生成到已有目录时，会先清掉模板管理的 js/ css/ lib/ index.html，避免残留旧文件；
 * node_modules、dist 和数据库文件不受影响。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TEMPLATE = path.join(__dirname, '..', 'assets', 'template');
// 与浏览器端共用同一份规范化/校验逻辑，避免两边规则不一致
const Model = require(path.join(TEMPLATE, 'js', 'model.js'));

/**
 * spec → app.config.js 内容：用 Model 规范化并校验，校验不通过时抛出 SpecError。
 */
/** spec 本身的问题（JSON 格式、校验不通过），只给用户看一行中文提示，不打印堆栈 */
class SpecError extends Error {}

/** 键名排序后的稳定 JSON，保证同一份 spec 不论属性顺序如何都得到相同结果 */
function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** 规范化 spec 的指纹：SHA-256 前 16 位十六进制；运行时用它判断是否需要增量迁移 */
function specHash(config) {
  const { specHash: _ignored, ...rest } = config || {};
  return crypto.createHash('sha256').update(canonicalJson(rest)).digest('hex').slice(0, 16);
}

function generateConfig(spec) {
  let config;
  try {
    config = Model.normalizeConfig(spec);
    Model.checkModel(config);
  } catch (err) {
    throw new SpecError(`spec 校验失败：${err.message}`);
  }
  config.objects.forEach((o) => {
    if (o.object_type === 'detail') {
      o.menu = false; // 明细对象不挂菜单
      delete o.sampleData; // 明细示例数据写在主对象 sampleData 的 _details 里
    }
  });
  config.specHash = specHash(config);
  return `/*
 * 应用配置：标题、业务对象、菜单分组、种子数据。
 * 由 scaffold.js 根据 spec.json 生成。
 */
window.APP_CONFIG = ${JSON.stringify(config, null, 2)};
`;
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
const SERVER_ITEMS = ['server', 'mcp-server.js'];

// npm 包名 / 可执行文件名：只保留小写字母数字和连字符，中文目录名回退为 local-app
function toPackageName(name) {
  const s = String(name || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || 'local-app';
}

function copyFrontend(dest, config) {
  for (const item of FRONTEND_ITEMS) {
    const target = path.join(dest, item);
    fs.rmSync(target, { recursive: true, force: true }); // 先清掉，模板里删掉的文件才不会残留
    copyRecursive(path.join(TEMPLATE, item), target);
  }
  // 复制服务端文件（局域网模式需要）
  for (const item of SERVER_ITEMS) {
    const target = path.join(dest, item);
    fs.rmSync(target, { recursive: true, force: true });
    copyRecursive(path.join(TEMPLATE, item), target);
  }
  fs.writeFileSync(path.join(dest, 'app.config.js'), config, 'utf-8');
}

// 同时放入 serve（macOS/Linux）和 serve.cmd（Windows），serve.js 本身三端通用
function copyServeScripts(dest) {
  // 复制 serve.js（带局域网模式支持）
  const serveSrc = path.join(__dirname, 'serve.js');
  if (fs.existsSync(serveSrc)) {
    fs.copyFileSync(serveSrc, path.join(dest, 'serve.js'));
  }
  // 复制 serve 和 serve.cmd（启动脚本）
  for (const name of ['serve', 'serve.cmd']) {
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
  const parts = [`# ${title}\n\n支持 Windows / macOS / Linux。所有命令都需要先安装 Node.js（https://nodejs.org/ ，LTS 版本）。\n\n\`spec.json\` 是生成本应用的配置。修改后可在技能目录执行 \`node scripts/scaffold.js <本目录>/spec.json <本目录>\` 重新生成。示例数据只在首次建库时写入；对象、字段和菜单的变更会在下次打开应用、登录后弹出「迁移预览」，确认后执行。spec 里删掉的字段和对象只隐藏不删数据，执行前自动备份数据库，可在「系统设置 → 迁移前备份」还原。\n\n## 数据备份与导入\n\n- 「系统设置 → 导出备份」下载 \`.zip\` 完整备份（含数据库和附件）；「导入恢复」支持 \`.zip\` 备份和旧版 \`.db\` 文件，会覆盖当前数据\n- 对象列表页的「导入」可从 \`.xlsx\` / \`.xls\` / \`.csv\` 批量导入历史数据（只读第一个工作表，错误行不导入）\n`];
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

## 局域网多人使用（需要 Node.js >= 22.13）

3-10 人在同一局域网内共用同一份数据：

\`\`\`bash
node serve.js --lan 8000
\`\`\`

服务启动后会打印局域网地址（如 \`http://192.168.1.10:8000\`），其他电脑用浏览器访问即可。首次使用需要在第一台电脑上初始化管理员账号。

**安全边界**：此模式仅适用于可信的内部网络。公网部署请前置 HTTPS 反向代理。

**从单机迁移到局域网**：在单机版「系统设置」导出 zip 备份 → 在服务端电脑运行 \`node serve.js --lan\` → 管理员登录后在「系统设置」导入该备份。

## 用 AI 查询数据（MCP Server）

应用附带只读 MCP Server，可以让 Claude Code / Cursor 用自然语言查询数据：

\`\`\`bash
# 直接启动（需要先初始化过数据库）
node mcp-server.js

# 指定数据库路径
node mcp-server.js --db ./data/local_app.db
\`\`\`

在 Claude Code 中添加：

\`\`\`bash
/mcp add --transport stdio ${appName} node $(pwd)/mcp-server.js --db $(pwd)/data/local_app.db
\`\`\`

然后就可以在 Claude Code 中用自然语言查询，例如"上个月哪个处理人的平均工单耗时最短"。

详见 \`mcp.example.json\`。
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

产物在 \`electron/dist/\`。应用不含原生模块，不需要 C++ 编译工具；macOS 的 dmg 只能在 macOS 上打，其他平台也建议在对应系统上打包，或用 CI 分别构建。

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

function generateMcpConfig(dest, title) {
  const dbPath = path.join(dest, 'data', 'local_app.db');
  const mcpServerPath = path.join(dest, 'mcp-server.js');
  const config = {
    mcpServers: {
      [toPackageName(path.basename(path.resolve(dest)))]: {
        command: 'node',
        args: [mcpServerPath, '--db', dbPath],
      },
    },
  };
  return `// MCP Server 配置示例（Claude Code / Cursor）
// 使用方法：
// 1. 复制此文件为 mcp.json
// 2. 修改路径为实际绝对路径
// 3. 在 Claude Code 中执行: /mcp add --transport stdio ${toPackageName(path.basename(path.resolve(dest)))} node <本目录>/mcp-server.js --db <本目录>/data/local_app.db
//
// 注意：浏览器单机版的数据在浏览器内部，需要先导出备份，解压出 local_app.db 后用 --db 指定路径。
// 需要 Node.js >= 22.13。

${JSON.stringify(config, null, 2)}
`;
}

/**
 * 输出目录必须是空目录或之前生成的应用（有 app.config.js），
 * 否则重新生成时清理 js/ css/ lib/ 会删掉别人的文件。
 */
function checkOutputDir(output) {
  if (!fs.existsSync(output)) return;
  if (!fs.statSync(output).isDirectory()) throw new SpecError(`输出路径已存在且不是目录：${output}`);
  const items = fs.readdirSync(output).filter((n) => n !== '.DS_Store');
  const generated = fs.existsSync(path.join(output, 'app.config.js')) || fs.existsSync(path.join(output, 'electron', 'app.config.js'));
  if (items.length && !generated) {
    throw new SpecError(`输出目录不是空目录，也不像之前生成的应用（没有 app.config.js）：${output}\n请换一个新目录，避免覆盖已有文件。`);
  }
}

function scaffold(specPath, output, mode) {
  if (!fs.existsSync(specPath)) {
    throw new Error(`spec 文件不存在：${specPath}`);
  }

  let spec;
  try {
    spec = JSON.parse(fs.readFileSync(specPath, 'utf-8'));
  } catch (err) {
    throw new SpecError(`spec 文件不是合法的 JSON：${err.message}`);
  }
  const title = spec.title || '本地应用';
  const config = generateConfig(spec);
  const appName = toPackageName(path.basename(path.resolve(output)));
  checkOutputDir(output);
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
  // 生成 MCP 配置示例（只有浏览器版才有 MCP Server）
  if (mode === 'browser' || mode === 'both') {
    fs.writeFileSync(path.join(output, 'mcp.example.json'), generateMcpConfig(output, title), 'utf-8');
  }
  // 保留一份 spec，之后改配置可以直接在应用目录里重新生成
  const specCopy = path.join(output, 'spec.json');
  if (path.resolve(specPath) !== path.resolve(specCopy)) fs.copyFileSync(specPath, specCopy);

  const isWin = process.platform === 'win32';
  console.log(`✓ 应用已生成到：${path.resolve(output)}`);
  if (mode === 'browser' || mode === 'both') {
    console.log(`  浏览器版：cd ${output} && ${isWin ? 'serve.cmd' : './serve'}   （或 node serve.js）`);
  }
  if (mode === 'electron' || mode === 'both') {
    console.log(`  Electron：cd ${path.join(output, 'electron')} && npm install && npm start`);
  }
}

const MODES = ['browser', 'electron', 'both'];
const USAGE = '用法: node scaffold.js spec.json output-dir [browser|electron|both]（也可写 --mode browser）';

/** 支持位置参数和 --mode x / --mode=x 两种写法 */
function parseArgs(argv) {
  const positional = [];
  let mode = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode') mode = argv[++i];
    else if (a.startsWith('--mode=')) mode = a.slice('--mode='.length);
    else if (a === '-h' || a === '--help') return { help: true };
    else if (a.startsWith('--')) throw new SpecError(`未知参数：${a}\n${USAGE}`);
    else positional.push(a);
  }
  if (!mode && positional.length > 2) mode = positional[2];
  if (positional.length > 3 || (mode && positional.length > 2 && positional[2] !== mode)) throw new SpecError(`参数过多\n${USAGE}`);
  mode = mode || 'both';
  if (!MODES.includes(mode)) throw new SpecError(`模式只能是 browser、electron 或 both，收到：${mode}`);
  return { specFile: positional[0], outDir: positional[1], mode };
}

if (require.main === module) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help || !args.specFile || !args.outDir) {
      console.log(USAGE);
      process.exit(args.help ? 0 : 1);
    }
    scaffold(args.specFile, args.outDir, args.mode);
  } catch (err) {
    console.error('错误：' + err.message);
    if (!(err instanceof SpecError)) console.error(err.stack); // 意外错误才需要堆栈排查
    process.exit(1);
  }
}

module.exports = { scaffold, generateConfig, specHash, canonicalJson, parseArgs, SpecError };
