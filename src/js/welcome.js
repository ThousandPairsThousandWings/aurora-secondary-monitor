const el = {
  displays: document.getElementById('welcome-displays'),
  empty: document.getElementById('welcome-empty'),
  refresh: document.getElementById('welcome-refresh'),
  close: document.getElementById('welcome-close'),
  quit: document.getElementById('welcome-quit'),
  settings: document.getElementById('welcome-settings'),
  defaultBtn: document.getElementById('welcome-default'),
  note: document.getElementById('welcome-note-copy'),
  status: document.getElementById('welcome-status')
};

const state = {
  boot: null,
  displays: [],
  selectedId: null,
  busy: false,
  statusTimer: null
};

function monitorRatio(display) {
  const width = display?.bounds?.width || 16;
  const height = display?.bounds?.height || 9;
  return Math.max(0.8, Math.min(2.6, width / height));
}

function preferredDisplay(displays, config) {
  if (!displays.length) return null;
  const target = config?.screen?.target;
  if (target && target !== 'auto') {
    const explicit = displays.find((display) => String(display.id) === String(target));
    if (explicit) return explicit;
  }
  const secondary = displays
    .filter((display) => !display.primary)
    .sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height))[0];
  return secondary || displays.find((display) => display.primary) || displays[0];
}

function renderDisplays() {
  el.empty.hidden = state.displays.length > 0;
  el.displays.innerHTML = state.displays.map((display) => {
    const selected = String(display.id) === String(state.selectedId);
    const role = display.primary ? '主屏' : '副屏';
    const scale = Number.isFinite(display.scaleFactor) ? `${Math.round(display.scaleFactor * 100)}%` : '';
    const meta = `${role} · ${display.bounds.width} × ${display.bounds.height}${scale ? ` · ${scale} 缩放` : ''}`;
    return `
      <button type="button" class="welcome-display-card ${selected ? 'is-selected' : ''}"
        data-display-id="${String(display.id)}" aria-pressed="${selected}">
        <span class="welcome-monitor" style="width:${Math.round(58 + monitorRatio(display) * 14)}px">
          <span>${display.index + 1}</span>
        </span>
        <span class="welcome-display-copy">
          <b>${escapeHtml(display.label || `显示器 ${display.index + 1}`)}</b>
          <em>${meta}</em>
          <span class="welcome-display-tag">${role}${display.internal ? ' · 内置' : ''}</span>
        </span>
      </button>`;
  }).join('');
  updateButtons();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}

function updateButtons() {
  const disabled = !state.selectedId || state.busy;
  el.settings.disabled = disabled;
  el.defaultBtn.disabled = disabled;
  el.settings.textContent = state.busy ? '处理中…' : '进入设置';
}

function selectDisplay(id) {
  if (state.busy) return;
  state.selectedId = String(id);
  renderDisplays();
}

function showStatus(message) {
  clearTimeout(state.statusTimer);
  el.status.textContent = message;
  el.status.classList.add('is-visible');
  state.statusTimer = setTimeout(() => el.status.classList.remove('is-visible'), 3200);
}

function setBusy(busy) {
  state.busy = busy;
  el.refresh.disabled = busy;
  updateButtons();
}

async function loadDisplays({ keepSelection = true } = {}) {
  try {
    const result = await window.monitor.getDisplays();
    const displays = result.displays || [];
    const current = keepSelection && state.selectedId
      ? displays.find((display) => String(display.id) === String(state.selectedId))
      : null;
    state.displays = displays;
    state.selectedId = current ? String(current.id) : String(preferredDisplay(displays, state.boot?.config)?.id || '');
    renderDisplays();
  } catch (error) {
    state.displays = [];
    state.selectedId = null;
    renderDisplays();
    showStatus('显示器读取失败：' + (error.message || error));
  }
}

async function useDefaultLayout() {
  if (!state.selectedId || state.busy) return;
  const custom = state.boot?.config?.setup?.mode === 'custom';
  if (custom && !window.confirm('使用默认布局会重置当前组件、外观和壁纸，确定继续吗？')) return;
  setBusy(true);
  try {
    await window.monitor.useDefaultSetup(state.selectedId);
  } catch (error) {
    setBusy(false);
    showStatus('应用失败：' + (error.message || error));
  }
}

async function openSettings() {
  if (!state.selectedId || state.busy) return;
  setBusy(true);
  try {
    await window.monitor.openSetupSettings(state.selectedId);
  } catch (error) {
    setBusy(false);
    showStatus('打开设置失败：' + (error.message || error));
  }
}

async function boot() {
  el.displays.addEventListener('click', (event) => {
    const card = event.target.closest('[data-display-id]');
    if (card) selectDisplay(card.dataset.displayId);
  });
  el.refresh.addEventListener('click', () => loadDisplays({ keepSelection: true }));
  el.settings.addEventListener('click', openSettings);
  el.defaultBtn.addEventListener('click', useDefaultLayout);
  el.close.addEventListener('click', () => {
    if (window.monitor?.closeWelcome) window.monitor.closeWelcome();
    else window.close();
  });
  el.quit.addEventListener('click', () => {
    if (window.monitor?.quit) window.monitor.quit();
    else window.close();
  });

  try {
    state.boot = await window.monitor.bootstrap();
  } catch (error) {
    showStatus('程序初始化失败：' + (error.message || error));
  }
  const custom = state.boot?.config?.setup?.mode === 'custom';
  if (custom) {
    el.note.textContent = '当前已有自定义布局。使用默认布局会重置现有配置；点击“进入设置”可以保留当前布局，并在此基础上继续修改。';
  }
  await loadDisplays({ keepSelection: false });
}

boot();
