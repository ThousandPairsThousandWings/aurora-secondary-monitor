'use strict';

const fs = require('fs');
const path = require('path');

const FORMAT = 'aurora-pack';
const PACK_VERSION = 1;
const KINDS = new Set(['layout', 'theme', 'animation', 'widget', 'bundle']);
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,79}$/i;
const TYPE_RE = /^custom:[a-z0-9][a-z0-9._-]{0,63}$/i;
const MAX_FILE = 2 * 1024 * 1024;
const MAX_CODE = 65536;
const MAX_MARKUP = 200000;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, limit) => (typeof value === 'string' ? value.slice(0, limit) : '');

function cleanId(raw, fallback) {
  const id = String(raw || '').trim();
  if (ID_RE.test(id)) return id;
  return fallback;
}

function cleanWidget(raw, index) {
  if (!isObject(raw)) return null;
  const type = String(raw.type || '').trim();
  if (!TYPE_RE.test(type)) return null;
  const width = Number(raw.width ?? raw.w);
  const height = Number(raw.height ?? raw.h);
  return {
    type,
    name: text(raw.name || raw.title || `自定义组件 ${index + 1}`, 60) || `自定义组件 ${index + 1}`,
    en: text(raw.en || raw.subtitle || 'CUSTOM WIDGET', 40) || 'CUSTOM WIDGET',
    description: text(raw.description, 300),
    icon: text(raw.icon, 30) || 'grid',
    width: Number.isFinite(width) ? Math.max(160, Math.min(1600, Math.round(width))) : 320,
    height: Number.isFinite(height) ? Math.max(100, Math.min(900, Math.round(height))) : 180,
    accent: text(raw.accent, 30) || 'accent',
    html: text(raw.html || raw.markup, MAX_MARKUP),
    css: text(raw.css, MAX_MARKUP),
    script: text(raw.script || raw.code, MAX_CODE),
    defaultProps: isObject(raw.defaultProps) ? raw.defaultProps : {}
  };
}

function cleanAnimation(raw, index) {
  if (!isObject(raw)) return null;
  const id = cleanId(raw.id, `anim-${index + 1}`);
  if (!ID_RE.test(id)) return null;
  return {
    id,
    name: text(raw.name || raw.title || id, 60) || id,
    description: text(raw.description, 300),
    css: text(raw.css, MAX_MARKUP),
    code: text(raw.code || raw.script, MAX_CODE)
  };
}

function normalizePack(raw) {
  if (!isObject(raw)) throw new Error('扩展文件不是有效的 JSON 对象');
  if (raw.format !== FORMAT) {
    throw new Error('不是 AURORA 扩展包：缺少 format="aurora-pack"');
  }
  const kind = KINDS.has(raw.kind) ? raw.kind : 'bundle';
  const id = cleanId(raw.id, `pack-${Date.now().toString(36)}`);
  if (!id) throw new Error('扩展包 id 不合法');
  const widgets = (Array.isArray(raw.widgets) ? raw.widgets : [])
    .map(cleanWidget)
    .filter(Boolean);
  const animations = (Array.isArray(raw.animations) ? raw.animations : [])
    .map(cleanAnimation)
    .filter(Boolean);
  const layout = isObject(raw.layout) ? {
    width: Number(raw.layout.width) || 1600,
    height: Number(raw.layout.height) || 900,
    widgets: Array.isArray(raw.layout.widgets) ? raw.layout.widgets : []
  } : null;
  const theme = isObject(raw.theme) ? raw.theme : null;
  const motion = isObject(raw.motion) ? raw.motion : null;
  const behavior = isObject(raw.behavior) ? raw.behavior : null;
  const style = text(raw.style || raw.customCss, 20000);
  const pack = {
    format: FORMAT,
    version: PACK_VERSION,
    kind,
    id,
    name: text(raw.name || raw.title || id, 80) || id,
    description: text(raw.description, 500),
    author: text(raw.author, 80),
    license: text(raw.license, 80),
    theme,
    motion,
    layout,
    behavior,
    widgets,
    animations,
    style
  };
  if (JSON.stringify(pack).length > MAX_FILE) throw new Error('扩展包超过 2 MB 限制');
  return pack;
}

class ExtensionStore {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  fileFor(id) {
    return path.join(this.dir, `${id}.aurora.json`);
  }

  list() {
    const packs = [];
    let files = [];
    try {
      files = fs.readdirSync(this.dir).filter((name) => name.endsWith('.aurora.json'));
    } catch {
      return packs;
    }
    for (const name of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8'));
        packs.push(normalizePack(raw));
      } catch (error) {
        console.warn('跳过无效扩展包', name, error.message);
      }
    }
    packs.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    return packs;
  }

  importFile(file) {
    const stat = fs.statSync(file);
    if (stat.size > MAX_FILE) throw new Error('扩展包超过 2 MB 限制');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const pack = normalizePack(raw);
    fs.writeFileSync(this.fileFor(pack.id), JSON.stringify(pack, null, 2), 'utf8');
    return pack;
  }

  remove(id) {
    if (!ID_RE.test(String(id || ''))) return false;
    const file = this.fileFor(id);
    if (!fs.existsSync(file)) return false;
    fs.unlinkSync(file);
    return true;
  }

  hasExecutableCode(pack) {
    return Boolean(
      (pack.widgets || []).some((widget) => widget.script)
      || (pack.animations || []).some((animation) => animation.code)
      || (pack.motion && pack.motion.code)
      || (pack.theme && pack.theme.motion && pack.theme.motion.code)
    );
  }
}

module.exports = { ExtensionStore, normalizePack, FORMAT, PACK_VERSION };
