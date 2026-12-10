'use strict';

const Module = require('module');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'aurora-main-test-'));
const ipcHandlers = new Map();
const windows = [];
const displays = [{
  id: 111222, label: 'Test Display', bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 }, size: { width: 1920, height: 1080 },
  scaleFactor: 1, rotation: 0, internal: false
}];

const app = new EventEmitter();
Object.assign(app, {
  setName() {},
  setAppUserModelId() {},
  setPath(key, value) { this._paths[key] = value; },
  getPath(key) {
    if (key === 'userData') return userData;
    if (key === 'appData') return path.dirname(userData);
    if (key === 'documents') return os.tmpdir();
    return os.tmpdir();
  },
  getAppPath: () => path.resolve(__dirname, '..'),
  getVersion: () => '1.0.0',
  isPackaged: false,
  requestSingleInstanceLock: () => true,
  whenReady: () => Promise.resolve(),
  quit() {},
  setLoginItemSettings() {},
  commandLine: { appendSwitch() {} },
  _paths: {}
});

class FakeWindow extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.destroyed = false;
    this.visible = false;
    this.fullscreen = false;
    this.alwaysOnTop = false;
    this.bounds = { x: 0, y: 0, width: options.width || 1280, height: options.height || 800 };
    this.webContents = {
      send() {},
      on() {},
      setWindowOpenHandler() {},
      openDevTools() {}
    };
    windows.push(this);
  }
  loadFile() { return Promise.resolve(); }
  setMenu() {}
  setBounds(bounds) { this.bounds = bounds; }
  setFullScreen(value) { this.fullscreen = value; }
  isFullScreen() { return this.fullscreen; }
  setAlwaysOnTop(value) { this.alwaysOnTop = value; }
  setSkipTaskbar() {}
  showInactive() { this.visible = true; }
  show() { this.visible = true; }
  hide() { this.visible = false; }
  isVisible() { return this.visible; }
  focus() {}
  close() { this.destroyed = true; this.emit('closed'); }
  minimize() {}
  restore() {}
  maximize() {}
  unmaximize() {}
  isMaximized() { return false; }
  isMinimized() { return false; }
  isDestroyed() { return this.destroyed; }
  getBounds() { return this.bounds; }
  static getAllWindows() { return windows.filter((w) => !w.destroyed); }
}

const screenModule = new EventEmitter();
Object.assign(screenModule, {
  getAllDisplays: () => displays,
  getPrimaryDisplay: () => displays[0]
});

const electronMock = {
  app,
  BrowserWindow: FakeWindow,
  screen: screenModule,
  ipcMain: {
    handle(channel, handler) { ipcHandlers.set(channel, handler); }
  },
  dialog: {
    showErrorBox(title, body) { console.error('DIALOG ERROR', title, body); },
    async showSaveDialog() { return { canceled: true }; },
    async showOpenDialog() { return { canceled: true }; }
  },
  Menu: {
    buildFromTemplate(template) { return { popup() {}, template }; }
  },
  Tray: class Tray extends EventEmitter {
    setContextMenu() {}
    setToolTip() {}
  },
  nativeImage: {
    createFromPath() { return { isEmpty: () => true, resize: () => ({}) }; },
    createEmpty() { return { isEmpty: () => true }; }
  },
  globalShortcut: {
    register() { return true; },
    unregisterAll() {}
  },
  shell: { async openPath() {} }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronMock;
  return originalLoad.call(this, request, parent, isMain);
};

(async () => {
  try {
    require('../main.js');
    await new Promise((resolve) => setTimeout(resolve, 1800));
    const bootstrap = await ipcHandlers.get('app:bootstrap')();
    if (!bootstrap || !bootstrap.config || bootstrap.displays.length !== 1) {
      throw new Error('bootstrap payload incomplete');
    }
    const modified = JSON.parse(JSON.stringify(bootstrap.config));
    modified.behavior.refreshMs = 1800;
    modified.widgets[1].x = 123;
    const result = await ipcHandlers.get('config:save')(null, modified);
    if (!result || result.config.behavior.refreshMs !== 1800 || result.config.widgets[1].x !== 123) {
      throw new Error('config save did not persist changes');
    }
    const stored = JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
    if (stored.behavior.refreshMs !== 1800) throw new Error('config file not written');
    const metrics = await ipcHandlers.get('metrics:get')();
    if (!metrics || !metrics.cpu || !metrics.mem) throw new Error('metrics payload incomplete');
    console.log('MAIN TEST OK', JSON.stringify({
      windows: windows.length,
      channels: [...ipcHandlers.keys()].sort(),
      display: bootstrap.activeDisplayId,
      refresh: result.config.behavior.refreshMs,
      metrics: { cpu: metrics.cpu.usage, threads: metrics.cpu.threads, volumes: metrics.volumes.length }
    }, null, 2));
    process.exit(0);
  } catch (error) {
    console.error('MAIN TEST FAILED', error);
    process.exit(1);
  }
})();
