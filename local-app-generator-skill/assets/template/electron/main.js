const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

let mainWindow = null;
let db = null;

// 支持自定义数据目录：从命令行参数 --data-dir 或环境变量 DATA_DIR 读取
function getDataDir() {
  // 1. 命令行参数：--data-dir=/path/to/data
  const argIndex = process.argv.findIndex(arg => arg.startsWith('--data-dir='));
  if (argIndex !== -1) {
    return process.argv[argIndex].split('=')[1];
  }

  // 2. 环境变量：DATA_DIR=/path/to/data
  if (process.env.DATA_DIR) {
    return process.env.DATA_DIR;
  }

  // 3. 默认：系统用户数据目录
  return app.getPath('userData');
}

const dataDir = getDataDir();
const dbPath = path.join(dataDir, 'local_app.db');

// 确保数据目录存在
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

function initDB() {
  const isNew = !fs.existsSync(dbPath);
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return { isNew, dbPath };
}

ipcMain.handle('db:open', () => {
  const result = initDB();
  return result;
});

// 选择数据存储目录
ipcMain.handle('db:selectDataDir', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: '选择数据存储目录',
    message: '请选择数据库文件的存储位置',
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

ipcMain.handle('db:all', (event, sql, params = []) => {
  return db.prepare(sql).all(...params);
});

ipcMain.handle('db:run', (event, sql, params = []) => {
  const info = db.prepare(sql).run(...params);
  return { lastId: info.lastInsertRowid, changes: info.changes };
});

ipcMain.handle('db:exec', (event, sql) => {
  db.exec(sql);
});

ipcMain.handle('db:exportBytes', () => {
  return db.serialize();
});

ipcMain.handle('db:importBytes', (event, bytes) => {
  db.close();
  fs.writeFileSync(dbPath, Buffer.from(bytes));
  db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile('index.html');
  // mainWindow.webContents.openDevTools();

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (db) db.close();
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
