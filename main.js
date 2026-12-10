'use strict';

const {
  app, BrowserWindow, ipcMain, screen, dialog, Menu, Tray,
  nativeImage, globalShortcut, shell
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const { ConfigStore, sanitize, DEFAULTS } = require('./lib/config-store');
const { Collector } = require('./lib/collector');
const { MediaSession } = require('./lib/media');
const { ExtensionStore, normalizePack } = require('./lib/extension-store');

app.setName('AuroraMonitor');
app.setAppUserModelId('com.aurora.secondary-monitor');
if (process.env.AURORA_USER_DATA) {
  try {
    fs.mkdirSync(process.env.AURORA_USER_DATA, { recursive: true });
    app.setPath('userData', process.env.AURORA_USER_DATA);
  } catch (error) {
    console.warn('自定义数据目录不可用：', error.message);
  }
}
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('no-first-run');
app.commandLine.appendSwitch('no-default-browser-check');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=192 --max-semi-space-size=8');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

const ROOT = __dirname;
const PRELOAD = path.join(ROOT, 'preload.js');
const isDev = process.argv.includes('--dev');
let store;
let extensionStore;
let collector;
let mediaSession;
let dashboardWin = null;
let settingsWin = null;
let welcomeWin = null;
let tray = null;
let isQuitting = false;
let displayApplyTimer = null;
let appliedDisplaySignature = '';
let displayApplyToken = 0;
let lastAutostartState = null;
let dashboardHiddenForSettings = false;

function appIcon() {
  const candidates = [
    path.join(ROOT, 'src', 'assets', 'icon.png'),
    path.join(ROOT, 'src', 'assets', 'tray.png')
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      const image = nativeImage.createFromPath(file);
      if (!image.isEmpty()) return image;
    }
  }
  return nativeImage.createEmpty();
}

function getDisplays() {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays()
    .slice()
    .sort((a, b) => (a.bounds.x - b.bounds.x) || (a.bounds.y - b.bounds.y))
    .map((display, index) => ({
      id: String(display.id),
      label: display.label || `显示器 ${index + 1}`,
      bounds: display.bounds,
      workArea: display.workArea,
      size: display.size,
      scaleFactor: display.scaleFactor,
      rotation: display.rotation,
      internal: Boolean(display.internal),
      primary: display.id === primaryId,
      index
    }));
}

function resolveDisplay() {
  const displays = getDisplays();
  const primary = displays.find((d) => d.primary) || displays[0];
  const target = store.value.screen.target;
  if (target && target !== 'auto') {
    const explicit = displays.find((d) => d.id === String(target));
    if (explicit) return explicit;
  }
  const secondary = displays.filter((d) => !d.primary).sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height))[0];
  return secondary || primary;
}

function activeScreenKey() {
  return resolveDisplay().id;
}

function activeDisplayIsPrimary() {
  const active = activeScreenKey();
  const primary = getDisplays().find((d) => d.primary);
  return Boolean(primary && primary.id === active);
}

function guardDashboardOverSettings() {
  if (!dashboardWin || dashboardWin.isDestroyed() || !settingsWin || settingsWin.isDestroyed()) return;
  if (!settingsWin.isVisible()) return;
  if (!dashboardWin.isVisible()) return;
  if (!activeDisplayIsPrimary()) return;
  dashboardHiddenForSettings = true;
  dashboardWin.hide();
}

function restoreDashboardAfterSettings() {
  if (!dashboardHiddenForSettings) return;
  dashboardHiddenForSettings = false;
  if (!dashboardWin || dashboardWin.isDestroyed()) return;
  dashboardWin.showInactive();
  dashboardWin.setAlwaysOnTop(Boolean(store.value.screen.alwaysOnTop), 'screen-saver');
}

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      try { win.webContents.send(channel, payload); } catch { /* ignore */ }
    }
  }
}

function bootstrapPayload() {
  return {
    config: store.value,
    displays: getDisplays(),
    activeDisplayId: activeScreenKey(),
    system: collector ? collector.getSystemSummary() : {},
    media: mediaSession ? mediaSession.getSnapshot() : null,
    defaults: DEFAULTS,
    autostart: getAutostartStatus(),
    extensions: extensionStore ? extensionStore.list() : [],
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    hotkeys: {
      settings: 'Ctrl+Alt+M',
      fullscreen: 'Ctrl+Alt+F',
      topmost: 'Ctrl+Alt+T',
      hide: 'Ctrl+Alt+H'
    }
  };
}

function persistAndApply(nextConfig, { broadcastConfig = true } = {}) {
  const next = store.set(nextConfig);
  if (collector) collector.setIntervalMs(next.behavior.refreshMs);
  applyAutostart(next);
  applyDashboardDisplay();
  setTimeout(guardDashboardOverSettings, 120);
  if (broadcastConfig) {
    broadcast('config:changed', { config: next, activeDisplayId: activeScreenKey() });
    broadcast('displays:changed', { displays: getDisplays(), activeDisplayId: activeScreenKey() });
  }
  rebuildTray();
  return next;
}

const AUTOSTART_SHORTCUT_NAME = 'AURORA 副屏监控.lnk';

function autostartShortcutPath() {
  return path.join(
    app.getPath('appData'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'Startup',
    AUTOSTART_SHORTCUT_NAME
  );
}

function autostartArgs() {
  return app.isPackaged ? ['--autostart'] : [app.getAppPath(), '--autostart'];
}

function autostartShortcutExists() {
  try {
    const shortcut = autostartShortcutPath();
    if (!fs.existsSync(shortcut)) return false;
    if (process.platform !== 'win32') return true;
    const info = shell.readShortcutLink(shortcut);
    return Boolean(info && path.normalize(info.target).toLowerCase() === path.normalize(process.execPath).toLowerCase());
  } catch {
    return false;
  }
}

function writeAutostartShortcut() {
  try {
    const shortcut = autostartShortcutPath();
    fs.mkdirSync(path.dirname(shortcut), { recursive: true });
    const args = app.isPackaged ? '--autostart' : `"${app.getAppPath()}" --autostart`;
    const details = {
      target: process.execPath,
      args,
      cwd: path.dirname(process.execPath),
      icon: process.execPath,
      iconIndex: 0,
      description: 'AURORA 副屏监控 · Windows 登录时自动启动'
    };
    const operation = fs.existsSync(shortcut) ? 'replace' : 'create';
    let created = false;
    try { created = shell.writeShortcutLink(shortcut, operation, details); } catch { created = false; }
    if (!created && operation === 'create') {
      try { created = shell.writeShortcutLink(shortcut, 'replace', details); } catch { created = false; }
    }
    return Boolean(created && fs.existsSync(shortcut));
  } catch (error) {
    console.warn('创建开机自启快捷方式失败：', error.message);
    return false;
  }
}

function removeAutostartShortcut() {
  try {
    const shortcut = autostartShortcutPath();
    if (fs.existsSync(shortcut)) fs.unlinkSync(shortcut);
  } catch (error) {
    console.warn('移除开机自启快捷方式失败：', error.message);
  }
}

function loginItemEnabled() {
  try {
    return Boolean(app.getLoginItemSettings({ path: process.execPath, args: autostartArgs() }).openAtLogin);
  } catch {
    return false;
  }
}

function getAutostartStatus() {
  const shortcut = autostartShortcutExists();
  const login = loginItemEnabled();
  const enabled = Boolean(store.value.behavior.autostart);
  return {
    enabled,
    registered: shortcut || login,
    mode: shortcut ? 'startup-folder' : login ? 'login-item' : 'none',
    shortcut,
    login,
    path: process.execPath
  };
}

function applyAutostart(config) {
  if (process.platform !== 'win32') return;
  const enabled = Boolean(config.behavior.autostart);
  if (lastAutostartState === enabled) {
    if (enabled && autostartShortcutExists()) return;
    if (!enabled && !autostartShortcutExists() && !loginItemEnabled()) return;
  }
  let shortcut = false;
  if (enabled) {
    shortcut = writeAutostartShortcut();
    if (shortcut) {
      // Remove any older Electron login-item entry to avoid double launch.
      try { app.setLoginItemSettings({ openAtLogin: false }); } catch { /* ignore */ }
    } else {
      try {
        app.setLoginItemSettings({
          openAtLogin: true,
          openAsHidden: false,
          path: process.execPath,
          args: autostartArgs()
        });
      } catch (error) {
        console.warn('设置登录项自启失败：', error.message);
      }
    }
  } else {
    removeAutostartShortcut();
    try { app.setLoginItemSettings({ openAtLogin: false }); } catch { /* ignore */ }
  }
  lastAutostartState = enabled;
  const status = getAutostartStatus();
  if (enabled && !status.registered && tray && typeof tray.displayBalloon === 'function') {
    try {
      tray.displayBalloon({
        title: 'AURORA 开机自启未注册',
        content: '系统阻止了启动文件夹或登录项写入，请在“行为”里重新开启或检查安全软件。'
      });
    } catch { /* ignore */ }
  }
}

function windowedBounds(display) {
  const width = Math.min(store.value.screen.width, display.workArea.width);
  const height = Math.min(store.value.screen.height, display.workArea.height);
  const x = display.workArea.x + Math.round((display.workArea.width - width) / 2);
  const y = display.workArea.y + Math.round((display.workArea.height - height) / 2);
  return { x, y, width, height };
}

function applyDashboardDisplay(options = {}) {
  if (!dashboardWin || dashboardWin.isDestroyed()) return;
  clearTimeout(displayApplyTimer);
  const win = dashboardWin;
  const display = resolveDisplay();
  if (!display) return;
  const screenConfig = store.value.screen;
  const fullscreen = Boolean(screenConfig.fullscreen);
  const bounds = fullscreen ? display.bounds : windowedBounds(display);
  const signature = `${display.id}:${display.bounds.x},${display.bounds.y},${display.bounds.width},${display.bounds.height}`;
  try {
    // The dashboard is a borderless desktop overlay. Keeping it at the
    // display bounds and at screen-saver topmost level covers the taskbar
    // reliably; native fullscreen on a transparent window can leave the
    // taskbar above the dashboard.
    if (win.isFullScreen()) win.setFullScreen(false);
    if (typeof win.isKiosk === 'function' && win.isKiosk()) win.setKiosk(false);
    win.setSkipTaskbar(true);
    win.setBounds(bounds);
    const topmost = fullscreen || Boolean(screenConfig.alwaysOnTop);
    win.setAlwaysOnTop(topmost, 'screen-saver');
    appliedDisplaySignature = signature;
    if (options.show) {
      win.showInactive();
      setTimeout(() => {
        if (!dashboardWin || dashboardWin.isDestroyed() || dashboardWin !== win) return;
        const currentDisplay = resolveDisplay();
        if (!currentDisplay) return;
        const current = store.value.screen;
        const nextBounds = current.fullscreen ? currentDisplay.bounds : windowedBounds(currentDisplay);
        try {
          win.setBounds(nextBounds);
          win.setAlwaysOnTop(Boolean(current.fullscreen) || Boolean(current.alwaysOnTop), 'screen-saver');
          if (typeof win.moveTop === 'function') win.moveTop();
        } catch { /* ignore z-order races */ }
      }, 120);
    }
    broadcast('display:state', { fullscreen });
    guardDashboardOverSettings();
  } catch (error) {
    console.warn('调整监控窗口失败：', error.message);
  }
}

function targetDisplayAvailable() {
  const target = store.value.screen.target;
  if (!target || target === 'auto') return false;
  return getDisplays().some((display) => display.id === String(target));
}

function needsSetup() {
  if (!store.value.setup || !store.value.setup.completed) return true;
  return !targetDisplayAvailable();
}

function closeWelcomeWindow() {
  if (welcomeWin && !welcomeWin.isDestroyed()) welcomeWin.close();
}

function createWelcomeWindow() {
  if (welcomeWin && !welcomeWin.isDestroyed()) {
    welcomeWin.show();
    welcomeWin.focus();
    return welcomeWin;
  }
  if (dashboardWin && !dashboardWin.isDestroyed()) dashboardWin.hide();
  const primary = screen.getPrimaryDisplay();
  const width = 920;
  const height = 650;
  const x = primary.workArea.x + Math.round((primary.workArea.width - width) / 2);
  const y = primary.workArea.y + Math.round((primary.workArea.height - height) / 2);
  welcomeWin = new BrowserWindow({
    x,
    y,
    width,
    height,
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#080b13',
    title: 'AURORA 首次设置',
    icon: appIcon(),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  welcomeWin.setMenu(null);
  welcomeWin.loadFile(path.join(ROOT, 'src', 'welcome.html'));
  welcomeWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  welcomeWin.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  welcomeWin.once('ready-to-show', () => {
    welcomeWin.show();
    welcomeWin.focus();
    if (isDev) welcomeWin.webContents.openDevTools({ mode: 'detach' });
  });
  welcomeWin.on('closed', () => {
    welcomeWin = null;
  });
  return welcomeWin;
}

function createDashboardWindow(options = {}) {
  if (dashboardWin && !dashboardWin.isDestroyed()) {
    applyDashboardDisplay({ show: true });
    if (options.onReady) options.onReady();
    return dashboardWin;
  }
  const display = resolveDisplay();
  appliedDisplaySignature = '';
  const initialBounds = store.value.screen.fullscreen ? display.bounds : windowedBounds(display);
  dashboardWin = new BrowserWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#04070d',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    title: 'AURORA 副屏监控',
    icon: appIcon(),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      webSecurity: true
    }
  });
  dashboardWin.setMenu(null);
  dashboardWin.loadFile(path.join(ROOT, 'src', 'dashboard.html'));
  dashboardWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  dashboardWin.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  dashboardWin.once('ready-to-show', () => {
    applyDashboardDisplay({ show: true });
    if (store.value.behavior.startHidden && !options.forceShow) dashboardWin.hide();
    if (options.onReady) options.onReady();
    if (isDev) dashboardWin.webContents.openDevTools({ mode: 'detach' });
  });
  dashboardWin.on('closed', () => {
    dashboardWin = null;
    if (!isQuitting) {
      isQuitting = true;
      app.quit();
    }
  });
  dashboardWin.on('enter-full-screen', () => {
    broadcast('display:state', { fullscreen: true });
  });
  dashboardWin.on('leave-full-screen', () => {
    broadcast('display:state', { fullscreen: false });
  });
  return dashboardWin;
}

function placeSettingsWindow(win) {
  const primary = screen.getPrimaryDisplay();
  const width = Math.min(1720, Math.max(1120, primary.workArea.width - 48));
  const height = Math.min(1080, Math.max(720, primary.workArea.height - 48));
  const x = primary.workArea.x + Math.round((primary.workArea.width - width) / 2);
  const y = primary.workArea.y + Math.round((primary.workArea.height - height) / 2);
  win.setBounds({ x, y, width, height });
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    return settingsWin;
  }
  settingsWin = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    frame: false,
    backgroundColor: '#080b13',
    title: 'AURORA Studio',
    icon: appIcon(),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true
    }
  });
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(ROOT, 'src', 'settings.html'));
  placeSettingsWindow(settingsWin);
  settingsWin.once('ready-to-show', () => {
    settingsWin.show();
    settingsWin.focus();
    guardDashboardOverSettings();
    if (isDev) settingsWin.webContents.openDevTools({ mode: 'detach' });
  });
  settingsWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWin.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  settingsWin.on('closed', () => {
    settingsWin = null;
    restoreDashboardAfterSettings();
  });
  return settingsWin;
}

function toggleDashboardVisible() {
  if (needsSetup()) {
    createWelcomeWindow();
    return;
  }
  const visible = Boolean(dashboardWin && !dashboardWin.isDestroyed() && dashboardWin.isVisible());
  if (visible) {
    dashboardWin.hide();
  } else {
    createDashboardWindow({ forceShow: true });
  }
  rebuildTray();
}

function toggleFullscreen() {
  const config = JSON.parse(JSON.stringify(store.value));
  config.screen.fullscreen = !config.screen.fullscreen;
  persistAndApply(config);
  if (dashboardWin) applyDashboardDisplay({ show: true });
}

function toggleTopmost() {
  const config = JSON.parse(JSON.stringify(store.value));
  config.screen.alwaysOnTop = !config.screen.alwaysOnTop;
  persistAndApply(config);
}

function toggleAutostart() {
  const config = JSON.parse(JSON.stringify(store.value));
  config.behavior.autostart = !config.behavior.autostart;
  persistAndApply(config);
}

function buildTrayMenu() {
  const config = store.value;
  return Menu.buildFromTemplate([
    {
      label: dashboardWin && dashboardWin.isVisible() ? '隐藏监控面板' : '显示监控面板',
      click: toggleDashboardVisible
    },
    { label: '打开设置画布', click: openSettings },
    {
      label: '开机自动启动',
      type: 'checkbox',
      checked: Boolean(config.behavior.autostart),
      click: toggleAutostart
    },
    {
      label: '首次设置 / 更换显示器',
      click: () => {
        const next = JSON.parse(JSON.stringify(store.value));
        next.setup = next.setup || { completed: false, mode: 'default' };
        next.setup.completed = false;
        persistAndApply(next);
        if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
        createWelcomeWindow();
      }
    },
    { type: 'separator' },
    {
      label: '全屏常驻',
      type: 'checkbox',
      checked: Boolean(config.screen.fullscreen),
      click: toggleFullscreen
    },
    {
      label: '窗口置顶',
      type: 'checkbox',
      checked: Boolean(config.screen.alwaysOnTop),
      click: toggleTopmost
    },
    { label: '切换显示器', click: () => { openSettings(); } },
    { type: 'separator' },
    { label: '打开数据目录', click: () => shell.openPath(app.getPath('userData')) },
    { label: '退出 AURORA', click: () => { isQuitting = true; app.quit(); } }
  ]);
}

function rebuildTray() {
  if (!tray) return;
  tray.setContextMenu(buildTrayMenu());
  tray.setToolTip('AURORA 副屏监控 · 实时硬件遥测');
}

function createTray() {
  const icon = appIcon();
  if (icon.isEmpty()) return;
  tray = new Tray(icon.resize({ width: 20, height: 20 }));
  tray.setToolTip('AURORA 副屏监控 · 实时硬件遥测');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', () => openSettings());
  tray.on('double-click', toggleDashboardVisible);
}

function registerShortcuts() {
  const register = (accelerator, handler) => {
    try { globalShortcut.register(accelerator, handler); } catch { /* ignore conflicts */ }
  };
  register('CommandOrControl+Alt+M', openSettings);
  register('CommandOrControl+Alt+F', toggleFullscreen);
  register('CommandOrControl+Alt+T', toggleTopmost);
  register('CommandOrControl+Alt+H', toggleDashboardVisible);
}

function dashboardContextMenu() {
  const template = [
    { label: '打开设置画布', click: openSettings },
    { label: '隐藏监控面板', click: () => { if (dashboardWin) dashboardWin.hide(); } },
    { type: 'separator' },
    {
      label: '全屏常驻',
      type: 'checkbox',
      checked: Boolean(store.value.screen.fullscreen),
      click: toggleFullscreen
    },
    {
      label: '窗口置顶',
      type: 'checkbox',
      checked: Boolean(store.value.screen.alwaysOnTop),
      click: toggleTopmost
    },
    { type: 'separator' },
    { label: '退出 AURORA', click: () => { isQuitting = true; app.quit(); } }
  ];
  Menu.buildFromTemplate(template).popup({ window: dashboardWin });
}


function broadcastExtensions() {
  broadcast('extensions:changed', { extensions: extensionStore ? extensionStore.list() : [] });
}

function customDefinitionsForConfig(config, packs) {
  const used = new Set((config.widgets || [])
    .map((widget) => widget.type)
    .filter((type) => typeof type === 'string' && type.startsWith('custom:')));
  const motionPreset = config.theme && config.theme.motion ? config.theme.motion.preset : '';
  const widgets = [];
  const animations = [];
  for (const pack of packs) {
    for (const widget of pack.widgets || []) {
      if (used.has(widget.type)) widgets.push(widget);
    }
    for (const animation of pack.animations || []) {
      if (animation.id === motionPreset) animations.push(animation);
    }
  }
  return { widgets, animations };
}

function buildCurrentPack() {
  const config = store.value;
  const packs = extensionStore ? extensionStore.list() : [];
  const definitions = customDefinitionsForConfig(config, packs);
  return {
    format: 'aurora-pack',
    version: 1,
    kind: 'bundle',
    id: `layout-${Date.now().toString(36)}`,
    name: `${config.identity?.name || 'AURORA'} 布局`,
    description: 'AURORA 当前布局、主题、动画与所用自定义组件',
    author: '',
    theme: JSON.parse(JSON.stringify(config.theme || {})),
    motion: JSON.parse(JSON.stringify(config.theme?.motion || { preset: 'system', speed: 1, intensity: 1, code: '' })),
    layout: {
      width: 1600,
      height: 900,
      widgets: JSON.parse(JSON.stringify(config.widgets || []))
    },
    behavior: JSON.parse(JSON.stringify(config.behavior || {})),
    widgets: definitions.widgets,
    animations: definitions.animations,
    style: config.theme?.customCss || ''
  };
}

function applyPackConfig(pack) {
  const next = JSON.parse(JSON.stringify(store.value));
  if (pack.theme && typeof pack.theme === 'object') {
    next.theme = { ...next.theme, ...pack.theme };
  }
  if (pack.motion && typeof pack.motion === 'object') {
    next.theme.motion = { ...(next.theme.motion || {}), ...pack.motion };
  }
  if (pack.style || pack.motion?.css || pack.theme?.motion?.css) {
    next.theme.customCss = [next.theme.customCss, pack.style, pack.motion?.css, pack.theme?.motion?.css]
      .filter(Boolean)
      .join('\n');
  }
  if (pack.behavior && typeof pack.behavior === 'object') {
    next.behavior = { ...next.behavior, ...pack.behavior };
  }
  if (pack.layout && Array.isArray(pack.layout.widgets) && pack.layout.widgets.length) {
    next.widgets = pack.layout.widgets;
    next.setup = { ...(next.setup || {}), completed: true, mode: 'custom' };
  }
  return persistAndApply(next);
}

async function importPackFile(file, applyToConfig) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw.format !== 'aurora-pack') {
      if (applyToConfig && raw && (raw.schema || raw.widgets || raw.theme)) {
        const next = persistAndApply(sanitize(raw));
        return { ok: true, config: next, legacy: true, extensions: extensionStore ? extensionStore.list() : [] };
      }
      return { ok: false, error: '不是 AURORA 扩展包' };
    }
    const normalized = normalizePack(raw);
    if (extensionStore.hasExecutableCode(normalized)) {
      const answer = await dialog.showMessageBox(settingsWin || dashboardWin || undefined, {
        type: 'warning',
        title: '扩展包含可执行脚本',
        message: '此扩展包含自定义 JavaScript。',
        detail: '导入后会以 AURORA 渲染进程权限执行，可读取监控数据并调用界面接口。只导入你信任的文件。',
        buttons: ['导入并信任', '取消'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      });
      if (answer.response !== 0) return { ok: false, canceled: true };
    }
    const pack = extensionStore.importFile(file);
    broadcastExtensions();
    let next = null;
    if (applyToConfig) next = applyPackConfig(pack);
    return {
      ok: true,
      pack,
      config: next || store.value,
      activeDisplayId: activeScreenKey(),
      displays: getDisplays(),
      extensions: extensionStore.list()
    };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

function registerIpc() {
  ipcMain.handle('app:bootstrap', () => bootstrapPayload());
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('dashboard:open-settings', () => { openSettings(); return true; });
  ipcMain.handle('dashboard:context-menu', () => { dashboardContextMenu(); return true; });
  ipcMain.handle('dashboard:hide', () => { if (dashboardWin) dashboardWin.hide(); rebuildTray(); return true; });
  ipcMain.handle('dashboard:show', () => { createDashboardWindow({ forceShow: true }); rebuildTray(); return true; });
  ipcMain.handle('dashboard:toggle-fullscreen', () => { toggleFullscreen(); return true; });
  ipcMain.handle('media:control', (_event, action) => ({
    ok: Boolean(mediaSession && mediaSession.control(action))
  }));
  ipcMain.handle('metrics:get', () => {
    if (!collector) return null;
    return { ...collector.buildSnapshot(), media: mediaSession ? mediaSession.getSnapshot() : null };
  });
  ipcMain.handle('displays:list', () => ({ displays: getDisplays(), activeDisplayId: activeScreenKey() }));
  ipcMain.handle('autostart:status', () => getAutostartStatus());

  ipcMain.handle('setup:use-default', (_event, displayId) => {
    const next = store.reset();
    next.screen.target = String(displayId);
    next.screen.fullscreen = true;
    next.setup = { completed: true, mode: 'default' };
    persistAndApply(next);
    const win = createDashboardWindow({ forceShow: true, onReady: closeWelcomeWindow });
    // Fallback for the rare case where ready-to-show arrives late: make sure
    // the welcome window does not disappear before the overlay is visible.
    setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      if (!win.isVisible()) applyDashboardDisplay({ show: true });
      closeWelcomeWindow();
    }, 1600);
    return { ok: true };
  });

  ipcMain.handle('setup:open-settings', (_event, displayId) => {
    const next = JSON.parse(JSON.stringify(store.value));
    next.screen.target = String(displayId);
    next.screen.fullscreen = true;
    next.setup = next.setup || { completed: false, mode: 'default' };
    next.setup.completed = false;
    persistAndApply(next);
    openSettings();
    closeWelcomeWindow();
    return { ok: true };
  });

  ipcMain.handle('setup:restart', () => {
    const next = JSON.parse(JSON.stringify(store.value));
    next.setup = next.setup || { completed: false, mode: 'default' };
    next.setup.completed = false;
    persistAndApply(next);
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
    createWelcomeWindow();
    return { ok: true };
  });

  ipcMain.handle('window:close-welcome', () => { closeWelcomeWindow(); });

  ipcMain.handle('config:save', (_event, config) => {
    const next = persistAndApply(config);
    return { config: next, activeDisplayId: activeScreenKey(), displays: getDisplays() };
  });

  ipcMain.handle('config:reset', () => {
    const next = persistAndApply(store.reset());
    return { config: next, activeDisplayId: activeScreenKey(), displays: getDisplays() };
  });

  ipcMain.handle('config:export', async () => {
    const result = await dialog.showSaveDialog(settingsWin || undefined, {
      title: '导出 AURORA 布局 / 扩展',
      defaultPath: path.join(app.getPath('documents'), `aurora-layout-${new Date().toISOString().slice(0, 10)}.aurora.json`),
      filters: [{ name: 'AURORA 扩展包', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return { ok: false };
    try {
      const pack = buildCurrentPack();
      fs.writeFileSync(result.filePath, JSON.stringify(pack, null, 2), 'utf8');
      return { ok: true, path: result.filePath, pack };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  ipcMain.handle('config:import', async () => {
    const result = await dialog.showOpenDialog(settingsWin || undefined, {
      title: '导入 AURORA 布局 / 主题 / 扩展',
      properties: ['openFile'],
      filters: [{ name: 'AURORA 扩展包', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false };
    return importPackFile(result.filePaths[0], true);
  });

  ipcMain.handle('extensions:list', () => ({ ok: true, extensions: extensionStore ? extensionStore.list() : [] }));

  ipcMain.handle('extensions:import', async () => {
    const result = await dialog.showOpenDialog(settingsWin || undefined, {
      title: '导入 AURORA 扩展包',
      properties: ['openFile'],
      filters: [{ name: 'AURORA 扩展包', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false };
    return importPackFile(result.filePaths[0], false);
  });

  ipcMain.handle('extensions:remove', (_event, id) => {
    if (!extensionStore) return { ok: false, error: '扩展系统未初始化' };
    const removed = extensionStore.remove(id);
    if (removed) broadcastExtensions();
    return { ok: removed, extensions: extensionStore.list() };
  });

  ipcMain.handle('extensions:open-folder', async () => {
    if (!extensionStore) return { ok: false };
    const error = await shell.openPath(extensionStore.dir);
    return { ok: !error, error: error || null };
  });

  ipcMain.handle('extensions:open-examples', async () => {
    const error = await shell.openPath(path.join(ROOT, 'extensions', 'examples'));
    return { ok: !error, error: error || null };
  });

  ipcMain.handle('background:pick', async () => {
    const result = await dialog.showOpenDialog(settingsWin || undefined, {
      title: '选择背景图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'] }]
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false };
    try {
      const copied = store.copyBackground(result.filePaths[0]);
      return { ok: true, url: pathToFileURL(copied).href, path: copied };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  ipcMain.handle('window:minimize', () => { if (settingsWin) settingsWin.minimize(); });
  ipcMain.handle('window:maximize', () => {
    if (!settingsWin) return false;
    if (settingsWin.isMaximized()) settingsWin.unmaximize();
    else settingsWin.maximize();
    return settingsWin.isMaximized();
  });
  ipcMain.handle('window:close-settings', () => {
    // Safety net: if settings is the last window, create the dashboard before
    // closing it so window-all-closed cannot terminate the app.
    if (store.value.setup && store.value.setup.completed && (!dashboardWin || dashboardWin.isDestroyed())) {
      createDashboardWindow({ forceShow: true });
    }
    if (settingsWin) settingsWin.close();
  });
  ipcMain.handle('app:quit', () => { isQuitting = true; app.quit(); });
  ipcMain.handle('app:open-userdata', () => shell.openPath(app.getPath('userData')));
  ipcMain.handle('system:patch', () => collector ? collector.getSystemSummary() : {});
}

function watchDisplays() {
  const changed = () => {
    broadcast('displays:changed', { displays: getDisplays(), activeDisplayId: activeScreenKey() });
    applyDashboardDisplay();
    if (settingsWin && !settingsWin.isDestroyed()) {
      if (!screen.getAllDisplays().some((d) => settingsWin.getBounds().x < d.bounds.x + d.bounds.width && settingsWin.getBounds().x + settingsWin.getBounds().width > d.bounds.x)) {
        placeSettingsWindow(settingsWin);
      }
    }
  };
  screen.on('display-added', changed);
  screen.on('display-removed', changed);
  screen.on('display-metrics-changed', changed);
}

function boot() {
  store = new ConfigStore(app.getPath('userData'));
  extensionStore = new ExtensionStore(path.join(app.getPath('userData'), 'extensions'));
  collector = new Collector({ intervalMs: store.value.behavior.refreshMs });
  collector.on('data', (snapshot) => broadcast('metrics:data', {
    ...snapshot,
    media: mediaSession ? mediaSession.getSnapshot() : null
  }));
  collector.start();
  mediaSession = new MediaSession({ coverDir: path.join(app.getPath('userData'), 'media') });
  mediaSession.on('data', (media) => broadcast('media:data', media));
  mediaSession.start();
  applyAutostart(store.value);
  registerIpc();
  watchDisplays();
  if (needsSetup()) createWelcomeWindow();
  else createDashboardWindow();
  createTray();
  registerShortcuts();
  if (process.argv.includes('--settings') && !needsSetup()) {
    setTimeout(() => openSettings(), 700);
  }
}

app.whenReady().then(boot).catch((error) => {
  console.error('应用启动失败：', error);
  dialog.showErrorBox('AURORA 启动失败', String(error && error.stack || error));
  app.quit();
});

app.on('second-instance', () => {
  if (welcomeWin && !welcomeWin.isDestroyed()) {
    welcomeWin.show();
    welcomeWin.focus();
    return;
  }
  if (needsSetup()) {
    createWelcomeWindow();
    return;
  }
  openSettings();
  if (dashboardWin) dashboardWin.showInactive();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
  if (collector) collector.stop();
  if (mediaSession) mediaSession.stop();
  globalShortcut.unregisterAll();
});

app.on('will-quit', () => {
  if (collector) collector.stop();
  if (mediaSession) mediaSession.stop();
});
