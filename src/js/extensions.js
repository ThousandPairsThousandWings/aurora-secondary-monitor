import { escapeHtml, fmtBytes, fmtClock, fmtDate, fmtDuration, fmtRate, fmtTemp } from './format.js';

const BUILTIN_MOTIONS = [
  { id: 'system', name: '系统默认', description: '保留 AURORA 默认的环境流动与组件入场' },
  { id: 'calm', name: '静谧', description: '更慢、更轻的光影流动' },
  { id: 'lively', name: '活跃', description: '更明显的光影和扫光节奏' },
  { id: 'still', name: '静止', description: '关闭所有环境动画，保留数据刷新' },
  { id: 'custom', name: '自定义代码', description: '使用下方自定义 CSS / JavaScript' }
];

const registry = {
  packs: [],
  widgets: new Map(),
  animations: new Map(),
  loaded: false
};

const motionLoops = new WeakMap();
let themeStyle = null;

function safeText(value, limit = 200000) {
  return typeof value === 'string' ? value.slice(0, limit) : '';
}

function safeId(value) {
  return String(value || '').replace(/[^a-z0-9._-]/gi, '-').slice(0, 80);
}

function injectCss(id, css) {
  const attr = `data-aurora-ext-${safeId(id)}`;
  let node = document.querySelector(`style[${attr}]`);
  if (!css) {
    if (node) node.remove();
    return;
  }
  if (!node) {
    node = document.createElement('style');
    node.setAttribute(attr, '1');
    document.head.appendChild(node);
  }
  node.textContent = css;
}

function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '');
  const num = parseInt(value.length === 3 ? value.split('').map((c) => c + c).join('') : value, 16);
  if (!Number.isFinite(num)) return [102, 227, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function applyAccent(el, accent) {
  const [r, g, b] = hexToRgb(accent);
  el.style.setProperty('--a', accent);
  el.style.setProperty('--a-rgb', `${r}, ${g}, ${b}`);
  el.style.setProperty('--a-soft', `rgba(${r}, ${g}, ${b}, 0.18)`);
  el.style.setProperty('--a-fade', `rgba(${r}, ${g}, ${b}, 0.34)`);
  el.style.setProperty('--a-ghost', `rgba(${r}, ${g}, ${b}, 0.07)`);
}

export function setExtensionPacks(packs) {
  registry.packs = Array.isArray(packs) ? packs.filter((pack) => pack && pack.format === 'aurora-pack') : [];
  registry.widgets.clear();
  registry.animations.clear();
  const widgetCss = [];
  const animationCss = [];
  for (const pack of registry.packs) {
    for (const widget of pack.widgets || []) {
      if (!widget || !String(widget.type || '').startsWith('custom:')) continue;
      registry.widgets.set(widget.type, widget);
      if (widget.css) widgetCss.push(`/* ${pack.id} / ${widget.type} */\n${widget.css}`);
    }
    for (const animation of pack.animations || []) {
      if (!animation || !animation.id) continue;
      registry.animations.set(animation.id, animation);
      if (animation.css) animationCss.push(`/* ${pack.id} / ${animation.id} */\n${animation.css}`);
    }
    if (pack.style) widgetCss.push(`/* ${pack.id} / style */\n${pack.style}`);
  }
  injectCss('widgets', widgetCss.join('\n'));
  injectCss('animations', animationCss.join('\n'));
  registry.loaded = true;
  return registry.packs;
}

export function extensionPacks() {
  return registry.packs;
}

export function extensionWidgetTypes() {
  return [...registry.widgets.values()].map((widget) => ({
    type: widget.type,
    name: widget.name || widget.type,
    en: widget.en || 'CUSTOM WIDGET',
    icon: widget.icon || 'grid',
    width: widget.width || 320,
    height: widget.height || 180,
    accent: widget.accent || 'accent',
    description: widget.description || '扩展小组件',
    defaultProps: widget.defaultProps || {},
    custom: true
  }));
}

export function customWidgetDef(type) {
  return registry.widgets.get(type) || null;
}

export function motionChoices() {
  return [
    ...BUILTIN_MOTIONS,
    ...[...registry.animations.values()].map((animation) => ({
      id: animation.id,
      name: animation.name || animation.id,
      description: animation.description || '扩展动画'
    }))
  ];
}

export function extensionAnimation(id) {
  return registry.animations.get(id) || null;
}

function contextFor(el, widget, config, accent) {
  const ctx = {
    el,
    root: el,
    widget,
    config,
    accent,
    data: null,
    media: null,
    width: Number(widget.w) || el.clientWidth || 320,
    height: Number(widget.h) || el.clientHeight || 180,
    qs: (selector) => el.querySelector(selector),
    qsa: (selector) => [...el.querySelectorAll(selector)],
    setText(selector, value) {
      const node = el.querySelector(selector);
      if (node) node.textContent = value == null ? '' : String(value);
    },
    setHtml(selector, value) {
      const node = selector ? el.querySelector(selector) : el;
      if (node) node.innerHTML = value == null ? '' : String(value);
    },
    addClass(name) { if (name) el.classList.add(name); },
    removeClass(name) { if (name) el.classList.remove(name); },
    escape: escapeHtml,
    fmt: { fmtBytes, fmtRate, fmtTemp, fmtDuration, fmtClock, fmtDate }
  };
  return ctx;
}

function placeholder(def, type) {
  const el = document.createElement('div');
  el.className = 'widget widget-custom widget-custom-missing';
  el.dataset.type = type || 'custom:unknown';
  el.innerHTML = `<div class="custom-widget-error"><b>${escapeHtml(def?.name || '扩展组件')}</b><span>扩展未安装或已被移除</span></div>`;
  return {
    el,
    type: type || 'custom:unknown',
    update() {},
    setBounds() {},
    destroy() {}
  };
}

export function createCustomWidget(widget, config, options = {}) {
  const def = customWidgetDef(widget.type);
  if (!def) return placeholder(def, widget.type);
  const accent = widget.accent
    || (def.accent === 'accent2' ? config.theme.accent2 : config.theme.accent)
    || '#66e3ff';
  const el = document.createElement('div');
  el.className = `widget widget-custom${options.preview ? ' is-preview' : ''}`;
  el.dataset.widgetId = widget.id;
  el.dataset.type = widget.type;
  el.dataset.customType = widget.type;
  applyAccent(el, accent);
  el.innerHTML = `<div class="custom-widget-body">${safeText(def.html) || `<div class="custom-widget-empty"><b>${escapeHtml(def.name)}</b><span>自定义组件</span></div>`}</div>`;
  const ctx = contextFor(el, widget, config, accent);
  let instance = null;
  let failed = false;
  if (def.script) {
    try {
      // Trusted extension code only; see the import warning in the main process.
      const factory = new Function('ctx', def.script);
      const result = factory(ctx);
      instance = typeof result === 'function' ? { mount: result } : (result || {});
      if (typeof instance.mount === 'function') instance.mount(ctx);
    } catch (error) {
      failed = true;
      console.warn(`扩展组件 ${widget.type} 脚本失败`, error);
      el.classList.add('is-extension-error');
      el.insertAdjacentHTML('beforeend', `<div class="custom-widget-error">脚本错误：${escapeHtml(error.message)}</div>`);
    }
  }
  const api = {
    el,
    type: widget.type,
    update(metrics, currentConfig) {
      ctx.data = metrics;
      ctx.media = metrics ? metrics.media : null;
      ctx.config = currentConfig || config;
      if (!failed && instance && typeof instance.update === 'function') {
        try { instance.update(ctx); } catch (error) { console.warn(`扩展组件 ${widget.type} 更新失败`, error); }
      }
    },
    setBounds(width, height) {
      ctx.width = width;
      ctx.height = height;
      if (!failed && instance && typeof instance.setBounds === 'function') {
        try { instance.setBounds(ctx); } catch (error) { console.warn(`扩展组件 ${widget.type} 尺寸失败`, error); }
      }
    },
    destroy() {
      if (instance && typeof instance.destroy === 'function') {
        try { instance.destroy(ctx); } catch { /* ignore */ }
      }
    }
  };
  api.update(null, config);
  return api;
}

function customCssNode() {
  if (!themeStyle) {
    themeStyle = document.createElement('style');
    themeStyle.setAttribute('data-aurora-theme-style', '1');
    document.head.appendChild(themeStyle);
  }
  return themeStyle;
}

function stopMotion(root) {
  const active = motionLoops.get(root);
  if (active) {
    active.cancelled = true;
    if (active.frame) cancelAnimationFrame(active.frame);
    motionLoops.delete(root);
  }
}

function startMotion(root, config, code) {
  stopMotion(root);
  if (!code) return;
  const ctx = {
    root,
    scene: root.querySelector ? root.querySelector('.scene') : null,
    theme: config.theme || {},
    config,
    time: 0,
    delta: 0,
    t: 0,
    setVar(name, value) { if (root.style) root.style.setProperty(name, String(value)); },
    addClass(name) { if (root.classList && name) root.classList.add(name); },
    removeClass(name) { if (root.classList && name) root.classList.remove(name); },
    query: (selector) => (root.querySelector ? root.querySelector(selector) : null),
    queryAll: (selector) => (root.querySelectorAll ? [...root.querySelectorAll(selector)] : [])
  };
  let fn;
  try {
    fn = new Function('ctx', code);
  } catch (error) {
    console.warn('自定义动画编译失败', error);
    return;
  }
  const state = { cancelled: false, frame: 0, last: performance.now() };
  motionLoops.set(root, state);
  const tick = (now) => {
    if (state.cancelled) return;
    const delta = Math.max(0, now - state.last);
    state.last = now;
    ctx.delta = delta;
    ctx.time += delta;
    ctx.t = ctx.time / 1000;
    try { fn(ctx); } catch (error) { console.warn('自定义动画执行失败', error); state.cancelled = true; return; }
    state.frame = requestAnimationFrame(tick);
  };
  state.frame = requestAnimationFrame(tick);
}

export function applyMotion(root, config) {
  if (!root || !root.style) return;
  const theme = config.theme || {};
  const motion = theme.motion || {};
  const preset = String(motion.preset || 'system');
  const animation = extensionAnimation(preset);
  const code = safeText(motion.code) || (!BUILTIN_MOTIONS.some((item) => item.id === preset) ? safeText(animation?.code) : '');
  root.dataset.motion = preset;
  root.style.setProperty('--motion-speed', String(Number(motion.speed) || 1));
  root.style.setProperty('--motion-intensity', String(Number(motion.intensity) || 1));
  customCssNode().textContent = safeText(theme.customCss) + (animation?.css ? `\n${animation.css}` : '');
  if (theme.animations === false || preset === 'still') {
    stopMotion(root);
    return;
  }
  startMotion(root, config, code);
}

export function applyExtensionTheme(root, config) {
  applyMotion(root, config);
}
