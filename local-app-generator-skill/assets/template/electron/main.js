/*
 * Electron 主进程：只负责窗口和数据库文件读写。
 * SQLite 在渲染进程里用 sql.js(wasm) 运行，与浏览器版共用同一套代码，
 * 主进程不含任何原生模块，因此三个系统都无需 C++ 编译工具即可安装和打包。
 */
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const DB_FILE = 'local_app.db';
let mainWindow = null;

// 展开 ~ 为用户主目录（--data-dir=~/x 这种写法 shell 不会自动展开）
function expandHome(p) {
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(1));
  return p;
}

// 数据目录优先级：--data-dir 参数 > DATA_DIR 环境变量 > 系统用户数据目录
//   默认：macOS ~/Library/Application Support/<app>，Windows %APPDATA%\<app>，Linux ~/.config/<app>
function getDataDir() {
  const argv = process.argv;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--data-dir=')) return path.resolve(expandHome(arg.slice('--data-dir='.length)));
    if (arg === '--data-dir' && argv[i + 1]) return path.resolve(expandHome(argv[i + 1]));
  }
  if (process.env.DATA_DIR) return path.resolve(expandHome(process.env.DATA_DIR));
  return app.getPath('userData');
}

let dataDir = null;
let dbPath = null;

// 原子写入：先写临时文件再改名替换，写到一半断电也不会损坏原数据库
function atomicWrite(file, buf) {
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, buf);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

ipcMain.handle('store:info', () => ({ dbPath, dataDir }));

ipcMain.handle('store:load', () => {
  if (!fs.existsSync(dbPath)) return null;
  const buf = fs.readFileSync(dbPath);
  return buf.length ? new Uint8Array(buf) : null;
});

ipcMain.handle('store:save', (event, bytes) => {
  if (!(bytes instanceof Uint8Array)) throw new Error('无效的数据');
  atomicWrite(dbPath, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
});

ipcMain.handle('store:openDir', () => shell.openPath(dataDir));

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.removeMenu();
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  // 外部链接用系统浏览器打开，不在应用窗口里跳转
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

// 同一时间只允许运行一个实例，避免两个窗口同时写同一个数据库文件
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    dataDir = getDataDir();
    fs.mkdirSync(dataDir, { recursive: true });
    dbPath = path.join(dataDir, DB_FILE);
    createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}
