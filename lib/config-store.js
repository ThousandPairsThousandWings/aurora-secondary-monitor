'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = require('../config/defaults.json');
const WIDGET_TYPES = new Set([
  'header', 'cpu', 'gpu', 'music', 'memory', 'thermal', 'network', 'disk', 'storage', 'uptime'
]);

const clamp = (n, min, max, fallback) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
};

const clone = (value) => JSON.parse(JSON.stringify(value));
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const HEX = /^#[0-9a-fA-F]{6}$/;

function deepMerge(base, patch) {
  if (!isObject(patch)) return clone(base);
  const out = clone(base);
  for (const [key, value] of Object.entries(patch)) {
    if (isObject(value) && isObject(out[key])) out[key] = deepMerge(out[key], value);
    else out[key] = clone(value);
  }
  return out;
}

function sanitizeWidget(raw, index) {
  if (!isObject(raw)) return null;
  const isCustom = /^custom:[a-z0-9][a-z0-9._-]{0,63}$/i.test(String(raw.type || ''));
  if (!isCustom && !WIDGET_TYPES.has(raw.type)) return null;
  const id = String(raw.id || `w-${raw.type}-${Date.now()}-${index}`).slice(0, 80);
  const w = Math.round(clamp(raw.w, 160, 1600, 320));
  const h = Math.round(clamp(raw.h, 100, 900, 220));
  let props = {};
  if (isCustom && isObject(raw.props)) {
    try {
      const text = JSON.stringify(raw.props);
      if (text.length <= 8192) props = JSON.parse(text);
    } catch { props = {}; }
  }
  return {
    id,
    type: raw.type,
    label: String(raw.label || '').slice(0, 40),
    x: Math.round(clamp(raw.x, 0, Math.max(0, 1600 - w), 56)),
    y: Math.round(clamp(raw.y, 0, Math.max(0, 900 - h), 56)),
    w,
    h,
    enabled: raw.enabled !== false,
    accent: typeof raw.accent === 'string' && HEX.test(raw.accent) ? raw.accent : null,
    props
  };
}

function sanitize(input) {
  const merged = deepMerge(DEFAULTS, isObject(input) ? input : {});
  const out = {
    schema: 6,
    setup: {
      completed: Boolean(merged.setup && merged.setup.completed),
      mode: merged.setup && merged.setup.mode === 'custom' ? 'custom' : 'default'
    },
    identity: {
      name: String(merged.identity.name || DEFAULTS.identity.name).slice(0, 40),
      shortName: String(merged.identity.shortName || 'AURORA').slice(0, 16)
    },
    theme: {
      preset: 'custom',
      accent: HEX.test(merged.theme.accent) ? merged.theme.accent : DEFAULTS.theme.accent,
      accent2: HEX.test(merged.theme.accent2) ? merged.theme.accent2 : DEFAULTS.theme.accent2,
      customBg: typeof merged.theme.customBg === 'string' && merged.theme.customBg.length < 2000
        ? merged.theme.customBg : 'builtin:sunflower-field',
      bgDim: clamp(merged.theme.bgDim, 0, 0.9, DEFAULTS.theme.bgDim),
      bgBlur: clamp(merged.theme.bgBlur, 0, 40, 0),
      glassOpacity: clamp(merged.theme.glassOpacity, 0.04, 0.7, DEFAULTS.theme.glassOpacity),
      glassBlur: clamp(merged.theme.glassBlur, 0, 60, DEFAULTS.theme.glassBlur),
      border: clamp(merged.theme.border, 0, 1, DEFAULTS.theme.border),
      radius: clamp(merged.theme.radius, 8, 44, DEFAULTS.theme.radius),
      light: clamp(merged.theme.light, 0, 2, DEFAULTS.theme.light),
      noise: clamp(merged.theme.noise, 0, 0.15, DEFAULTS.theme.noise),
      fontScale: clamp(merged.theme.fontScale, 0.8, 1.3, 1),
      animations: merged.theme.animations !== false,
      specular: merged.theme.specular !== false,
      customCss: typeof merged.theme.customCss === 'string'
        ? merged.theme.customCss.slice(0, 20000) : '',
      motion: {
        preset: typeof merged.theme.motion?.preset === 'string'
          ? merged.theme.motion.preset.slice(0, 80) : 'system',
        speed: clamp(merged.theme.motion?.speed, 0.25, 2.5, 1),
        intensity: clamp(merged.theme.motion?.intensity, 0, 2, 1),
        code: typeof merged.theme.motion?.code === 'string'
          ? merged.theme.motion.code.slice(0, 20000) : ''
      }
    },
    layout: {
      width: 1600,
      height: 900,
      snap: [0, 4, 8, 16, 24].includes(merged.layout.snap) ? merged.layout.snap : 8,
      showGrid: !!merged.layout.showGrid,
      safeArea: merged.layout.safeArea !== false
    },
    screen: {
      target: typeof merged.screen.target === 'string' ? merged.screen.target : 'auto',
      fullscreen: merged.screen.fullscreen !== false,
      alwaysOnTop: merged.screen.alwaysOnTop !== false,
      width: Math.round(clamp(merged.screen.width, 800, 5120, 1280)),
      height: Math.round(clamp(merged.screen.height, 500, 2880, 800)),
      autoHideCursor: merged.screen.autoHideCursor !== false,
      backgrounds: {}
    },
    behavior: {
      refreshMs: Math.round(clamp(merged.behavior.refreshMs, 500, 5000, 1000)),
      autostart: !!merged.behavior.autostart,
      startHidden: !!merged.behavior.startHidden,
      alerts: merged.behavior.alerts !== false,
      toast: merged.behavior.toast !== false,
      showControls: merged.behavior.showControls !== false,
      thresholds: {
        cpu: Math.round(clamp(merged.behavior.thresholds.cpu, 40, 100, 85)),
        gpu: Math.round(clamp(merged.behavior.thresholds.gpu, 40, 100, 90)),
        memory: Math.round(clamp(merged.behavior.thresholds.memory, 40, 100, 90)),
        temp: Math.round(clamp(merged.behavior.thresholds.temp, 40, 110, 85))
      }
    },
    widgets: []
  };

  const bgs = isObject(merged.screen.backgrounds) ? merged.screen.backgrounds : {};
  for (const [id, bg] of Object.entries(bgs)) {
    if (!isObject(bg) || !/^\d+$/.test(id)) continue;
    const customBg = typeof bg.customBg === 'string' && bg.customBg.length < 2000 ? bg.customBg : null;
    out.screen.backgrounds[id] = {
      preset: bg.preset !== 'inherit' && customBg ? 'custom' : 'inherit',
      customBg: customBg || null,
      bgDim: clamp(bg.bgDim, 0, 0.9, out.theme.bgDim)
    };
  }

  const seen = new Set();
  const widgets = [];
  for (const [index, raw] of (Array.isArray(merged.widgets) ? merged.widgets : []).entries()) {
    const widget = sanitizeWidget(raw, index);
    if (!widget) continue;
    let id = widget.id;
    let n = 2;
    while (seen.has(id)) id = `${widget.id}-${n++}`;
    seen.add(id);
    widget.id = id;
    widgets.push(widget);
  }
  out.widgets = widgets.length ? widgets : clone(DEFAULTS.widgets);
  return out;
}

function upgradeLayout(config) {
  if (config.widgets.some((widget) => widget.type === 'music')) {
    config.schema = 3;
    return config;
  }
  const header = config.widgets.find((widget) => widget.type === 'header');
  if (!header || header.y > 100 || header.w < 1100) {
    config.schema = 3;
    return config;
  }
  header.x = 56;
  header.y = 40;
  header.w = 900;
  header.h = 100;
  const music = {
    id: 'w-music',
    type: 'music',
    label: '正在播放',
    x: 972,
    y: 40,
    w: 572,
    h: 100,
    enabled: true,
    accent: null
  };
  const gpuIndex = config.widgets.findIndex((widget) => widget.type === 'gpu');
  config.widgets.splice(gpuIndex >= 0 ? gpuIndex + 1 : config.widgets.length, 0, music);
  config.schema = 3;
  return config;
}

function upgradeBackground(config) {
  config.theme.preset = 'custom';
  config.theme.customBg = 'builtin:sunflower-field';
  config.theme.bgDim = 0.12;
  config.theme.bgBlur = 0;
  config.screen.backgrounds = {};
  config.schema = 4;
  return config;
}

function upgradeStaticWallpapers(config) {
  config.theme.preset = 'custom';
  if (!config.theme.customBg) config.theme.customBg = 'builtin:sunflower-field';
  for (const [id, background] of Object.entries(config.screen.backgrounds || {})) {
    if (background.preset !== 'inherit' && !background.customBg) {
      config.screen.backgrounds[id] = {
        preset: 'inherit',
        customBg: null,
        bgDim: background.bgDim
      };
    } else if (background.preset !== 'inherit') {
      background.preset = 'custom';
    }
  }
  config.schema = 6;
  return config;
}

function upgradeSetup(config) {
  const defaults = DEFAULTS.widgets || [];
  const widgets = config.widgets || [];
  const defaultLayout = widgets.length === defaults.length && widgets.every((widget, index) => {
    const source = defaults[index];
    return source
      && widget.type === source.type
      && widget.x === source.x
      && widget.y === source.y
      && widget.w === source.w
      && widget.h === source.h
      && widget.enabled === source.enabled;
  });
  config.setup = { completed: false, mode: defaultLayout ? 'default' : 'custom' };
  config.schema = 5;
  return config;
}

class ConfigStore {
  constructor(userDataDir) {
    this.dir = userDataDir;
    this.file = path.join(userDataDir, 'config.json');
    this.assetsDir = path.join(userDataDir, 'backgrounds');
    fs.mkdirSync(this.assetsDir, { recursive: true });
    this.value = this.load();
    if (this.migrated) {
      try { this.save(); } catch { /* ignore migration save failure */ }
    }
  }

  load() {
    try {
      if (fs.existsSync(this.file)) {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        let config = sanitize(raw);
        const version = Number(raw.schema || 0);
        if (version < 6) {
          this.migrated = true;
          if (version < 3) config = upgradeLayout(config);
          if (version < 4) config = upgradeBackground(config);
          if (version < 5) config = upgradeSetup(config);
          return upgradeStaticWallpapers(config);
        }
        return config;
      }
    } catch (error) {
      try {
        const backup = `${this.file}.broken-${Date.now()}`;
        fs.copyFileSync(this.file, backup);
      } catch { /* ignore */ }
      console.warn('配置文件读取失败，已使用默认配置：', error.message);
    }
    return sanitize({});
  }

  set(next) {
    this.value = sanitize(next);
    this.save();
    return this.value;
  }

  patch(patch) {
    return this.set(deepMerge(this.value, patch));
  }

  reset() {
    return this.set({});
  }

  save() {
    const tmp = `${this.file}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(this.value, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  copyBackground(sourcePath) {
    const ext = (path.extname(sourcePath) || '.png').toLowerCase().slice(0, 8);
    const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'].includes(ext) ? ext : '.png';
    const name = `bg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${safeExt}`;
    const dest = path.join(this.assetsDir, name);
    fs.copyFileSync(sourcePath, dest);
    return dest;
  }
}

module.exports = {
  ConfigStore,
  DEFAULTS,
  sanitize,
  deepMerge,
  clone
};
