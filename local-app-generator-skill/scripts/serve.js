#!/usr/bin/env node
/**
 * 本地 HTTP 服务器（跨平台：Windows / macOS / Linux），用于在浏览器中运行本地应用。
 *
 * 用法：
 *   node serve.js [port]           - 单机模式，只监听 127.0.0.1
 *   node serve.js --lan [port]     - 局域网模式，监听 0.0.0.0，提供 /api 接口
 *
 * 始终以本文件所在目录为站点根目录，与从哪个目录启动无关。
 * 局域网模式需要 Node.js >= 22.13。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname);
const args = process.argv.slice(2);
const isLan = args.includes('--lan');
const portArg = args.find((a) => a !== '--lan' && /^\d+$/.test(a));
const PORT = parseInt(portArg || process.env.PORT, 10) || 8000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
};

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

/**
 * 获取本机所有 IPv4 地址。
 */
function getLocalIps() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

/**
 * 检查 Node.js 版本是否 >= 22.13。
 */
function checkNodeVersion() {
  const major = parseInt(process.versions.node.split('.')[0], 10);
  const minor = parseInt(process.versions.node.split('.')[1], 10);
  return major > 22 || (major === 22 && minor >= 13);
}

/**
 * 屏蔽 ExperimentalWarning。
 */
function suppressExperimentalWarning() {
  const originalEmit = process.emit;
  process.emit = function (name, data, ...args) {
    if (name === 'warning' && data && data.name === 'ExperimentalWarning') {
      return false;
    }
    return originalEmit.apply(this, arguments);
  };
}

// 主逻辑
if (isLan) {
  // 局域网模式
  if (!checkNodeVersion()) {
    console.error('局域网模式需要 Node.js 22.13 或更高版本。');
    console.error(`当前版本：${process.version}`);
    console.error('请升级 Node.js 后重试。');
    process.exit(1);
  }

  suppressExperimentalWarning();

  // 动态加载服务端模块
  // 优先查找本目录下的 server/（生成应用），然后找 assets/template/server/（开发时）
  const serverDir = fs.existsSync(path.join(ROOT, 'server', 'store.js'))
    ? path.join(ROOT, 'server')
    : path.join(ROOT, '..', 'assets', 'template', 'server');
  const { Store } = require(path.join(serverDir, 'store.js'));
  const { Auth } = require(path.join(serverDir, 'auth.js'));
  const { Api } = require(path.join(serverDir, 'api.js'));

  const dbPath = path.join(ROOT, 'data', 'local_app.db');
  const store = new Store(dbPath);
  const auth = new Auth(store);
  const api = new Api(store, auth, ROOT);

  store.open().then(() => {
    const server = http.createServer(async (req, res) => {
      let urlPath;
      try {
        urlPath = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
      } catch {
        return send(res, 400, '400 Bad Request');
      }

      // API 路由（包括 /api/* 和 /mcp）
      if (urlPath.startsWith('/api') || urlPath === '/mcp') {
        return await api.handle(req, res, urlPath);
      }

      // 静态文件
      if (urlPath === '/' || urlPath.endsWith('/')) urlPath += 'index.html';
      const filePath = path.resolve(ROOT, '.' + path.posix.normalize(urlPath));
      if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
        return send(res, 403, '403 Forbidden');
      }

      fs.readFile(filePath, (err, content) => {
        if (err) {
          if (err.code === 'ENOENT' || err.code === 'EISDIR') return send(res, 404, '404 Not Found');
          return send(res, 500, 'Server Error: ' + err.code);
        }
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cache-Control': 'no-cache',
        });
        res.end(content);
      });
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`端口 ${PORT} 已被占用，请换一个端口，例如：node serve.js --lan ${PORT + 1}`);
      } else {
        console.error('服务启动失败：', err.message);
      }
      process.exit(1);
    });

    server.listen(PORT, '0.0.0.0', () => {
      console.log('='.repeat(60));
      console.log('局域网应用服务已启动');
      console.log('='.repeat(60));
      console.log(`\n访问地址：`);
      const ips = getLocalIps();
      if (ips.length === 0) {
        console.log(`  http://127.0.0.1:${PORT} (本机)`);
      } else {
        for (const ip of ips) {
          console.log(`  http://${ip}:${PORT}`);
        }
      }
      console.log(`\n安全边界提示：`);
      console.log(`  - 此服务仅适用于可信的内部网络`);
      console.log(`  - 公网访问请前置 HTTPS 反向代理`);
      console.log(`  - 未设置 CORS 头，只接受同源请求`);
      console.log(`\n按 Ctrl+C 停止\n`);
    });

    process.on('SIGINT', () => {
      console.log('\n正在关闭...');
      auth.close();
      store.close();
      server.close(() => process.exit(0));
    });
  }).catch((err) => {
    console.error('启动失败:', err);
    process.exit(1);
  });
} else {
  // 单机模式：保持原有行为
  const server = http.createServer((req, res) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
    } catch {
      return send(res, 400, '400 Bad Request');
    }
    if (urlPath === '/' || urlPath.endsWith('/')) urlPath += 'index.html';

    const filePath = path.resolve(ROOT, '.' + path.posix.normalize(urlPath));
    if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
      return send(res, 403, '403 Forbidden');
    }

    fs.readFile(filePath, (err, content) => {
      if (err) {
        if (err.code === 'ENOENT' || err.code === 'EISDIR') return send(res, 404, '404 Not Found');
        return send(res, 500, 'Server Error: ' + err.code);
      }
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cache-Control': 'no-cache',
      });
      res.end(content);
    });
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`端口 ${PORT} 已被占用，请换一个端口，例如：node serve.js ${PORT + 1}`);
    } else {
      console.error('服务启动失败：', err.message);
    }
    process.exit(1);
  });

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`本地应用服务已启动：http://127.0.0.1:${PORT}`);
    console.log('按 Ctrl+C 停止');
  });
}
