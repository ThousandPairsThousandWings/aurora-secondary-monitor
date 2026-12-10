import { applyTheme, mountScene, setParallax } from './background.js';
import { icon } from './icons.js';
import { createWidget } from './widgets.js';
import { fmtRate, clamp } from './format.js';
import { setExtensionPacks, applyMotion } from './extensions.js';

const DESIGN_W = 1600;
const DESIGN_H = 900;

const state = {
  config: null,
  displays: [],
  activeDisplayId: null,
  metrics: null,
  widgets: new Map(),
  lastAlertKey: '',
  lastAlertAt: 0,
  dataAt: 0,
  bootAt: Date.now(),
  controlsTimer: null,
  idleTimer: null,
  lastPointerMove: 0,
  styleSignature: '',
  hasRendered: false,
};

const el = {
  sceneRoot: document.getElementById('scene-root'),
  stage: document.getElementById('stage'),
  artboard: document.getElementById('artboard'),
  artboardShell: document.getElementById('artboard-shell'),
  widgets: document.getElementById('widgets'),
  controls: document.getElementById('hot-controls'),
  toasts: document.getElementById('toasts'),
  splash: document.getElementById('splash')
};

for (const node of document.querySelectorAll('[data-icon]')) {
  node.innerHTML = icon(node.dataset.icon);
}

function fitArtboard() {
  const scale = Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H);
  el.artboardShell.style.width = `${DESIGN_W * scale}px`;
  el.artboardShell.style.height = `${DESIGN_H * scale}px`;
  el.artboard.style.transform = `scale(${scale})`;
  el.artboard.style.setProperty('--scale', String(scale));
  document.documentElement.style.setProperty('--stage-scale', String(scale));
}

function mountBackground() {
  if (!el.sceneRoot.querySelector('.scene')) {
    mountScene(el.sceneRoot, state.config, state.activeDisplayId);
  }
  applyTheme(el.sceneRoot, state.config, state.activeDisplayId);
  applyTheme(document.documentElement, state.config, state.activeDisplayId);
  applyMotion(el.sceneRoot, state.config);
  document.body.classList.toggle('is-windowed', !state.config.screen.fullscreen);
}

function createWidgetInstance(widget) {
  const api = createWidget(widget, state.config);
  if (!api) return null;
  const wrapper = document.createElement('div');
  wrapper.className = 'widget-slot';
  wrapper.dataset.widgetId = widget.id;
  wrapper.style.left = `${widget.x}px`;
  wrapper.style.top = `${widget.y}px`;
  wrapper.style.width = `${widget.w}px`;
  wrapper.style.height = `${widget.h}px`;
  wrapper.style.zIndex = String(10 + state.config.widgets.findIndex((item) => item.id === widget.id));
  wrapper.appendChild(api.el);
  api.wrapper = wrapper;
  api.el.dataset.label = widget.label || '';
  api.el.dataset.accent = widget.accent || '';
  return api;
}

function rebuildWidgets() {
  el.widgets.innerHTML = '';
  state.widgets.clear();
  const enabled = state.config.widgets.filter((widget) => widget.enabled);
  enabled.forEach((widget, index) => {
    const api = createWidgetInstance(widget);
    if (!api) return;
    api.wrapper.style.setProperty('--enter-delay', `${Math.min(index * 45, 480)}ms`);
    if (!state.hasRendered) api.wrapper.classList.add('is-entering');
    api.wrapper.classList.add('is-entering');
    el.widgets.appendChild(api.wrapper);
    state.widgets.set(widget.id, api);
    if (api.setBounds) api.setBounds(widget.w, widget.h);
    if (state.metrics) api.update(state.metrics, state.config);
    if (!state.hasRendered) setTimeout(() => api.wrapper.classList.remove('is-entering'), 900 + index * 45);
  });
  state.hasRendered = true;
}

function syncWidgets() {
  const enabled = state.config.widgets.filter((w) => w.enabled);
  const existingIds = new Set(state.widgets.keys());
  const wantedIds = new Set(enabled.map((w) => w.id));
  let structureChanged = false;
  for (const id of existingIds) {
    if (!wantedIds.has(id)) structureChanged = true;
  }
  for (const widget of enabled) {
    const api = state.widgets.get(widget.id);
    if (!api || api.type !== widget.type) {
      structureChanged = true;
      break;
    }
    if (api.el.dataset.label !== widget.label || api.el.dataset.accent !== (widget.accent || '')) {
      structureChanged = true;
      break;
    }
  }
  if (structureChanged) {
    rebuildWidgets();
    return;
  }
  for (const widget of enabled) {
    const api = state.widgets.get(widget.id);
    if (!api) continue;
    api.wrapper.style.left = `${widget.x}px`;
    api.wrapper.style.top = `${widget.y}px`;
    api.wrapper.style.width = `${widget.w}px`;
    api.wrapper.style.height = `${widget.h}px`;
    api.wrapper.style.zIndex = String(10 + state.config.widgets.findIndex((item) => item.id === widget.id));
    if (api.setBounds) api.setBounds(widget.w, widget.h);
    if (state.metrics) api.update(state.metrics, state.config);
  }
}

function applyConfig(config, activeDisplayId) {
  state.config = config;
  if (activeDisplayId) state.activeDisplayId = activeDisplayId;
  mountBackground();
  fitArtboard();
  const signature = JSON.stringify({
    theme: config.theme,
    behavior: config.behavior,
    identity: config.identity,
    widgets: config.widgets.map(({ id, type, label, accent, enabled }) => ({ id, type, label, accent, enabled }))
  });
  const needsRebuild = !state.widgets.size || signature !== state.styleSignature;
  state.styleSignature = signature;
  if (needsRebuild) rebuildWidgets();
  else syncWidgets();
  el.controls.classList.toggle('is-disabled', !config.behavior.showControls);
  document.body.classList.toggle('alerts-off', !config.behavior.alerts);
}

function updateMetrics(metrics) {
  if (!metrics) return;
  state.metrics = metrics;
  state.dataAt = Date.now();
  for (const api of state.widgets.values()) {
    try { api.update(metrics, state.config); } catch (error) { console.warn('组件更新失败', api.type, error); }
  }
  evaluateAlerts(metrics);
  hideSplash();
}

function updateMedia(media) {
  if (!state.metrics) state.metrics = { media };
  else state.metrics.media = media;
  for (const api of state.widgets.values()) {
    if (api.type === 'music') {
      try { api.update(state.metrics, state.config); } catch (error) { console.warn('音乐组件更新失败', error); }
    }
  }
}

function hideSplash() {
  if (el.splash.classList.contains('is-hidden')) return;
  el.splash.classList.add('is-hidden');
  setTimeout(() => { el.splash.style.display = 'none'; }, 800);
}

function alertList(metrics) {
  if (!state.config || !state.config.behavior.alerts) return [];
  const t = state.config.behavior.thresholds;
  const list = [];
  if (metrics.cpu.usage >= t.cpu) list.push({ key: 'cpu', label: 'CPU 占用偏高', value: `${Math.round(metrics.cpu.usage)}%`, tone: 'warn' });
  if (metrics.gpu.usage !== null && metrics.gpu.usage >= t.gpu) list.push({ key: 'gpu', label: 'GPU 负载偏高', value: `${Math.round(metrics.gpu.usage)}%`, tone: 'warn' });
  if (metrics.mem.usage >= t.memory) list.push({ key: 'mem', label: '内存占用偏高', value: `${Math.round(metrics.mem.usage)}%`, tone: 'warn' });
  if ((metrics.temp.cpu ?? 0) >= t.temp) list.push({ key: 'cpu-temp', label: 'CPU 温度偏高', value: `${Math.round(metrics.temp.cpu)}°C`, tone: 'hot' });
  if ((metrics.temp.gpu ?? 0) >= t.temp) list.push({ key: 'gpu-temp', label: 'GPU 温度偏高', value: `${Math.round(metrics.temp.gpu)}°C`, tone: 'hot' });
  return list;
}

function evaluateAlerts(metrics) {
  if (!state.config || state.config.behavior.toast === false) return;
  const list = alertList(metrics);
  const key = list.map((item) => item.key).sort().join(',');
  const now = Date.now();
  if (key && key !== state.lastAlertKey && (now - state.lastAlertAt > 12000 || !state.lastAlertKey)) {
    const first = list[0];
    showToast(first.label, `${first.value} · 已超过设定阈值，建议检查散热与后台进程`, first.tone);
    state.lastAlertAt = now;
  }
  state.lastAlertKey = key;
}

function showToast(title, body, tone = 'warn') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${tone}`;
  toast.innerHTML = `
    <span class="toast-icon">${icon(tone === 'hot' ? 'thermal' : 'bolt')}</span>
    <span class="toast-copy"><b>${title}</b><span>${body}</span></span>
    <button type="button" aria-label="关闭">${icon('close')}</button>`;
  el.toasts.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('is-in'));
  const remove = () => {
    toast.classList.remove('is-in');
    setTimeout(() => toast.remove(), 350);
  };
  toast.querySelector('button').addEventListener('click', remove);
  setTimeout(remove, 6500);
}

function tick() {
  for (const api of state.widgets.values()) {
    if (typeof api.tick === 'function') api.tick();
  }
}

function showControls() {
  if (!state.config || !state.config.behavior.showControls) return;
  const now = Date.now();
  if (now - state.lastPointerMove < 280 && el.controls.classList.contains('is-visible')) return;
  state.lastPointerMove = now;
  el.controls.classList.add('is-visible');
  document.body.classList.remove('is-idle');
  clearTimeout(state.controlsTimer);
  clearTimeout(state.idleTimer);
  state.controlsTimer = setTimeout(() => el.controls.classList.remove('is-visible'), 2800);
  state.idleTimer = setTimeout(() => {
    if (state.config.screen.autoHideCursor) document.body.classList.add('is-idle');
  }, 4200);
}

function setupInteractions() {
  window.addEventListener('resize', fitArtboard);
  document.addEventListener('pointermove', (event) => {
    const x = (event.clientX / window.innerWidth - 0.5) * 2;
    const y = (event.clientY / window.innerHeight - 0.5) * 2;
    setParallax(el.sceneRoot.querySelector('.scene'), x, y);
    const card = event.target.closest && event.target.closest('.widget');
    if (card) {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${((event.clientX - rect.left) / rect.width) * 100}%`);
      card.style.setProperty('--my', `${((event.clientY - rect.top) / rect.height) * 100}%`);
    }
    showControls();
  }, { passive: true });
  document.addEventListener('pointerleave', () => {
    el.controls.classList.remove('is-visible');
    if (state.config?.screen.autoHideCursor) document.body.classList.add('is-idle');
  });
  el.controls.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'settings') await window.monitor.openSettings();
    if (action === 'fullscreen') await window.monitor.toggleFullscreen();
    if (action === 'hide') {
      document.body.classList.add('is-hiding');
      setTimeout(() => {
        window.monitor.hideDashboard();
        document.body.classList.remove('is-hiding');
      }, 260);
    }
  });
  document.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    window.monitor.contextMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      el.controls.classList.remove('is-visible');
      document.body.classList.remove('is-idle');
    }
  });
  window.monitor.onDisplayState((payload) => {
    if (!state.config) return;
    state.config.screen.fullscreen = Boolean(payload.fullscreen);
    document.body.classList.toggle('is-windowed', !payload.fullscreen);
    fitArtboard();
  });
}

async function boot() {
  fitArtboard();
  setupInteractions();
  try {
    const boot = await window.monitor.bootstrap();
    state.displays = boot.displays || [];
    state.activeDisplayId = boot.activeDisplayId;
    setExtensionPacks(boot.extensions || []);
    state.config = boot.config;
    applyConfig(boot.config, boot.activeDisplayId);
    const metrics = await window.monitor.getMetrics();
    if (metrics) updateMetrics(metrics);
  } catch (error) {
    console.error('初始化失败', error);
    hideSplash();
  }

  if (window.monitor.onExtensions) {
    window.monitor.onExtensions(({ extensions }) => {
      setExtensionPacks(extensions || []);
      if (state.config) applyConfig(state.config, state.activeDisplayId);
    });
  }
  window.monitor.onConfig(({ config, activeDisplayId }) => {
    applyConfig(config, activeDisplayId);
  });
  window.monitor.onDisplays(({ displays, activeDisplayId }) => {
    state.displays = displays || [];
    state.activeDisplayId = activeDisplayId;
    if (state.config) mountBackground();
  });
  window.monitor.onMetrics(updateMetrics);
  if (window.monitor.onMedia) window.monitor.onMedia(updateMedia);

  setInterval(tick, 1000);
  setInterval(() => {
    if (!state.metrics) {
      hideSplash();
    }
  }, 4500);
  setTimeout(showControls, 900);
  tick();
}

boot();
