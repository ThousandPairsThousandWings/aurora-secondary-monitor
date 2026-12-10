/* Browser-only preview shim. Never activates inside Electron. */
(() => {
  if (window.monitor) return;
  if (!new URLSearchParams(location.search).has('preview')) return;

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const listeners = { metrics: new Set(), config: new Set(), displays: new Set(), displayState: new Set() };
  let config = null;
  let metricsTick = 0;
  const noMedia = new URLSearchParams(location.search).has('nomedia');
  let phase = 0;
  let mockPlaying = true;

  const displays = [
    {
      id: 'primary-1', label: '内置显示器', bounds: { x: 0, y: 0, width: 1707, height: 1067 },
      workArea: { x: 0, y: 0, width: 1707, height: 1019 }, size: { width: 1707, height: 1067 },
      scaleFactor: 1.5, rotation: 0, internal: true, primary: true, index: 0
    },
    {
      id: 'secondary-2', label: 'AURORA 副屏', bounds: { x: 1707, y: 0, width: 1920, height: 1080 },
      workArea: { x: 1707, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 },
      scaleFactor: 1, rotation: 0, internal: false, primary: false, index: 1
    }
  ];

  function defaults() {
    const stored = localStorage.getItem('aurora-preview-config');
    if (stored) {
      try { return JSON.parse(stored); } catch { /* ignore */ }
    }
    return fetch('../config/defaults.json').then((response) => response.json()).then((data) => {
      const next = clone(data);
      next.screen.fullscreen = false;
      next.screen.alwaysOnTop = false;
      if (!next.setup) next.setup = { completed: false, mode: 'default' };
      const page = location.pathname.split('/').pop();
      if (page === 'settings.html' || page === 'dashboard.html') {
        next.setup = { completed: true, mode: 'custom' };
      }
      return next;
    });
  }

  function makeMetrics() {
    phase += 0.11;
    metricsTick += 1;
    const wave = (base, amp, speed = 1) => base + Math.sin(phase * speed + base) * amp + Math.random() * amp * 0.25;
    const cpu = wave(26, 20, 1.3);
    const gpu = wave(34, 26, 0.9);
    const mem = 48 + Math.sin(phase * 0.23) * 5;
    const rx = Math.max(1200, 7.8e6 + Math.sin(phase * 0.8) * 6e6 + Math.random() * 1.2e6);
    const tx = Math.max(600, 8.4e5 + Math.sin(phase * 0.52) * 6e5 + Math.random() * 2e5);
    const read = Math.max(0, 8.2e7 + Math.sin(phase) * 7e7);
    const write = Math.max(0, 2.8e7 + Math.cos(phase * 1.2) * 2.5e7);
    const volumes = [
      { mount: 'C:', label: 'C: 系统', total: 1024 ** 4, free: 512 ** 4, used: 512 ** 4, usage: 51.2 },
      { mount: 'D:', label: 'D: 资料', total: 2 * 1024 ** 4, free: 0.82 * 1024 ** 4, used: 1.18 * 1024 ** 4, usage: 59 },
      { mount: 'E:', label: 'E: 仓库', total: 4 * 1024 ** 4, free: 3.1 * 1024 ** 4, used: 0.9 * 1024 ** 4, usage: 22.5 }
    ];
    return {
      seq: metricsTick,
      ts: Date.now(),
      sensorTs: Date.now(),
      ready: true,
      host: 'DESKTOP-AURORA',
      osName: 'Windows 11',
      cpu: {
        name: 'AMD Ryzen 9 7950X 16-Core Processor',
        usage: Math.min(100, cpu),
        perCore: Array.from({ length: 16 }, (_, i) => Math.max(1, Math.min(100, wave(30, 34, 0.7 + i * 0.06)))),
        threads: 32,
        frequencyMHz: 4700 + Math.sin(phase) * 320,
        temp: 62 + Math.sin(phase) * 5
      },
      mem: {
        total: 32 * 1024 ** 3,
        used: (32 * mem / 100) * 1024 ** 3,
        free: (32 * (100 - mem) / 100) * 1024 ** 3,
        usage: mem
      },
      gpu: {
        name: 'NVIDIA GeForce RTX 4080 SUPER',
        usage: Math.min(100, gpu),
        memUsedMiB: 5300 + Math.sin(phase) * 900,
        memTotalMiB: 16384,
        memUsage: 35,
        temp: 58 + Math.sin(phase * 0.6) * 7,
        fan: 42,
        power: 190 + Math.sin(phase) * 50,
        clockMHz: 2520,
        source: 'nvidia-smi'
      },
      net: {
        rx, tx, name: 'MediaTek Wi-Fi 6E MT7922', ip: '192.168.31.88', mac: '',
        connected: true, adapters: []
      },
      disk: { read, write, available: true },
      temp: { cpu: 64 + Math.sin(phase) * 4, gpu: 59 + Math.cos(phase) * 5, available: true },
      volumes,
      uptime: 138732,
      bootTime: Date.now() - 138732 * 1000,
      sensorError: null,
      sensorAvailable: { gpu: true, thermal: true, network: true, disk: true },
      media: noMedia ? {
        available: true, active: false, title: '', artist: '', album: '',
        status: 'Stopped', position: 0, duration: 0, source: '', coverUrl: null,
        error: null, updatedAt: Date.now()
      } : {
        available: true,
        active: true,
        title: 'Midnight Drive',
        artist: 'Nova Sound',
        album: 'Neon Skyline',
        status: mockPlaying ? 'Playing' : 'Paused',
        position: 46 + (Date.now() / 1000) % 168,
        duration: 214,
        source: 'Spotify',
        coverUrl: 'assets/wallpapers/thumbs/neon-horizon.jpg',
        error: null,
        updatedAt: Date.now()
      }
    };
  }

  window.monitor = {
    platform: 'win32',
    async bootstrap() {
      config = config || await defaults();
      return {
        config: clone(config), displays, activeDisplayId: 'secondary-2',
        defaults: await fetch('../config/defaults.json').then((r) => r.json()),
        system: {
          hostname: 'DESKTOP-AURORA', cpuModel: 'AMD Ryzen 9 7950X 16-Core Processor',
          logicalCores: 32, totalMem: 32 * 1024 ** 3, osName: 'Windows 11', gpuNames: ['NVIDIA GeForce RTX 4080 SUPER']
        },
        version: '1.0.0', isPackaged: false, extensions: [],
        hotkeys: { settings: 'Ctrl+Alt+M', fullscreen: 'Ctrl+Alt+F', topmost: 'Ctrl+Alt+T', hide: 'Ctrl+Alt+H' }
      };
    },
    async getMetrics() { return makeMetrics(); },
    async controlMedia(action) {
      if (noMedia) return { ok: false };
      if (action === 'playpause') mockPlaying = !mockPlaying;
      return { ok: ['playpause', 'next', 'previous'].includes(action) };
    },
    async getDisplays() { return { displays, activeDisplayId: 'secondary-2' }; },
    async getAutostartStatus() {
      const enabled = Boolean(config && config.behavior && config.behavior.autostart);
      return { enabled, registered: enabled, mode: 'startup-folder', shortcut: enabled, login: false, path: 'AuroraMonitor.exe' };
    },
    async getSystem() { return {}; },
    async useDefaultSetup(displayId) {
      config = await defaults();
      config = clone(config);
      config.screen.target = String(displayId);
      config.setup = { completed: true, mode: 'default' };
      localStorage.setItem('aurora-preview-config', JSON.stringify(config));
      location.href = '/src/dashboard.html?preview=1';
      return { ok: true };
    },
    async openSetupSettings(displayId) {
      config = config || await defaults();
      config = clone(config);
      config.screen.target = String(displayId);
      config.setup = config.setup || { completed: false, mode: 'default' };
      config.setup.completed = false;
      localStorage.setItem('aurora-preview-config', JSON.stringify(config));
      location.href = '/src/settings.html?preview=1';
      return { ok: true };
    },
    async restartSetup() { return { ok: true }; },
    async closeWelcome() {},
    async saveConfig(next) {
      config = clone(next);
      localStorage.setItem('aurora-preview-config', JSON.stringify(config));
      setTimeout(() => listeners.config.forEach((fn) => fn({ config: clone(config), activeDisplayId: 'secondary-2' })), 30);
      return { config: clone(config), activeDisplayId: 'secondary-2', displays };
    },
    async resetConfig() {
      config = await defaults();
      localStorage.removeItem('aurora-preview-config');
      return { config: clone(config), activeDisplayId: 'secondary-2', displays };
    },
    async exportConfig() { return { ok: true }; },
    async importConfig() { return { ok: false }; },
    async getExtensions() { return { ok: true, extensions: [] }; },
    async importExtension() { return { ok: false, error: '浏览器预览不支持安装扩展' }; },
    async removeExtension() { return { ok: false, extensions: [] }; },
    async openExtensions() {},
    async openExtensionExamples() {},
    onExtensions() { return () => {}; },
    async pickBackground() { return { ok: false }; },
    async openSettings() {},
    async contextMenu() {},
    async hideDashboard() {},
    async showDashboard() {},
    async toggleFullscreen() {},
    async minimize() {},
    async maximize() {},
    async closeSettings() {},
    async quit() {},
    async openUserData() {},
    onMetrics(fn) { listeners.metrics.add(fn); return () => listeners.metrics.delete(fn); },
    onMedia(fn) { return () => {}; },
    onConfig(fn) { listeners.config.add(fn); return () => listeners.config.delete(fn); },
    onDisplays(fn) { listeners.displays.add(fn); return () => listeners.displays.delete(fn); },
    onDisplayState(fn) { listeners.displayState.add(fn); return () => listeners.displayState.delete(fn); }
  };

  setInterval(() => {
    const data = makeMetrics();
    listeners.metrics.forEach((fn) => fn(data));
  }, 1000);
})();
