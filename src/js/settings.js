import { applyTheme, mountScene, resolveBackground } from './background.js';
import { WALLPAPERS, builtinWallpaperRef, resolveWallpaperRef, wallpaperById, wallpaperThumbUrl } from './wallpapers.js';
import { allWidgetTypes, metaFor, createWidget, accentFor, refreshWidgetAccent } from './widgets.js';
import { setExtensionPacks, extensionPacks, motionChoices, applyMotion } from './extensions.js';
import { icon } from './icons.js';
import { clamp, escapeHtml, fmtBytes } from './format.js';

const DESIGN_W = 1600;
const DESIGN_H = 900;

const state = {
  config: null,
  defaults: null,
  displays: [],
  activeDisplayId: null,
  autostartStatus: null,
  system: {},
  version: '1.0.0',
  tab: 'canvas',
  selectedId: null,
  widgets: new Map(),
  metrics: null,
  scale: 1,
  saveTimer: null,
  saving: false,
  dirty: false,
  rev: 0,
  ignoreUntil: 0,
  drag: null,
  wallpaperTarget: 'global',
  wallpaperDisplayId: null,
  history: [],
  redo: [],
  extensions: []
};

const el = {
  version: document.getElementById('studio-version'),
  saveState: document.getElementById('save-state'),
  tabs: document.getElementById('studio-tabs'),
  toolbarDisplayLabel: document.getElementById('toolbar-display-label'),
  toolbarDisplay: document.getElementById('toolbar-display'),
  btnGrid: document.getElementById('btn-grid'),
  btnSnap: document.getElementById('btn-snap'),
  zoomLabel: document.getElementById('zoom-label'),
  canvasViewport: document.getElementById('canvas-viewport'),
  artboardShell: document.getElementById('artboard-shell'),
  artboard: document.getElementById('artboard'),
  previewScene: document.getElementById('preview-scene'),
  previewWidgets: document.getElementById('preview-widgets'),
  gridOverlay: document.getElementById('grid-overlay'),
  safeArea: document.getElementById('safe-area'),
  canvasScreenName: document.getElementById('canvas-screen-name'),
  inspector: document.getElementById('inspector'),
  libraryModal: document.getElementById('library-modal'),
  libraryGrid: document.getElementById('library-grid'),
  wallpaperModal: document.getElementById('wallpaper-modal'),
  wallpaperGrid: document.getElementById('wallpaper-grid'),
  wallpaperUpload: document.getElementById('wallpaper-upload'),
  wallpaperGlobal: document.getElementById('wallpaper-global'),
  wallpaperClear: document.getElementById('wallpaper-clear'),
  setupGate: document.getElementById('setup-gate'),
  setupGateDisplay: document.getElementById('setup-gate-display'),
  setupGateDefault: document.getElementById('setup-gate-default'),
  setupGateNew: document.getElementById('setup-gate-new'),
  setupGateSwitch: document.getElementById('setup-gate-switch'),
  toast: document.getElementById('studio-toast')
};

const qs = (selector, root = document) => root.querySelector(selector);
const qsa = (selector, root = document) => [...root.querySelectorAll(selector)];
const clone = (value) => JSON.parse(JSON.stringify(value));
const attr = (value) => escapeHtml(String(value ?? ''));

for (const node of qsa('[data-icon]')) node.innerHTML = icon(node.dataset.icon);

/* ------------------------------------------------------------------ */
/* Utility                                                             */
/* ------------------------------------------------------------------ */

function getPath(object, path) {
  return String(path).split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), object);
}

function setPath(object, path, value) {
  const parts = String(path).split('.');
  let cursor = object;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (cursor[key] === null || typeof cursor[key] !== 'object') {
      cursor[key] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    }
    cursor = cursor[key];
  }
  cursor[parts[parts.length - 1]] = value;
}

function previewDisplay() {
  if (!state.displays.length) return null;
  const explicit = state.config.screen.target !== 'auto'
    ? state.displays.find((d) => String(d.id) === String(state.config.screen.target))
    : null;
  return explicit
    || state.displays.find((d) => String(d.id) === String(state.activeDisplayId))
    || state.displays.find((d) => d.primary)
    || state.displays[0];
}

function displayIdForPreview() {
  const display = previewDisplay();
  return display ? String(display.id) : null;
}

function selectedWidget() {
  return state.config.widgets.find((widget) => widget.id === state.selectedId) || null;
}

function widgetIndex(id) {
  return state.config.widgets.findIndex((widget) => widget.id === id);
}

function formatFieldValue(value, format) {
  if (format === 'percent') {
    const pct = Number(value) <= 1 ? Number(value) * 100 : Number(value);
    return `${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%`;
  }
  if (format === 'px') return `${Math.round(Number(value))} px`;
  if (format === 'deg') return `${Math.round(Number(value))}°`;
  if (format === 'seconds') return `${(Number(value) / 1000).toFixed(1)} 秒`;
  if (format === 'hex') return String(value).toUpperCase();
  if (format === 'scale') return `${Number(value).toFixed(2)}×`;
  return String(value);
}

function toast(message, tone = 'info') {
  el.toast.className = `studio-toast is-visible toast-${tone}`;
  el.toast.innerHTML = `<span>${icon(tone === 'error' ? 'info' : 'check')}</span>${escapeHtml(message)}`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    el.toast.classList.remove('is-visible');
  }, 2600);
}

function setSaveState(kind, text) {
  el.saveState.className = `save-state is-${kind}`;
  el.saveState.querySelector('span').textContent = text;
}

function pushHistory() {
  if (!state.config) return;
  state.history.push(clone(state.config));
  if (state.history.length > 30) state.history.shift();
  state.redo = [];
}

function undo() {
  if (!state.history.length) {
    toast('没有可撤销的操作', 'info');
    return;
  }
  state.redo.push(clone(state.config));
  state.config = state.history.pop();
  if (!state.config.widgets.some((w) => w.id === state.selectedId)) state.selectedId = null;
  renderAll();
  scheduleSave();
}

function redo() {
  if (!state.redo.length) return;
  state.history.push(clone(state.config));
  state.config = state.redo.pop();
  renderAll();
  scheduleSave();
}

/* ------------------------------------------------------------------ */
/* Save                                                                */
/* ------------------------------------------------------------------ */

function scheduleSave() {
  if (!state.config) return;
  state.rev += 1;
  setSaveState('pending', '待保存');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveNow, 320);
}

async function saveNow() {
  if (!state.config) return;
  if (state.saving) {
    state.dirty = true;
    return;
  }
  clearTimeout(state.saveTimer);
  state.saveTimer = null;
  const revision = state.rev;
  const payload = clone(state.config);
  state.saving = true;
  state.ignoreUntil = Date.now() + 1800;
  setSaveState('saving', '同步中…');
  try {
    const result = await window.monitor.saveConfig(payload);
    if (result && result.config) {
      if (result.activeDisplayId) state.activeDisplayId = result.activeDisplayId;
      if (result.displays) state.displays = result.displays;
      if (revision === state.rev) {
        state.config = result.config;
        state.dirty = false;
      } else {
        state.dirty = true;
      }
      syncToolbar();
      setSaveState('saved', '已同步');
    }
  } catch (error) {
    console.error(error);
    setSaveState('error', '保存失败');
    toast('保存设置失败，请重试', 'error');
  } finally {
    state.saving = false;
    if (state.dirty || state.rev !== revision) {
      state.dirty = false;
      scheduleSave();
    }
  }
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function refreshTheme() {
  if (!state.config) return;
  const displayId = displayIdForPreview();
  applyTheme(document.documentElement, state.config, displayId);
  applyTheme(el.artboard, state.config, displayId);
  if (!el.previewScene.querySelector('.scene')) {
    mountScene(el.previewScene, state.config, displayId);
  } else {
    applyTheme(el.previewScene, state.config, displayId);
    const scene = el.previewScene.querySelector('.scene');
    if (scene) {
      const resolved = resolveBackground(state.config, displayId);
      scene.dataset.preset = resolved.preset;
      applyTheme(scene, state.config, displayId);
    }
  }
  applyMotion(el.previewScene, state.config);
  for (const [id, api] of state.widgets) {
    const widget = state.config.widgets.find((w) => w.id === id);
    if (widget) refreshWidgetAccent(api.el, widget, state.config);
  }
}

function fitCanvas() {
  const rect = el.canvasViewport.getBoundingClientRect();
  const pad = 48;
  const availableW = Math.max(320, rect.width - pad * 2);
  const availableH = Math.max(220, rect.height - pad * 2);
  const scale = clamp(Math.min(availableW / DESIGN_W, availableH / DESIGN_H), 0.2, 1);
  state.scale = scale;
  el.artboardShell.style.width = `${DESIGN_W * scale}px`;
  el.artboardShell.style.height = `${DESIGN_H * scale}px`;
  el.artboard.style.transform = `scale(${scale})`;
  el.artboard.style.setProperty('--edit-scale', String(scale));
  el.zoomLabel.textContent = `${Math.round(scale * 100)}%`;
}

function renderTabs() {
  qsa('.studio-tab', el.tabs).forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === state.tab));
}

function syncToolbar() {
  const display = previewDisplay();
  if (display) {
    const role = display.primary ? '主屏' : '副屏';
    el.toolbarDisplayLabel.textContent = `${role} · ${display.bounds.width} × ${display.bounds.height}`;
    el.canvasScreenName.textContent = `${display.primary ? '主屏' : '副屏'}画布`;
  } else {
    el.toolbarDisplayLabel.textContent = '未检测到显示器';
  }
  el.btnGrid.classList.toggle('is-active', Boolean(state.config.layout.showGrid));
  el.btnSnap.classList.toggle('is-active', Number(state.config.layout.snap) > 0);
  el.toolbarDisplay.classList.toggle('is-secondary', Boolean(display && !display.primary));
}

function renderOverlays() {
  el.gridOverlay.hidden = !state.config.layout.showGrid;
  el.safeArea.hidden = state.config.layout.safeArea === false;
  el.gridOverlay.style.setProperty('--grid-size', `${Math.max(8, Math.round((state.config.layout.snap || 8) * 4))}px`);
}

function editWidgetElement(widget, index) {
  const api = createWidget(widget, state.config, { preview: true });
  if (!api) return null;
  const wrapper = document.createElement('div');
  wrapper.className = 'edit-widget';
  wrapper.dataset.id = widget.id;
  wrapper.style.left = `${widget.x}px`;
  wrapper.style.top = `${widget.y}px`;
  wrapper.style.width = `${widget.w}px`;
  wrapper.style.height = `${widget.h}px`;
  wrapper.style.zIndex = String(20 + index);
  wrapper.classList.toggle('is-hidden-widget', !widget.enabled);
  if (widget.id === state.selectedId) wrapper.classList.add('is-selected');
  wrapper.appendChild(api.el);

  const tag = document.createElement('span');
  tag.className = 'edit-tag';
  tag.innerHTML = `${icon(metaFor(widget.type).icon)}<em>${escapeHtml(widget.label || metaFor(widget.type).name)}</em>${widget.enabled ? '' : '<i>已隐藏</i>'}`;
  wrapper.appendChild(tag);

  const dirs = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  for (const dir of dirs) {
    const handle = document.createElement('span');
    handle.className = `edit-handle handle-${dir}`;
    handle.dataset.dir = dir;
    wrapper.appendChild(handle);
  }
  api.wrapper = wrapper;
  return api;
}

function rebuildPreviewWidgets() {
  el.previewWidgets.innerHTML = '';
  state.widgets.clear();
  state.config.widgets.forEach((widget, index) => {
    const api = editWidgetElement(widget, index);
    if (!api) return;
    el.previewWidgets.appendChild(api.wrapper);
    state.widgets.set(widget.id, api);
    if (state.metrics) api.update(state.metrics, state.config);
    if (api.setBounds) api.setBounds(widget.w, widget.h);
  });
}

function syncGeometry() {
  for (const widget of state.config.widgets) {
    const api = state.widgets.get(widget.id);
    if (!api) continue;
    api.wrapper.style.left = `${widget.x}px`;
    api.wrapper.style.top = `${widget.y}px`;
    api.wrapper.style.width = `${widget.w}px`;
    api.wrapper.style.height = `${widget.h}px`;
    api.wrapper.style.zIndex = String(20 + widgetIndex(widget.id));
    if (api.setBounds) api.setBounds(widget.w, widget.h);
    api.wrapper.classList.toggle('is-hidden-widget', !widget.enabled);
  }
}

function applySelection() {
  qsa('.edit-widget', el.previewWidgets).forEach((node) => {
    node.classList.toggle('is-selected', node.dataset.id === state.selectedId);
  });
}

function renderCanvas(rebuild = true) {
  if (!state.config) return;
  refreshTheme();
  renderOverlays();
  if (rebuild) rebuildPreviewWidgets();
  else syncGeometry();
  applySelection();
  syncToolbar();
  requestAnimationFrame(fitCanvas);
}

function updateMetrics(metrics) {
  if (!metrics) return;
  state.metrics = metrics;
  for (const api of state.widgets.values()) {
    try { api.update(metrics, state.config); } catch (error) { console.warn(error); }
  }
}

function updateMedia(media) {
  if (!state.metrics) state.metrics = { media };
  else state.metrics.media = media;
  for (const api of state.widgets.values()) {
    if (api.type === 'music') {
      try { api.update(state.metrics, state.config); } catch (error) { console.warn(error); }
    }
  }
}

function tick() {
  for (const api of state.widgets.values()) {
    if (typeof api.tick === 'function') api.tick();
  }
}

function renderAll() {
  if (!state.config) return;
  renderTabs();
  renderCanvas(true);
  renderInspector();
  syncToolbar();
}

/* ------------------------------------------------------------------ */
/* Inspector helpers                                                   */
/* ------------------------------------------------------------------ */

function switchMarkup(path, checked) {
  return `<button type="button" class="switch ${checked ? 'is-on' : ''}" role="switch" aria-checked="${checked}" data-toggle="${path}"><i></i></button>`;
}

function toggleRow(path, title, note, checked) {
  return `
    <div class="toggle-row">
      <div class="toggle-copy"><b>${title}</b>${note ? `<span>${note}</span>` : ''}</div>
      ${switchMarkup(path, checked)}
    </div>`;
}

function rangeRow({ path, label, value, min, max, step = 1, format = '', note = '' }) {
  return `
    <div class="range-field">
      <div class="range-head">
        <span>${label}</span>
        <output data-output="${path}" data-format="${format}">${formatFieldValue(value, format)}</output>
      </div>
      <input type="range" data-path="${path}" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${label}">
      ${note ? `<p class="range-note">${note}</p>` : ''}
    </div>`;
}

function colorRow(path, label, value) {
  return `
    <label class="color-row">
      <input type="color" data-path="${path}" value="${value}" aria-label="${label}">
      <span class="color-name">${label}</span>
      <code data-output="${path}" data-format="hex">${String(value).toUpperCase()}</code>
    </label>`;
}

function section(title, body, extra = '') {
  return `<section class="panel-section"><div class="section-head"><h3>${title}</h3>${extra}</div>${body}</section>`;
}

function panelHead(eyebrow, title, description) {
  return `
    <div class="panel-head">
      <span class="panel-eyebrow">${eyebrow}</span>
      <h2>${title}</h2>
      ${description ? `<p>${description}</p>` : ''}
    </div>`;
}

function layerListMarkup() {
  const rows = state.config.widgets.slice().reverse().map((widget) => {
    const meta = metaFor(widget.type);
    return `
      <div class="layer-row ${widget.id === state.selectedId ? 'is-active' : ''} ${widget.enabled ? '' : 'is-off'}" data-action="select-widget" data-id="${widget.id}">
        <span class="layer-ico">${icon(meta.icon)}</span>
        <span class="layer-name">${escapeHtml(widget.label || meta.name)}<em>${meta.en}</em></span>
        <button type="button" class="layer-eye" data-action="toggle-visible" data-id="${widget.id}" title="${widget.enabled ? '隐藏组件' : '显示组件'}">${icon(widget.enabled ? 'eye' : 'eyeOff')}</button>
      </div>`;
  }).join('');
  return `<div class="layer-list">${rows || '<div class="empty-note">画布上还没有组件</div>'}</div>`;
}

/* ------------------------------------------------------------------ */
/* Inspector: canvas                                                   */
/* ------------------------------------------------------------------ */

function canvasInspector() {
  const widget = selectedWidget();
  if (widget) return selectedWidgetInspector(widget);
  const snapOptions = [0, 4, 8, 16, 24].map((value) => `
    <button type="button" class="segment ${Number(state.config.layout.snap) === value ? 'is-active' : ''}" data-action="set-snap" data-value="${value}">${value === 0 ? '关闭' : value}</button>`).join('');
  return `
    <div class="panel-scroll">
      ${panelHead('ARTBOARD', '画布设置', '拖动、缩放和排列组件，打造只属于你的副屏仪表。')}
      ${section('布局辅助', `
        <div class="field-block">
          <div class="field-label"><span>吸附步长</span><em>像素</em></div>
          <div class="segment-row">${snapOptions}</div>
        </div>
        ${toggleRow('layout.showGrid', '显示网格', '辅助对齐，不会出现在监控画面中', state.config.layout.showGrid)}
        ${toggleRow('layout.safeArea', '安全区域', '显示 48px 画布内边距参考线', state.config.layout.safeArea !== false)}
      `)}
      ${section('组件图层', layerListMarkup(), `<button type="button" class="mini-link" data-action="open-library">${icon('plus')}添加</button>`)}
      <div class="panel-actions">
        <button type="button" class="wide-btn" data-action="open-library">${icon('plus')}添加组件</button>
        <button type="button" class="wide-btn subtle" data-action="reset-layout">${icon('reset')}重置布局</button>
      </div>
      <div class="panel-footnote">${icon('info')}画布尺寸固定为 1600 × 900，输出时会等比适配显示器。</div>
    </div>`;
}

function selectedWidgetInspector(widget) {
  const meta = metaFor(widget.type);
  const resolvedAccent = accentFor(widget.type, state.config, widget);
  return `
    <div class="panel-scroll">
      <button type="button" class="back-link" data-action="deselect">${icon('grid')}返回画布设置</button>
      <div class="selected-head">
        <span class="selected-ico" style="--chip:${resolvedAccent}">${icon(meta.icon)}</span>
        <div class="selected-copy">
          <span class="panel-eyebrow">${meta.en}</span>
          <h2>${escapeHtml(widget.label || meta.name)}</h2>
          <p>${widget.w} × ${widget.h} px</p>
        </div>
        <button type="button" class="icon-btn" data-action="delete-widget" data-id="${widget.id}" title="删除组件">${icon('trash')}</button>
      </div>
      ${section('组件内容', `
        ${widget.type === 'header'
          ? `<label class="field-block">
              <span class="field-label"><span>品牌标识</span><em>最多 16 字符</em></span>
              <input class="text-input" type="text" maxlength="16" value="${attr(state.config.identity.shortName)}" data-path="identity.shortName">
            </label>
            <p class="hint-text">状态总览顶部显示的品牌名称，例如 AURORA。</p>`
          : `<label class="field-block">
              <span class="field-label"><span>组件标题</span><em>${meta.name}</em></span>
              <input class="text-input" type="text" maxlength="40" value="${attr(widget.label || meta.name)}" data-widget-field="label" data-id="${widget.id}">
            </label>`}
        <div class="field-block">
          <span class="field-label"><span>强调色</span><em>${widget.accent ? '自定义' : '跟随主题'}</em></span>
          <div class="accent-editor">
            <input type="color" data-widget-field="accent" data-id="${widget.id}" value="${resolvedAccent}">
            <span class="accent-preview" style="--chip:${resolvedAccent}"></span>
            <button type="button" class="mini-btn" data-action="clear-accent" data-id="${widget.id}">恢复主题色</button>
          </div>
        </div>
        ${widget.type === 'header' ? '<p class="hint-text">状态总览会读取顶部品牌名称、系统信息和健康状态。</p>' : ''}
      `)}
      ${String(widget.type).startsWith('custom:') ? section('扩展属性', `
        <label class="field-block">
          <span class="field-label"><span>组件 props</span><em>JSON</em></span>
          <textarea class="code-editor" rows="5" data-widget-props data-id="${widget.id}">${escapeHtml(JSON.stringify(widget.props || {}, null, 2))}</textarea>
        </label>
        <p class="hint-text">自定义组件脚本可通过 ctx.widget.props 读取；布局导出时会一起保存。</p>
      `) : ''}
      ${section('位置与尺寸', `
        <div class="ratio-badge">${icon('lock')}长宽比例锁定 · ${(widget.w / widget.h).toFixed(2)} : 1</div>
        <div class="geometry-grid">
          <label><span>X</span><input type="number" data-geometry="x" data-id="${widget.id}" value="${widget.x}"></label>
          <label><span>Y</span><input type="number" data-geometry="y" data-id="${widget.id}" value="${widget.y}"></label>
          <label><span>宽</span><input type="number" data-geometry="w" data-id="${widget.id}" value="${widget.w}"></label>
          <label><span>高</span><input type="number" data-geometry="h" data-id="${widget.id}" value="${widget.h}"></label>
        </div>
        <div class="toggle-row compact">
          <div class="toggle-copy"><b>在画布显示</b><span>隐藏后监控画面也不显示</span></div>
          ${switchMarkup(`__widget-enabled__${widget.id}`, widget.enabled)}
        </div>
      `)}
      ${section('图层顺序', `
        <div class="layer-actions">
          <button type="button" class="mini-btn" data-action="layer-top" data-id="${widget.id}">置顶</button>
          <button type="button" class="mini-btn" data-action="layer-up" data-id="${widget.id}">上移</button>
          <button type="button" class="mini-btn" data-action="layer-down" data-id="${widget.id}">下移</button>
          <button type="button" class="mini-btn" data-action="layer-bottom" data-id="${widget.id}">置底</button>
        </div>
        <div class="layer-actions">
          <button type="button" class="mini-btn" data-action="duplicate-widget" data-id="${widget.id}">${icon('copy')}复制组件</button>
          <button type="button" class="mini-btn danger" data-action="delete-widget" data-id="${widget.id}">${icon('trash')}删除</button>
        </div>
      `)}
      <div class="panel-footnote">${icon('info')}拖动画布上的组件可移动，拖动边缘或四角可缩放。</div>
    </div>`;
}


/* ------------------------------------------------------------------ */
/* Wallpaper library                                                   */
/* ------------------------------------------------------------------ */

function currentBackgroundInfo(displayId) {
  const effective = resolveBackground(state.config, displayId);
  const url = effective.customBg ? resolveWallpaperRef(effective.customBg) : null;
  if (url) {
    const builtin = String(effective.customBg || '').startsWith('builtin:');
    return {
      url,
      style: `background-image:url('${url.replace(/'/g, '%27')}');background-size:cover;background-position:center;`,
      name: builtin ? (wallpaperById(effective.customBg)?.name || '自定义壁纸') : '自定义壁纸',
      note: builtin ? '精选内置壁纸' : '本地图片壁纸',
      effective
    };
  }
  const fallback = WALLPAPERS[0];
  const fallbackUrl = resolveWallpaperRef(builtinWallpaperRef(fallback.id));
  return {
    url: fallbackUrl,
    style: `background-image:url('${fallbackUrl.replace(/'/g, '%27')}');background-size:cover;background-position:center;`,
    name: fallback.name,
    note: fallback.note,
    effective
  };
}

function targetEffective() {
  if (state.wallpaperTarget === 'screen') {
    return resolveBackground(state.config, state.wallpaperDisplayId);
  }
  return resolveBackground(state.config, null);
}

function wallpaperCardMarkup(item) {
  const effective = targetEffective();
  const selected = effective.customBg === builtinWallpaperRef(item.id);
  const thumbStyle = `background-image:url('${wallpaperThumbUrl(wallpaperById(item.id))}');background-size:cover;background-position:center;`;
  return `
    <button type="button" class="wallpaper-card ${selected ? 'is-selected' : ''}" data-action="apply-wallpaper" data-kind="image" data-id="${item.id}">
      <span class="wallpaper-thumb" style="${thumbStyle}"></span>
      <span class="wallpaper-card-copy">
        <b>${escapeHtml(item.name)}</b>
        <em>${escapeHtml(item.note)}</em>
      </span>
      <span class="wallpaper-check">${selected ? icon('check') : ''}</span>
    </button>`;
}

function renderWallpaperGallery() {
  if (!state.config) return;
  const targetId = state.wallpaperTarget === 'screen' ? state.wallpaperDisplayId : displayIdForPreview();
  if (state.wallpaperTarget === 'screen' && !targetId) return;
  el.wallpaperGrid.innerHTML = WALLPAPERS.map((wallpaper) => wallpaperCardMarkup({
    id: wallpaper.id, name: wallpaper.name, note: wallpaper.note
  })).join('');
  el.wallpaperGlobal.hidden = state.wallpaperTarget !== 'screen';
  const targetLabel = state.wallpaperTarget === 'screen'
    ? (state.displays.find((display) => String(display.id) === String(targetId))?.label || '当前屏幕')
    : '全局背景';
  el.wallpaperUpload.innerHTML = `${icon('upload')}选择本地图片`;
  el.wallpaperGlobal.innerHTML = `${icon('reset')}跟随全局背景`;
  const note = el.wallpaperModal.querySelector('.wallpaper-footer-note');
  if (note) note.textContent = `${targetLabel} · 所有壁纸均为本地资源`;
}

function openWallpaperGallery(target = 'global') {
  if (!state.config) return;
  state.wallpaperTarget = target;
  state.wallpaperDisplayId = displayIdForPreview();
  if (target === 'screen' && !state.wallpaperDisplayId) {
    toast('当前没有可用的显示器', 'error');
    return;
  }
  renderWallpaperGallery();
  el.wallpaperModal.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => el.wallpaperModal.classList.add('is-open'));
}

function closeWallpaperGallery() {
  el.wallpaperModal.classList.remove('is-open');
  document.body.classList.remove('modal-open');
  setTimeout(() => { el.wallpaperModal.hidden = true; }, 180);
}

function applyWallpaperChoice(kind, id) {
  if (!state.config || kind !== 'image') return;
  const label = wallpaperById(id)?.name || '壁纸';
  const backgroundRef = builtinWallpaperRef(id);
  if (state.wallpaperTarget === 'screen') {
    const displayId = state.wallpaperDisplayId;
    if (!displayId) return;
    const existing = state.config.screen.backgrounds[displayId];
    state.config.screen.backgrounds[displayId] = {
      preset: 'custom',
      customBg: backgroundRef,
      bgDim: existing?.bgDim ?? state.config.theme.bgDim
    };
  } else {
    state.config.theme.preset = 'custom';
    state.config.theme.customBg = backgroundRef;
  }
  refreshTheme();
  renderCanvas(true);
  renderInspector();
  renderWallpaperGallery();
  scheduleSave();
  saveNow();
  toast(`壁纸已应用：${label}`);
}

/* ------------------------------------------------------------------ */
/* Inspector: appearance                                               */
/* ------------------------------------------------------------------ */

function appearanceInspector() {
  const theme = state.config.theme;
  const displayId = displayIdForPreview();
  const override = displayId ? state.config.screen.backgrounds[displayId] : null;
  const effective = resolveBackground(state.config, displayId);
  const current = currentBackgroundInfo(displayId);
  const independent = Boolean(override && override.preset !== 'inherit');
  return `
    <div class="panel-scroll">
      ${panelHead('ATMOSPHERE', '外观与质感', '调出属于你的氛围：壁纸、色彩、边框与光影。')}
      ${section('背景壁纸', `
        <div class="current-wallpaper">
          <span class="current-wallpaper-thumb" style="${current.style}"></span>
          <span class="current-wallpaper-copy">
            <em>当前背景</em>
            <b>${escapeHtml(current.name)}</b>
            <span>${escapeHtml(current.note)}</span>
          </span>
          <button type="button" class="mini-btn wallpaper-open-btn" data-action="open-wallpapers">${icon('grid')}壁纸库</button>
        </div>
        <div class="wallpaper-quick-row">
          ${WALLPAPERS.slice(0, 3).map((wallpaper) => `
            <button type="button" class="wallpaper-quick" data-action="apply-wallpaper" data-kind="image" data-id="${wallpaper.id}" title="${escapeHtml(wallpaper.name)}">
              <span style="background-image:url('${wallpaperThumbUrl(wallpaper)}')"></span>
              <em>${escapeHtml(wallpaper.name)}</em>
            </button>`).join('')}
          <button type="button" class="wallpaper-quick wallpaper-quick-more" data-action="open-wallpapers" title="打开壁纸库">
            ${icon('plus')}<em>全部</em>
          </button>
        </div>
        ${independent ? '<p class="hint-text">当前屏幕正在使用独立背景。这里切换的是全局壁纸，独立背景请在「屏幕」页签调整。</p>' : ''}
        ${rangeRow({ path: 'theme.bgDim', label: '背景压暗', value: theme.bgDim, min: 0, max: 0.85, step: 0.01, format: 'percent' })}
        ${rangeRow({ path: 'theme.bgBlur', label: '背景模糊', value: theme.bgBlur, min: 0, max: 40, step: 1, format: 'px' })}
        <div class="background-photo-row">
          <span class="background-thumb">${icon('upload')}</span>
          <span class="background-photo-copy">
            <b>使用自己的壁纸</b>
            <span>支持 JPG / PNG / WebP，选择后立即生效</span>
          </span>
          <button type="button" class="mini-btn" data-action="pick-bg">${icon('upload')}选择</button>
        </div>
      `)}
      ${section('品牌配色', `
        ${colorRow('theme.accent', '主色', theme.accent)}
        ${colorRow('theme.accent2', '辅色', theme.accent2)}
        <p class="hint-text">主色用于处理器、网络与主要高光；辅色用于显卡、存储与第二层光效。</p>
      `)}
      ${section('组件边框', `
        ${rangeRow({ path: 'theme.border', label: '边框亮度', value: theme.border, min: 0, max: 1, step: 0.01, format: 'percent' })}
        ${rangeRow({ path: 'theme.radius', label: '圆角半径', value: theme.radius, min: 8, max: 44, step: 1, format: 'px' })}
        ${toggleRow('theme.specular', '边框高光', '保留随光源移动的轮廓高光', theme.specular !== false)}
        <p class="hint-text">组件为纯透明样式：不填充、不模糊背景，只保留边框与文字阴影。</p>
      `)}
      ${section('光影效果', `
        ${rangeRow({ path: 'theme.light', label: '光影强度', value: theme.light, min: 0, max: 2, step: 0.05, format: 'scale' })}
        ${rangeRow({ path: 'theme.noise', label: '玻璃噪点', value: theme.noise, min: 0, max: 0.15, step: 0.005, format: 'percent' })}
        ${rangeRow({ path: 'theme.fontScale', label: '字体缩放', value: theme.fontScale, min: 0.8, max: 1.3, step: 0.01, format: 'scale' })}
        ${toggleRow('theme.animations', '动态光影', '开启环境流动、扫光与呼吸动画', theme.animations !== false)}
      `)}
      ${section('当前屏幕', `
        <div class="info-strip">
          <span>${icon('monitor')}</span>
          <div><b>${previewDisplay() ? (previewDisplay().primary ? '主屏' : '副屏') : '未知屏幕'}</b><em>${previewDisplay() ? `${previewDisplay().bounds.width} × ${previewDisplay().bounds.height} · ${Math.round(previewDisplay().scaleFactor * 100)}% 缩放` : '等待显示器接入'}</em></div>
          <span class="info-tag">${override && override.preset !== 'inherit' ? '独立背景' : '跟随全局'}</span>
        </div>
        <p class="hint-text">需要为副屏单独设置壁纸？前往「屏幕」页签开启独立背景。</p>
      `)}
      <div class="panel-actions">
        <button type="button" class="wide-btn subtle" data-action="reset-appearance">${icon('reset')}恢复默认外观</button>
      </div>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Inspector: screen                                                   */
/* ------------------------------------------------------------------ */

function monitorVisual(display, active) {
  const w = 54;
  const h = Math.round(w * (display.bounds.height / display.bounds.width));
  return `
    <button type="button" class="monitor-card ${active ? 'is-active' : ''}" data-action="select-display" data-id="${display.id}">
      <span class="monitor-shape ${display.primary ? 'is-primary' : ''}" style="width:${w}px;height:${h}px">
        <i></i><b>${display.index + 1}</b>
      </span>
      <span class="monitor-copy">
        <b>${display.label}</b>
        <em>${display.bounds.width} × ${display.bounds.height}${display.primary ? ' · 主屏' : ' · 副屏'}</em>
      </span>
      <span class="monitor-check">${active ? icon('check') : ''}</span>
    </button>`;
}

function screenInspector() {
  const config = state.config;
  const display = previewDisplay();
  const displayId = displayIdForPreview();
  const override = displayId ? config.screen.backgrounds[displayId] : null;
  const independent = Boolean(override && override.preset !== 'inherit');
  const currentScreen = displayId ? currentBackgroundInfo(displayId) : null;
  const activeTarget = config.screen.target === 'auto' ? 'auto' : String(config.screen.target);
  return `
    <div class="panel-scroll">
      ${panelHead('DISPLAY ROUTING', '屏幕与窗口', '选择监控面板要常驻的显示器，设置全屏、置顶与独立背景。')}
      ${state.displays.filter((d) => !d.primary).length === 0 ? `
        <div class="notice-card">
          <span>${icon('info')}</span>
          <div><b>当前只检测到一台显示器</b><p>连接副屏后程序会自动识别。现在面板会使用主屏，设置窗口会自动隐藏面板以免遮挡画布。</p></div>
        </div>` : ''}
      ${section('显示目标', `
        <button type="button" class="auto-display ${activeTarget === 'auto' ? 'is-active' : ''}" data-action="select-display" data-id="auto">
          <span class="auto-orb">${icon('monitor')}</span>
          <span><b>自动选择副屏</b><em>优先使用非主屏；无副屏时回退主屏</em></span>
          <span class="monitor-check">${activeTarget === 'auto' ? icon('check') : ''}</span>
        </button>
        <div class="monitor-list">${state.displays.map((d) => monitorVisual(d, activeTarget === String(d.id))).join('')}</div>
        <button type="button" class="mini-link refresh-displays" data-action="refresh-displays">${icon('reset')}重新识别显示器</button>
      `)}
      ${section('窗口模式', `
        <div class="segment-row two">
          <button type="button" class="segment ${config.screen.fullscreen ? 'is-active' : ''}" data-action="set-screen-mode" data-value="fullscreen">全屏常驻</button>
          <button type="button" class="segment ${!config.screen.fullscreen ? 'is-active' : ''}" data-action="set-screen-mode" data-value="window">窗口模式</button>
        </div>
        ${!config.screen.fullscreen ? `
          ${rangeRow({ path: 'screen.width', label: '窗口宽度', value: config.screen.width, min: 800, max: 3840, step: 10, format: 'px' })}
          ${rangeRow({ path: 'screen.height', label: '窗口高度', value: config.screen.height, min: 500, max: 2160, step: 10, format: 'px' })}
        ` : '<p class="hint-text">全屏模式会无缝覆盖目标显示器，连任务栏一起隐藏。</p>'}
        ${toggleRow('screen.alwaysOnTop', '窗口置顶', '保持在其他窗口之上，随时掌握硬件状态', config.screen.alwaysOnTop)}
        ${toggleRow('screen.autoHideCursor', '自动隐藏鼠标', '无操作 4 秒后隐藏鼠标与浮层', config.screen.autoHideCursor)}
        ${toggleRow('behavior.showControls', '显示快捷浮层', '右上角设置 / 全屏 / 隐藏按钮', config.behavior.showControls)}
      `)}
      ${section('此屏幕的独立背景', `
        ${toggleRow('__screen-bg-toggle__', '使用独立背景', '只影响当前选中的显示器', independent)}
        ${independent ? `
          <div class="screen-wallpaper-current">
            <span class="current-wallpaper-thumb" style="${currentScreen ? currentScreen.style : ''}"></span>
            <span class="current-wallpaper-copy">
              <em>${display ? escapeHtml(display.label) : '当前屏幕'}</em>
              <b>${currentScreen ? escapeHtml(currentScreen.name) : '跟随全局'}</b>
              <span>${currentScreen ? escapeHtml(currentScreen.note) : ''}</span>
            </span>
            <button type="button" class="mini-btn" data-action="open-screen-wallpapers">${icon('grid')}壁纸库</button>
          </div>
          ${rangeRow({ path: `screen.backgrounds.${displayId}.bgDim`, label: '独立背景压暗', value: override.bgDim ?? config.theme.bgDim, min: 0, max: 0.85, step: 0.01, format: 'percent' })}
          <div class="screen-bg-actions">
            <button type="button" class="mini-btn" data-action="open-screen-wallpapers">${icon('grid')}选择壁纸</button>
            <button type="button" class="mini-btn" data-action="pick-screen-bg">${icon('upload')}本地图片</button>
          </div>
        ` : '<p class="hint-text">关闭时继承「外观」页签中的全局背景。开启后可以为这块屏幕单独选壁纸。</p>'}
      `)}
      ${section('显示器信息', `
        <div class="spec-grid">
          <div><span>目标屏</span><b>${display ? (display.primary ? '主屏' : '副屏') : '—'}</b></div>
          <div><span>分辨率</span><b>${display ? `${display.bounds.width} × ${display.bounds.height}` : '—'}</b></div>
          <div><span>缩放</span><b>${display ? `${Math.round(display.scaleFactor * 100)}%` : '—'}</b></div>
          <div><span>可用区域</span><b>${display ? `${display.workArea.width} × ${display.workArea.height}` : '—'}</b></div>
        </div>
        <div class="panel-actions inline">
          <button type="button" class="wide-btn" data-action="open-dashboard">${icon('monitor')}在目标屏显示</button>
        </div>
      `)}
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Inspector: behavior                                                 */
/* ------------------------------------------------------------------ */

function autostartHint() {
  const status = state.autostartStatus;
  if (!status) return '登录 Windows 后自动启动 AURORA。';
  if (!status.enabled) return '关闭时不会写入 Windows 启动项。';
  if (status.registered) {
    return status.mode === 'startup-folder'
      ? '已注册到 Windows 启动文件夹。'
      : '已注册为 Windows 登录启动项。';
  }
  return '尚未注册成功：请重新开启，或检查安全软件是否阻止启动项写入。';
}

function behaviorInspector() {
  const behavior = state.config.behavior;
  const thresholds = behavior.thresholds;
  const gpuName = (state.system.gpuNames || [])[0] || state.metrics?.gpu?.name || 'Windows 性能计数器';
  return `
    <div class="panel-scroll">
      ${panelHead('SYSTEM BEHAVIOR', '采样与行为', '控制刷新节奏、高负载告警、开机自启和配置备份。')}
      ${section('采样频率', `
        ${rangeRow({ path: 'behavior.refreshMs', label: '数据刷新间隔', value: behavior.refreshMs, min: 500, max: 5000, step: 100, format: 'seconds', note: '更快更实时，更快也会略微增加硬件读取频率。' })}
        <div class="frequency-quick">
          ${[500, 1000, 2000, 5000].map((ms) => `<button type="button" class="segment ${Number(behavior.refreshMs) === ms ? 'is-active' : ''}" data-action="set-refresh" data-value="${ms}">${ms / 1000}s</button>`).join('')}
        </div>
        <div class="source-grid">
          <div><span>CPU / 内存</span><b>系统调度计数器</b></div>
          <div><span>GPU</span><b>${escapeHtml(gpuName)}</b></div>
          <div><span>网络 / 磁盘</span><b>Windows PDH</b></div>
          <div><span>温度</span><b>ACPI 热区 + NVML</b></div>
        </div>
      `)}
      ${section('高负载提醒', `
        ${toggleRow('behavior.alerts', '开启高负载视觉提醒', '组件红光、健康状态与告警提示', behavior.alerts)}
        ${toggleRow('behavior.toast', '弹出告警消息', '异常持续时在右下角提示一次', behavior.toast)}
        ${rangeRow({ path: 'behavior.thresholds.cpu', label: 'CPU 占用阈值', value: thresholds.cpu, min: 40, max: 100, step: 1, format: 'percent' })}
        ${rangeRow({ path: 'behavior.thresholds.gpu', label: 'GPU 占用阈值', value: thresholds.gpu, min: 40, max: 100, step: 1, format: 'percent' })}
        ${rangeRow({ path: 'behavior.thresholds.memory', label: '内存占用阈值', value: thresholds.memory, min: 40, max: 100, step: 1, format: 'percent' })}
        ${rangeRow({ path: 'behavior.thresholds.temp', label: '温度阈值', value: thresholds.temp, min: 40, max: 110, step: 1, format: 'deg' })}
      `)}
      ${section('启动与系统', `
        ${toggleRow('behavior.autostart', '开机自动启动', '登录 Windows 后自动启动 AURORA', behavior.autostart)}
        <p class="hint-text" data-autostart-hint>${escapeHtml(autostartHint())}</p>
        ${toggleRow('behavior.startHidden', '启动时隐藏面板', '只驻留托盘，按 Ctrl+Alt+H 显示', behavior.startHidden)}
        <div class="hotkey-list">
          <div><span>打开设置画布</span><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>M</kbd></div>
          <div><span>切换全屏</span><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>F</kbd></div>
          <div><span>切换置顶</span><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>T</kbd></div>
          <div><span>显示 / 隐藏</span><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>H</kbd></div>
        </div>
      `)}
      ${section('配置与数据', `
        <div class="config-actions">
          <button type="button" class="wide-btn" data-action="export-config">${icon('upload')}导出配置</button>
          <button type="button" class="wide-btn" data-action="import-config">${icon('copy')}导入配置</button>
        </div>
        <button type="button" class="text-action" data-action="open-data">${icon('storage')}打开数据目录</button>
        <p class="hint-text">所有数据都在本机采集，不上传网络。配置保存在 %APPDATA%\\AuroraMonitor。</p>
      `)}
      ${section('恢复与退出', `
        <div class="danger-zone">
          <button type="button" class="mini-btn danger" data-action="reset-all">${icon('reset')}恢复全部默认设置</button>
          <button type="button" class="mini-btn ghost" data-action="quit-app">退出 AURORA</button>
        </div>
        <p class="hint-text">退出后会停止硬件采集并关闭监控窗口；可在托盘或开始菜单重新打开。</p>
      `)}
      <div class="panel-footnote">${icon('info')}AURORA v${state.version} · 本地实时硬件遥测 · 液态玻璃监控面板</div>
    </div>`;
}

function extensionPackRows() {
  if (!state.extensions.length) {
    return '<div class="empty-note">还没有安装扩展。导入 `.aurora.json` 后会出现在这里。</div>';
  }
  return state.extensions.map((pack) => `
    <div class="extension-row">
      <span class="extension-badge">${escapeHtml(pack.kind || 'bundle')}</span>
      <span class="extension-copy">
        <b>${escapeHtml(pack.name || pack.id)}</b>
        <em>${escapeHtml(pack.id)} · ${escapeHtml(pack.author || '匿名作者')}${pack.widgets?.length ? ` · ${pack.widgets.length} 个组件` : ''}${pack.animations?.length ? ` · ${pack.animations.length} 个动画` : ''}</em>
      </span>
      <button type="button" class="mini-btn ghost" data-action="remove-extension" data-id="${escapeHtml(pack.id)}">移除</button>
    </div>`).join('');
}

function extensionsInspector() {
  const motion = state.config.theme.motion || { preset: 'system', speed: 1, intensity: 1, code: '' };
  const choices = motionChoices();
  const selected = choices.some((item) => item.id === motion.preset) ? motion.preset : 'custom';
  const options = choices.map((item) => `<option value="${escapeHtml(item.id)}" ${selected === item.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('');
  return `
    <div class="panel-scroll">
      ${panelHead('EXTENSION SDK', '扩展、布局与动画', '导入别人做好的布局，或用自己的 CSS / JavaScript 扩展组件和动画。')}
      ${section('布局与扩展包', `
        <div class="config-actions">
          <button type="button" class="wide-btn" data-action="export-config">${icon('upload')}导出当前布局</button>
          <button type="button" class="wide-btn" data-action="import-config">${icon('copy')}导入布局 / 主题 / 扩展</button>
        </div>
        <div class="config-actions">
          <button type="button" class="mini-btn" data-action="import-extension">${icon('plus')}仅安装扩展包</button>
          <button type="button" class="mini-btn" data-action="open-extensions">${icon('storage')}打开扩展目录</button>
          <button type="button" class="mini-btn" data-action="open-extension-examples">${icon('copy')}查看示例</button>
          <button type="button" class="mini-btn" data-action="reload-extensions">${icon('reset')}重新载入</button>
        </div>
        <p class="hint-text">导出的 .aurora.json 包含布局、主题、动画和用到的自定义组件，别人导入后即可复现。导入含 JavaScript 的扩展会先弹出安全确认。</p>
      `)}
      ${section('已安装扩展', extensionPackRows())}
      ${section('动画', `
        <label class="field-block">
          <span class="field-label"><span>动画预设</span><em>系统 / 扩展</em></span>
          <select class="text-input" data-path="theme.motion.preset">${options}</select>
        </label>
        <p class="hint-text">${escapeHtml(choices.find((item) => item.id === selected)?.description || '')}</p>
        ${rangeRow({ path: 'theme.motion.speed', label: '动画速度', value: motion.speed, min: 0.25, max: 2.5, step: 0.05, format: 'scale' })}
        ${rangeRow({ path: 'theme.motion.intensity', label: '光影强度', value: motion.intensity, min: 0, max: 2, step: 0.05, format: 'scale' })}
        ${toggleRow('theme.animations', '启用动画', '关闭后保留静态光影', state.config.theme.animations !== false)}
        <button type="button" class="wide-btn subtle" data-action="apply-motion">${icon('check')}应用动画</button>
      `)}
      ${section('自定义 CSS 与动画代码', `
        <label class="field-block">
          <span class="field-label"><span>全局自定义 CSS</span><em>仅本机</em></span>
          <textarea class="code-editor" rows="5" data-path="theme.customCss" placeholder=".widget { /* 你的样式 */ }">${escapeHtml(state.config.theme.customCss || '')}</textarea>
        </label>
        <label class="field-block">
          <span class="field-label"><span>逐帧动画代码</span><em>JavaScript</em></span>
          <textarea class="code-editor" rows="7" data-path="theme.motion.code" placeholder="// 每帧执行一次&#10;ctx.root.style.setProperty('--my-x', Math.sin(ctx.t) * 10 + 'px');">${escapeHtml(motion.code || '')}</textarea>
        </label>
        <p class="hint-text">代码只在 AURORA 渲染进程运行，可访问 ctx.root / ctx.scene / ctx.theme / ctx.data，以及 window.monitor 的公开接口。只运行可信代码。</p>
      `)}
      ${section('二次开发', `
        <p class="hint-text">扩展包格式：<code>format: "aurora-pack"</code>。可以声明 <code>layout</code>、<code>theme</code>、<code>animations</code>、<code>widgets</code>。自定义组件类型必须使用 <code>custom:</code> 前缀。</p>
        <details class="developer-doc">
          <summary>查看格式与最小示例</summary>
          <pre class="code-block">{
  "format": "aurora-pack",
  "version": 1,
  "kind": "bundle",
  "id": "com.example.pack",
  "name": "我的扩展",
  "theme": { "accent": "#66e3ff" },
  "motion": { "preset": "calm", "speed": 1.2, "intensity": 1 },
  "layout": {
    "width": 1600,
    "height": 900,
    "widgets": [
      { "id": "w-cpu", "type": "cpu", "x": 56, "y": 156, "w": 448, "h": 330, "enabled": true }
    ]
  },
  "widgets": [{
    "type": "custom:hello",
    "name": "Hello",
    "width": 320,
    "height": 180,
    "html": "<div class='hello'>你好</div>",
    "css": ".hello { color: var(--a); }",
    "script": "return { update(ctx) { ctx.setText('.hello', ctx.data?.host || '你好'); } }"
  }]
}</pre>
        </details>
        <p class="hint-text">示例目录：<code>extensions/examples</code>。自定义组件的 HTML 会插入组件卡片，CSS 自动加载；script 在导入时确认后执行。</p>
      `)}
      <div class="panel-footnote">${icon('info')}布局和扩展都只保存在本机；不会上传任何数据。</div>
    </div>`;
}

function renderInspector() {
  const scrollTop = el.inspector.scrollTop;
  let markup = '';
  if (state.tab === 'canvas') markup = canvasInspector();
  else if (state.tab === 'appearance') markup = appearanceInspector();
  else if (state.tab === 'screen') markup = screenInspector();
  else if (state.tab === 'behavior') markup = behaviorInspector();
  else if (state.tab === 'extensions') markup = extensionsInspector();
  el.inspector.innerHTML = markup;
  el.inspector.scrollTop = scrollTop;
}

/* ------------------------------------------------------------------ */
/* Field editing                                                       */
/* ------------------------------------------------------------------ */

function updateOutputs(path, value) {
  qsa(`[data-output="${CSS.escape(path)}"]`).forEach((output) => {
    output.textContent = formatFieldValue(value, output.dataset.format || '');
  });
}

function liveFieldEffect(path) {
  if (path.startsWith('theme.')) {
    refreshTheme();
  }
  if (path.startsWith('layout.')) {
    renderOverlays();
  }
  if (path === 'screen.target') {
    renderCanvas(true);
    renderInspector();
  }
  if (path.startsWith('screen.backgrounds.')) {
    refreshTheme();
  }
}

function commitFieldEffect(path) {
  if (path.startsWith('behavior.thresholds') || path === 'behavior.alerts') {
    rebuildPreviewWidgets();
    requestAnimationFrame(fitCanvas);
  }
  syncToolbar();
  scheduleSave();
}

function updateBrandName(value) {
  const brand = qs('.widget-header .brand-name');
  if (!brand || !brand.firstChild) return;
  brand.firstChild.nodeValue = String(value || '').trim().slice(0, 16) || 'AURORA';
}

function applyPathField(target) {
  const path = target.dataset.path;
  if (!path) return;
  let value = target.type === 'range' || target.type === 'number'
    ? Number(target.value)
    : target.type === 'checkbox' ? target.checked : target.value;
  if (path === 'identity.shortName') value = String(value).slice(0, 16);
  setPath(state.config, path, value);
  if (path === 'identity.shortName') updateBrandName(value);
  updateOutputs(path, value);
  liveFieldEffect(path);
  commitFieldEffect(path);
}

function applyToggle(path) {
  if (!path) return;
  if (path === '__screen-bg-toggle__') {
    toggleScreenBackground();
    return;
  }
  if (path.startsWith('__widget-enabled__')) {
    const id = path.replace('__widget-enabled__', '');
    const widget = state.config.widgets.find((w) => w.id === id);
    if (!widget) return;
    pushHistory();
    widget.enabled = !widget.enabled;
    renderCanvas(true);
    renderInspector();
    scheduleSave();
    return;
  }
  const current = Boolean(getPath(state.config, path));
  setPath(state.config, path, !current);
  if (path === 'behavior.alerts') rebuildPreviewWidgets();
  liveFieldEffect(path);
  renderInspector();
  scheduleSave();
  if (path === 'behavior.autostart') setTimeout(refreshAutostartStatus, 700);
}

async function refreshAutostartStatus() {
  try {
    state.autostartStatus = await window.monitor.getAutostartStatus();
  } catch {
    return;
  }
  const hint = qs('[data-autostart-hint]');
  if (hint) {
    hint.textContent = autostartHint();
    hint.classList.toggle('is-warn', Boolean(state.config.behavior.autostart && !state.autostartStatus.registered));
  }
}

function refreshGeometryFields(widget) {
  for (const key of ['x', 'y', 'w', 'h']) {
    const field = qs(`[data-geometry="${key}"][data-id="${widget.id}"]`);
    if (field) field.value = widget[key];
  }
  const size = qs('.selected-copy p');
  if (size) size.textContent = `${widget.w} × ${widget.h} px`;
}

function applyGeometryField(input) {
  const widget = state.config.widgets.find((w) => w.id === input.dataset.id);
  if (!widget) return;
  const key = input.dataset.geometry;
  const aspect = Math.max(0.05, widget.w / widget.h);
  const raw = Number(input.value);
  if (!Number.isFinite(raw)) return;
  if (key === 'x') {
    widget.x = Math.round(clamp(raw, 0, DESIGN_W - widget.w));
  } else if (key === 'y') {
    widget.y = Math.round(clamp(raw, 0, DESIGN_H - widget.h));
  } else if (key === 'w') {
    const maxW = Math.min(DESIGN_W - widget.x, (DESIGN_H - widget.y) * aspect);
    let width = clamp(raw, 160, maxW);
    let height = width / aspect;
    if (height < 100) {
      height = 100;
      width = height * aspect;
    }
    widget.w = Math.max(160, Math.round(width));
    widget.h = Math.max(100, Math.round(widget.w / aspect));
  } else if (key === 'h') {
    const maxH = Math.min(DESIGN_H - widget.y, (DESIGN_W - widget.x) / aspect);
    let height = clamp(raw, 100, maxH);
    let width = height * aspect;
    if (width < 160) {
      width = 160;
      height = width / aspect;
    }
    widget.h = Math.max(100, Math.round(height));
    widget.w = Math.max(160, Math.round(widget.h * aspect));
  }
  syncGeometry();
  applySelection();
  refreshGeometryFields(widget);
  scheduleSave();
}

function applyWidgetProps(target) {
  const widget = state.config.widgets.find((item) => item.id === target.dataset.id);
  if (!widget) return;
  try {
    const parsed = JSON.parse(target.value || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('必须是 JSON 对象');
    widget.props = parsed;
    renderCanvas(true);
    scheduleSave();
    toast('组件属性已更新');
  } catch (error) {
    toast('属性 JSON 无效：' + error.message, 'error');
  }
}

function applyWidgetField(input) {
  const widget = state.config.widgets.find((w) => w.id === input.dataset.id);
  if (!widget) return;
  if (input.dataset.widgetField === 'label') {
    widget.label = input.value.slice(0, 40);
    const api = state.widgets.get(widget.id);
    if (api) {
      const title = qs('.w-title', api.el);
      if (title) title.textContent = widget.label;
    }
    const heading = qs('.selected-head h2');
    if (heading) heading.textContent = widget.label || metaFor(widget.type).name;
    scheduleSave();
  }
  if (input.dataset.widgetField === 'accent') {
    widget.accent = input.value;
    const api = state.widgets.get(widget.id);
    if (api) refreshWidgetAccent(api.el, widget, state.config);
    scheduleSave();
  }
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

function newWidgetId(type) {
  let id = `w-${type}-${Date.now().toString(36)}`;
  while (state.config.widgets.some((w) => w.id === id)) id += 'x';
  return id;
}

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function findSpot(width, height) {
  const step = 16;
  const margin = 16;
  for (let y = 40; y <= DESIGN_H - height; y += step) {
    for (let x = 40; x <= DESIGN_W - width; x += step) {
      const candidate = { x, y, w: width, h: height };
      if (!state.config.widgets.some((w) => w.enabled && overlaps(candidate, w))) return candidate;
    }
  }
  const count = state.config.widgets.length;
  return {
    x: clamp(80 + (count % 8) * 24, 0, DESIGN_W - width),
    y: clamp(100 + (count % 6) * 24, 0, DESIGN_H - height)
  };
}

function addWidget(type) {
  const meta = metaFor(type);
  if (!meta || !state.config) return;
  pushHistory();
  let width = meta.width;
  let height = meta.height;
  if (type === 'header') width = Math.min(1488, DESIGN_W - 80);
  const spot = findSpot(width, height);
  const widget = {
    id: newWidgetId(type),
    type,
    label: meta.name,
    x: Math.round(spot.x),
    y: Math.round(spot.y),
    w: width,
    h: height,
    enabled: true,
    accent: null,
    props: meta.custom && meta.defaultProps ? clone(meta.defaultProps) : {}
  };
  state.config.widgets.push(widget);
  state.selectedId = widget.id;
  state.tab = 'canvas';
  renderTabs();
  renderCanvas(true);
  renderInspector();
  scheduleSave();
  closeLibrary();
  toast(`已添加「${meta.name}」`);
}

function duplicateWidget(id) {
  const index = widgetIndex(id);
  if (index < 0) return;
  pushHistory();
  const source = state.config.widgets[index];
  const copy = clone(source);
  copy.id = newWidgetId(source.type);
  copy.label = `${source.label || metaFor(source.type).name} 副本`;
  copy.x = clamp(source.x + 26, 0, DESIGN_W - source.w);
  copy.y = clamp(source.y + 26, 0, DESIGN_H - source.h);
  state.config.widgets.splice(index + 1, 0, copy);
  state.selectedId = copy.id;
  renderCanvas(true);
  renderInspector();
  scheduleSave();
  toast('组件已复制');
}

function deleteWidget(id) {
  const index = widgetIndex(id);
  if (index < 0) return;
  const name = state.config.widgets[index].label || metaFor(state.config.widgets[index].type).name;
  pushHistory();
  state.config.widgets.splice(index, 1);
  if (state.selectedId === id) state.selectedId = null;
  renderCanvas(true);
  renderInspector();
  scheduleSave();
  toast(`已移除「${name}」，可用 Ctrl+Z 撤销`);
}

function moveLayer(id, mode) {
  const index = widgetIndex(id);
  if (index < 0) return;
  pushHistory();
  const [item] = state.config.widgets.splice(index, 1);
  let target = index;
  if (mode === 'up') target = Math.min(state.config.widgets.length, index + 1);
  if (mode === 'down') target = Math.max(0, index - 1);
  if (mode === 'top') target = state.config.widgets.length;
  if (mode === 'bottom') target = 0;
  state.config.widgets.splice(target, 0, item);
  renderCanvas(false);
  renderInspector();
  scheduleSave();
}

function resetLayout() {
  if (!window.confirm('将组件位置、尺寸与显隐恢复为默认布局？当前外观设置会保留。')) return;
  pushHistory();
  state.config.widgets = clone(state.defaults.widgets);
  state.config.layout = clone(state.defaults.layout);
  state.selectedId = null;
  renderCanvas(true);
  renderInspector();
  scheduleSave();
  toast('布局已恢复默认');
}

function resetAppearance() {
  if (!window.confirm('恢复默认背景、配色与玻璃质感？')) return;
  pushHistory();
  state.config.theme = clone(state.defaults.theme);
  state.config.screen.backgrounds = {};
  renderCanvas(true);
  renderInspector();
  scheduleSave();
  toast('外观已恢复默认');
}

async function pickBackground(forScreen = false) {
  const result = await window.monitor.pickBackground();
  if (!result || !result.ok) {
    if (result && result.error) toast('图片导入失败', 'error');
    return;
  }
  if (forScreen) {
    const displayId = displayIdForPreview();
    if (!displayId) return;
    const backgrounds = state.config.screen.backgrounds;
    if (!backgrounds[displayId] || backgrounds[displayId].preset === 'inherit') {
      backgrounds[displayId] = { preset: 'custom', customBg: result.url, bgDim: state.config.theme.bgDim };
    } else {
      backgrounds[displayId].preset = 'custom';
      backgrounds[displayId].customBg = result.url;
    }
  } else {
    state.config.theme.preset = 'custom';
    state.config.theme.customBg = result.url;
  }
  refreshTheme();
  renderCanvas(true);
  renderInspector();
  scheduleSave();
  toast('背景壁纸已更新');
}

function clearBackground(forScreen = false) {
  const fallback = builtinWallpaperRef(WALLPAPERS[0].id);
  if (forScreen) {
    const displayId = displayIdForPreview();
    if (displayId) {
      state.config.screen.backgrounds[displayId] = {
        preset: 'custom',
        customBg: fallback,
        bgDim: state.config.theme.bgDim
      };
    }
  } else {
    state.config.theme.preset = 'custom';
    state.config.theme.customBg = fallback;
  }
  refreshTheme();
  renderCanvas(true);
  renderInspector();
  scheduleSave();
}

function toggleScreenBackground() {
  const displayId = displayIdForPreview();
  if (!displayId) return;
  const backgrounds = state.config.screen.backgrounds;
  const current = backgrounds[displayId];
  if (current && current.preset !== 'inherit') {
    backgrounds[displayId] = { preset: 'inherit', customBg: null, bgDim: state.config.theme.bgDim };
  } else {
    backgrounds[displayId] = {
      preset: 'custom',
      customBg: state.config.theme.customBg || builtinWallpaperRef(WALLPAPERS[0].id),
      bgDim: state.config.theme.bgDim
    };
  }
  renderCanvas(true);
  renderInspector();
  scheduleSave();
}

function selectDisplay(id) {
  state.config.screen.target = id === 'auto' ? 'auto' : String(id);
  const display = state.displays.find((d) => String(d.id) === String(id));
  if (display) state.activeDisplayId = String(display.id);
  renderCanvas(true);
  renderInspector();
  updateSetupGate();
  scheduleSave();
}

function setScreenMode(mode) {
  state.config.screen.fullscreen = mode === 'fullscreen';
  renderInspector();
  scheduleSave();
}

function openLibrary() {
  el.libraryModal.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => el.libraryModal.classList.add('is-open'));
}

function closeLibrary() {
  el.libraryModal.classList.remove('is-open');
  document.body.classList.remove('modal-open');
  setTimeout(() => { el.libraryModal.hidden = true; }, 180);
}

function renderLibrary() {
  el.libraryGrid.innerHTML = allWidgetTypes().map((meta) => `
    <button type="button" class="library-card" data-action="add-widget" data-type="${meta.type}">
      <span class="library-ico">${icon(meta.icon)}</span>
      <span class="library-copy"><b>${meta.name}</b><span>${meta.description}</span></span>
      <span class="library-add">${icon('plus')}</span>
    </button>`).join('');
}

async function exportConfig() {
  await saveNow();
  const result = await window.monitor.exportConfig();
  if (result && result.ok) toast('配置已导出');
}

async function importConfig() {
  const result = await window.monitor.importConfig();
  if (!result || !result.ok) {
    if (result && result.error) toast('导入失败：' + result.error, 'error');
    return;
  }
  state.config = result.config;
  state.activeDisplayId = result.activeDisplayId || state.activeDisplayId;
  state.displays = result.displays || state.displays;
  if (Array.isArray(result.extensions)) {
    state.extensions = result.extensions;
    setExtensionPacks(state.extensions);
    renderLibrary();
  }
  state.selectedId = null;
  renderAll();
  setSaveState('saved', '已导入');
  toast('布局 / 扩展导入成功');
}

async function importExtension() {
  const result = await window.monitor.importExtension();
  if (!result || !result.ok) {
    if (result && result.error) toast('扩展导入失败：' + result.error, 'error');
    return;
  }
  state.extensions = result.extensions || state.extensions;
  setExtensionPacks(state.extensions);
  renderLibrary();
  renderInspector();
  toast('扩展已安装');
}

async function reloadExtensions() {
  const result = await window.monitor.getExtensions();
  state.extensions = (result && result.extensions) || [];
  setExtensionPacks(state.extensions);
  renderLibrary();
  renderInspector();
  refreshTheme();
  toast('扩展已重新载入');
}

async function removeExtension(id) {
  if (!id || !window.confirm('移除这个扩展？使用它的自定义组件会显示为缺失。')) return;
  const result = await window.monitor.removeExtension(id);
  if (!result || !result.ok) {
    toast('扩展移除失败', 'error');
    return;
  }
  state.extensions = result.extensions || [];
  setExtensionPacks(state.extensions);
  renderLibrary();
  renderInspector();
  refreshTheme();
  toast('扩展已移除');
}

async function resetAll() {
  if (!window.confirm('恢复所有设置到初始状态？包括布局、外观与行为。')) return;
  const result = await window.monitor.resetConfig();
  state.config = result.config;
  state.activeDisplayId = result.activeDisplayId || state.activeDisplayId;
  state.displays = result.displays || state.displays;
  state.selectedId = null;
  state.history = [];
  state.redo = [];
  renderAll();
  setSaveState('saved', '已重置');
  toast('全部设置已恢复默认');
}

async function quitApp() {
  await saveNow();
  await window.monitor.quit();
}

/* ------------------------------------------------------------------ */
/* Canvas interaction                                                  */
/* ------------------------------------------------------------------ */

function snapValue(value, enabled, step) {
  if (!enabled || !step) return Math.round(value);
  return Math.round(value / step) * step;
}

function beginDrag(event, wrapper, mode, dir = '') {
  if (event.button !== 0) return;
  const widget = state.config.widgets.find((w) => w.id === wrapper.dataset.id);
  if (!widget) return;
  event.preventDefault();
  selectWidget(widget.id, true);
  pushHistory();
  state.drag = {
    mode,
    dir,
    widget,
    startX: event.clientX,
    startY: event.clientY,
    origin: { x: widget.x, y: widget.y, w: widget.w, h: widget.h },
    aspect: Math.max(0.05, widget.w / widget.h),
    moved: false
  };
  document.body.classList.add('is-dragging');
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
}

function onDragMove(event) {
  const drag = state.drag;
  if (!drag) return;
  const scale = state.scale || 1;
  const dx = (event.clientX - drag.startX) / scale;
  const dy = (event.clientY - drag.startY) / scale;
  if (Math.abs(dx) > 0.4 || Math.abs(dy) > 0.4) drag.moved = true;
  const widget = drag.widget;
  const snap = state.config.layout.snap;
  const useSnap = snap > 0 && !event.altKey;
  const origin = drag.origin;

  if (drag.mode === 'move') {
    widget.x = clamp(snapValue(origin.x + dx, useSnap, snap), 0, DESIGN_W - widget.w);
    widget.y = clamp(snapValue(origin.y + dy, useSnap, snap), 0, DESIGN_H - widget.h);
  } else {
    const aspect = drag.aspect;
    const dir = drag.dir;
    const minW = Math.max(160, 100 * aspect);
    let left = origin.x;
    let top = origin.y;
    let width = origin.w;
    let height = origin.h;

    if (dir === 'e' || dir === 'w') {
      const centerY = origin.y + origin.h / 2;
      const maxH = Math.min(centerY, DESIGN_H - centerY) * 2;
      const maxWByX = dir === 'e' ? DESIGN_W - origin.x : origin.x + origin.w;
      const maxW = Math.min(maxWByX, maxH * aspect);
      let rawW = origin.w + (dir === 'e' ? dx : -dx);
      rawW = clamp(rawW, Math.min(minW, maxW), maxW);
      if (useSnap && snap > 0) rawW = clamp(snapValue(rawW, true, snap), Math.min(minW, maxW), maxW);
      width = rawW;
      height = width / aspect;
      left = dir === 'e' ? origin.x : origin.x + origin.w - width;
      top = centerY - height / 2;
    } else if (dir === 'n' || dir === 's') {
      const centerX = origin.x + origin.w / 2;
      const maxW = Math.min(centerX, DESIGN_W - centerX) * 2;
      const maxHByY = dir === 's' ? DESIGN_H - origin.y : origin.y + origin.h;
      const maxH = Math.min(maxHByY, maxW / aspect);
      const minH = Math.max(100, 160 / aspect);
      let rawH = origin.h + (dir === 's' ? dy : -dy);
      rawH = clamp(rawH, Math.min(minH, maxH), maxH);
      if (useSnap && snap > 0) rawH = clamp(snapValue(rawH, true, snap), Math.min(minH, maxH), maxH);
      height = rawH;
      width = height * aspect;
      top = dir === 's' ? origin.y : origin.y + origin.h - height;
      left = centerX - width / 2;
    } else {
      const east = dir.includes('e');
      const south = dir.includes('s');
      const anchorX = east ? origin.x : origin.x + origin.w;
      const anchorY = south ? origin.y : origin.y + origin.h;
      const maxWByX = east ? DESIGN_W - anchorX : anchorX;
      const maxHByY = south ? DESIGN_H - anchorY : anchorY;
      const maxW = Math.min(maxWByX, maxHByY * aspect);
      const minH = Math.max(100, 160 / aspect);
      const rawW = east ? origin.w + dx : origin.w - dx;
      const rawH = south ? origin.h + dy : origin.h - dy;
      const widthChange = Math.abs(rawW - origin.w);
      const heightChange = Math.abs(rawH - origin.h) * aspect;
      if (widthChange >= heightChange) {
        let nextW = clamp(rawW, Math.min(minW, maxW), maxW);
        if (useSnap && snap > 0) nextW = clamp(snapValue(nextW, true, snap), Math.min(minW, maxW), maxW);
        width = nextW;
        height = width / aspect;
      } else {
        const maxH = Math.min(maxHByY, maxWByX / aspect);
        let nextH = clamp(rawH, Math.min(minH, maxH), maxH);
        if (useSnap && snap > 0) nextH = clamp(snapValue(nextH, true, snap), Math.min(minH, maxH), maxH);
        height = nextH;
        width = height * aspect;
      }
      left = east ? anchorX : anchorX - width;
      top = south ? anchorY : anchorY - height;
    }

    width = Math.max(160, Math.round(width));
    height = Math.max(100, Math.round(height));
    widget.w = width;
    widget.h = height;
    widget.x = Math.round(clamp(left, 0, DESIGN_W - width));
    widget.y = Math.round(clamp(top, 0, DESIGN_H - height));
  }
  const wrapper = state.widgets.get(widget.id)?.wrapper;
  if (wrapper) {
    wrapper.style.left = `${widget.x}px`;
    wrapper.style.top = `${widget.y}px`;
    wrapper.style.width = `${widget.w}px`;
    wrapper.style.height = `${widget.h}px`;
  }
  const widgetApi = state.widgets.get(widget.id);
  if (widgetApi && widgetApi.setBounds) widgetApi.setBounds(widget.w, widget.h);
  refreshGeometryFields(widget);
}

function endDrag() {
  if (!state.drag) return;
  const moved = state.drag.moved;
  state.drag = null;
  document.body.classList.remove('is-dragging');
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', endDrag);
  window.removeEventListener('pointercancel', endDrag);
  if (moved) scheduleSave();
  else state.history.pop();
}

/* ------------------------------------------------------------------ */
/* Selection & keyboard                                                */
/* ------------------------------------------------------------------ */

function selectWidget(id, render = true) {
  state.selectedId = id;
  applySelection();
  if (render) renderInspector();
}

function deleteSelected() {
  if (state.selectedId) deleteWidget(state.selectedId);
}

function nudgeSelected(dx, dy) {
  const widget = selectedWidget();
  if (!widget) return;
  widget.x = clamp(widget.x + dx, 0, DESIGN_W - widget.w);
  widget.y = clamp(widget.y + dy, 0, DESIGN_H - widget.h);
  syncGeometry();
  scheduleSave();
  const xField = qs(`[data-geometry="x"][data-id="${widget.id}"]`);
  const yField = qs(`[data-geometry="y"][data-id="${widget.id}"]`);
  if (xField) xField.value = widget.x;
  if (yField) yField.value = widget.y;
}

/* ------------------------------------------------------------------ */
/* Event binding                                                       */
/* ------------------------------------------------------------------ */

function bindEvents() {
  el.tabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tab]');
    if (!button) return;
    state.tab = button.dataset.tab;
    renderTabs();
    renderInspector();
    if (state.tab === 'appearance' || state.tab === 'screen') requestAnimationFrame(fitCanvas);
  });

  el.inspector.addEventListener('input', (event) => {
    const target = event.target;
    if (target.matches('[data-path]')) applyPathField(target);
    if (target.matches('[data-geometry]')) applyGeometryField(target);
    if (target.matches('[data-widget-field]')) applyWidgetField(target);
  });

  el.inspector.addEventListener('change', (event) => {
    const target = event.target;
    if (target.matches('select[data-path]')) {
      applyPathField(target);
      renderInspector();
    }
    if (target.matches('[data-widget-field="label"]')) applyWidgetField(target);
    if (target.matches('[data-widget-props]')) applyWidgetProps(target);
  });

  el.inspector.addEventListener('click', async (event) => {
    const toggle = event.target.closest('[data-toggle]');
    if (toggle) {
      applyToggle(toggle.dataset.toggle);
      return;
    }
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    const id = actionEl.dataset.id;
    if (action === 'select-widget') {
      selectWidget(id);
    } else if (action === 'toggle-visible') {
      event.stopPropagation();
      const widget = state.config.widgets.find((w) => w.id === id);
      if (widget) {
        pushHistory();
        widget.enabled = !widget.enabled;
        renderCanvas(true);
        renderInspector();
        scheduleSave();
      }
    } else if (action === 'deselect') {
      selectWidget(null);
    } else if (action === 'delete-widget') {
      deleteWidget(id);
    } else if (action === 'duplicate-widget') {
      duplicateWidget(id);
    } else if (action === 'layer-up') {
      moveLayer(id, 'up');
    } else if (action === 'layer-down') {
      moveLayer(id, 'down');
    } else if (action === 'layer-top') {
      moveLayer(id, 'top');
    } else if (action === 'layer-bottom') {
      moveLayer(id, 'bottom');
    } else if (action === 'clear-accent') {
      const widget = state.config.widgets.find((w) => w.id === id);
      if (widget) {
        widget.accent = null;
        renderCanvas(true);
        renderInspector();
        scheduleSave();
      }
    } else if (action === 'open-library') {
      openLibrary();
    } else if (action === 'reset-layout') {
      resetLayout();
    } else if (action === 'open-wallpapers') {
      openWallpaperGallery('global');
    } else if (action === 'open-screen-wallpapers') {
      openWallpaperGallery('screen');
    } else if (action === 'apply-wallpaper') {
      applyWallpaperChoice(actionEl.dataset.kind, actionEl.dataset.id);
    } else if (action === 'pick-bg') {
      pickBackground(false);
    } else if (action === 'clear-bg') {
      clearBackground(false);
    } else if (action === 'pick-screen-bg') {
      pickBackground(true);
    } else if (action === 'clear-screen-bg') {
      const displayId = displayIdForPreview();
      const bg = displayId ? state.config.screen.backgrounds[displayId] : null;
      if (bg) {
        bg.customBg = null;
        bg.preset = 'inherit';
      }
      renderCanvas(true);
      renderInspector();
      scheduleSave();
    } else if (action === 'reset-appearance') {
      resetAppearance();
    } else if (action === 'select-display') {
      selectDisplay(actionEl.dataset.id);
    } else if (action === 'set-screen-mode') {
      setScreenMode(actionEl.dataset.value);
    } else if (action === 'refresh-displays') {
      const result = await window.monitor.getDisplays();
      state.displays = result.displays || state.displays;
      state.activeDisplayId = result.activeDisplayId || state.activeDisplayId;
      renderCanvas(true);
      renderInspector();
      toast('显示器列表已刷新');
    } else if (action === 'open-dashboard') {
      closeSettingsAndShowDashboard();
    } else if (action === 'set-refresh') {
      state.config.behavior.refreshMs = Number(actionEl.dataset.value);
      renderInspector();
      scheduleSave();
    } else if (action === 'export-config') {
      exportConfig();
    } else if (action === 'import-config') {
      importConfig();
    } else if (action === 'import-extension') {
      importExtension();
    } else if (action === 'open-extensions') {
      window.monitor.openExtensions();
    } else if (action === 'open-extension-examples') {
      if (window.monitor.openExtensionExamples) window.monitor.openExtensionExamples();
      else window.monitor.openExtensions();
    } else if (action === 'reload-extensions') {
      reloadExtensions();
    } else if (action === 'remove-extension') {
      removeExtension(actionEl.dataset.id);
    } else if (action === 'apply-motion') {
      await saveNow();
      refreshTheme();
      toast('动画设置已应用');
    } else if (action === 'open-data') {
      window.monitor.openUserData();
    } else if (action === 'reset-all') {
      resetAll();
    } else if (action === 'quit-app') {
      quitApp();
    } else if (action === 'add-widget') {
      addWidget(actionEl.dataset.type);
    } else if (action === 'deselect-canvas') {
      selectWidget(null);
    } else if (action === 'set-snap') {
      state.config.layout.snap = Number(actionEl.dataset.value);
      renderOverlays();
      renderInspector();
      scheduleSave();
    }
  });

  el.previewWidgets.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const handle = event.target.closest('.edit-handle');
    const wrapper = event.target.closest('.edit-widget');
    if (!wrapper) {
      if (!event.target.closest('.widget')) selectWidget(null);
      return;
    }
    if (handle) beginDrag(event, wrapper, 'resize', handle.dataset.dir);
    else beginDrag(event, wrapper, 'move');
  });

  el.previewWidgets.addEventListener('pointerdown', (event) => {
    if (event.target === el.previewWidgets) selectWidget(null);
  });

  el.artboard.addEventListener('pointerdown', (event) => {
    if (event.target === el.artboard || event.target === el.previewScene) selectWidget(null);
  });

  qsa('[data-action]', el.libraryModal).forEach((node) => {
    node.addEventListener('click', () => {});
  });

  el.libraryGrid.addEventListener('click', (event) => {
    const card = event.target.closest('[data-action="add-widget"]');
    if (card) addWidget(card.dataset.type);
  });

  document.getElementById('library-close').addEventListener('click', closeLibrary);
  document.getElementById('btn-add').addEventListener('click', openLibrary);
  el.libraryModal.addEventListener('click', (event) => {
    if (event.target === el.libraryModal) closeLibrary();
  });

  document.getElementById('btn-grid').addEventListener('click', () => {
    state.config.layout.showGrid = !state.config.layout.showGrid;
    renderOverlays();
    syncToolbar();
    scheduleSave();
  });

  document.getElementById('btn-snap').addEventListener('click', () => {
    state.config.layout.snap = state.config.layout.snap ? 0 : 8;
    renderOverlays();
    syncToolbar();
    renderInspector();
    scheduleSave();
  });

  document.getElementById('btn-fit').addEventListener('click', () => requestAnimationFrame(fitCanvas));

  document.getElementById('btn-open-dashboard').addEventListener('click', closeSettingsAndShowDashboard);
  document.getElementById('btn-done').addEventListener('click', closeSettingsAndShowDashboard);
  el.setupGateDefault.addEventListener('click', closeSettingsAndShowDashboard);
  el.setupGateNew.addEventListener('click', enableCustomLayout);
  el.setupGateSwitch.addEventListener('click', async () => {
    if (window.monitor.restartSetup) await window.monitor.restartSetup();
  });

  document.getElementById('win-min').addEventListener('click', () => window.monitor.minimize());
  document.getElementById('win-max').addEventListener('click', () => window.monitor.maximize());
  document.getElementById('win-close').addEventListener('click', async () => {
    await saveNow();
    window.monitor.closeSettings();
  });

  document.querySelector('.studio-bar').addEventListener('dblclick', (event) => {
    if (event.target.closest('button')) return;
    window.monitor.maximize();
  });

  window.addEventListener('keydown', (event) => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (event.key === 'Escape') {
      if (!el.wallpaperModal.hidden) { closeWallpaperGallery(); return; }
      if (!el.libraryModal.hidden) { closeLibrary(); return; }
      if (state.selectedId) { selectWidget(null); return; }
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveNow();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      if (typing) return;
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (typing) return;
    if (!state.selectedId) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      deleteSelected();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      duplicateWidget(state.selectedId);
    } else if (event.key.startsWith('Arrow')) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      if (event.key === 'ArrowLeft') nudgeSelected(-step, 0);
      if (event.key === 'ArrowRight') nudgeSelected(step, 0);
      if (event.key === 'ArrowUp') nudgeSelected(0, -step);
      if (event.key === 'ArrowDown') nudgeSelected(0, step);
    }
  });

  el.wallpaperGrid.addEventListener('click', (event) => {
    const card = event.target.closest('[data-action="apply-wallpaper"]');
    if (card) applyWallpaperChoice(card.dataset.kind, card.dataset.id);
  });
  document.getElementById('wallpaper-close').addEventListener('click', closeWallpaperGallery);
  document.getElementById('wallpaper-done').addEventListener('click', closeWallpaperGallery);
  document.getElementById('wallpaper-upload').addEventListener('click', async () => {
    await pickBackground(state.wallpaperTarget === 'screen');
    renderWallpaperGallery();
  });
  document.getElementById('wallpaper-clear').addEventListener('click', () => {
    clearBackground(state.wallpaperTarget === 'screen');
    renderWallpaperGallery();
  });
  document.getElementById('wallpaper-global').addEventListener('click', () => {
    if (state.wallpaperTarget === 'screen') {
      const id = state.wallpaperDisplayId;
      if (id) state.config.screen.backgrounds[id] = { preset: 'inherit', customBg: null, bgDim: state.config.theme.bgDim };
      refreshTheme();
      renderCanvas(true);
      renderInspector();
      renderWallpaperGallery();
      scheduleSave();
      toast('当前屏幕已跟随全局背景');
    }
  });
  el.wallpaperModal.addEventListener('click', (event) => {
    if (event.target === el.wallpaperModal) closeWallpaperGallery();
  });
  new ResizeObserver(() => requestAnimationFrame(fitCanvas)).observe(el.canvasViewport);
}

async function closeSettingsAndShowDashboard() {
  state.config.setup = state.config.setup || {};
  state.config.setup.completed = true;
  await saveNow();
  // Create/show the dashboard first. Closing the settings window while it is
  // the only window would otherwise trigger window-all-closed and quit the app
  // before the delayed show request could run.
  await window.monitor.showDashboard();
  await window.monitor.closeSettings();
}

/* ------------------------------------------------------------------ */
/* First-run default layout gate                                       */
/* ------------------------------------------------------------------ */

function updateSetupGate() {
  if (!el.setupGate) return;
  const mode = state.config?.setup?.mode === 'custom' ? 'custom' : 'default';
  const visible = mode === 'default';
  el.setupGate.hidden = !visible;
  document.body.classList.toggle('is-default-layout', visible);
  if (!visible) return;
  const display = previewDisplay();
  if (el.setupGateDisplay) {
    el.setupGateDisplay.textContent = display
      ? `${display.primary ? '主屏' : '副屏'} · ${display.label}`
      : '当前屏幕';
  }
  if (el.setupGateDefault) {
    el.setupGateDefault.textContent = state.config.setup?.completed
      ? '继续使用默认布局'
      : '应用默认布局';
  }
}

function enableCustomLayout() {
  state.config.setup = state.config.setup || {};
  state.config.setup.mode = 'custom';
  document.body.classList.remove('is-default-layout');
  if (el.setupGate) el.setupGate.hidden = true;
  scheduleSave();
  renderInspector();
  toast('已新建自定义布局，可以开始编辑');
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  renderLibrary();
  bindEvents();
  try {
    const bootData = await window.monitor.bootstrap();
    state.config = clone(bootData.config);
    state.defaults = clone(bootData.defaults || bootData.config);
    state.displays = bootData.displays || [];
    state.activeDisplayId = bootData.activeDisplayId;
    state.autostartStatus = bootData.autostart || null;
    state.system = bootData.system || {};
    state.extensions = bootData.extensions || [];
    setExtensionPacks(state.extensions);
    renderLibrary();
    state.version = bootData.version || '1.0.0';
    el.version.textContent = `v${state.version}`;
    document.body.style.setProperty('--studio-accent', state.config.theme.accent);
    renderAll();
    updateSetupGate();
    const metrics = await window.monitor.getMetrics();
    if (metrics) updateMetrics(metrics);
    setSaveState('saved', '已同步');
  } catch (error) {
    console.error(error);
    el.inspector.innerHTML = `<div class="inspector-loading">画布载入失败：${escapeHtml(error.message)}</div>`;
    return;
  }

  if (window.monitor.onExtensions) {
    window.monitor.onExtensions(({ extensions }) => {
      state.extensions = extensions || [];
      setExtensionPacks(state.extensions);
      renderLibrary();
      if (state.tab === 'extensions') renderInspector();
      if (state.config) refreshTheme();
    });
  }
  window.monitor.onMetrics(updateMetrics);
  if (window.monitor.onMedia) window.monitor.onMedia(updateMedia);
  window.monitor.onDisplays(({ displays, activeDisplayId }) => {
    state.displays = displays || state.displays;
    state.activeDisplayId = activeDisplayId || state.activeDisplayId;
    syncToolbar();
    if (state.tab === 'screen') renderInspector();
    refreshTheme();
  });
  window.monitor.onConfig(({ config, activeDisplayId }) => {
    if (Date.now() < state.ignoreUntil) return;
    if (!config) return;
    state.config = config;
    if (activeDisplayId) state.activeDisplayId = activeDisplayId;
    renderAll();
    updateSetupGate();
    setSaveState('saved', '已同步');
  });

  setInterval(tick, 1000);
  requestAnimationFrame(fitCanvas);
}

boot();
