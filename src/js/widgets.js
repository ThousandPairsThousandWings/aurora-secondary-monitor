import { icon } from './icons.js';
import { createCustomWidget, customWidgetDef, extensionWidgetTypes } from './extensions.js';
import {
  animateNumber, clamp, escapeHtml, fmtBytes, fmtDate, fmtDateTime, fmtDuration,
  fmtRate, fmtTemp, fmtClock, formatFrequency, heatLabel,
  rateParts, setText, shortAdapter, smoothPath
} from './format.js';

export const WIDGET_TYPES = [
  {
    type: 'header', name: '状态总览', en: 'STATUS BAR', icon: 'header',
    width: 1488, height: 88, accent: 'accent',
    description: '主机名、系统、时钟与整机健康状态'
  },
  {
    type: 'cpu', name: '处理器', en: 'CPU LOAD', icon: 'cpu',
    width: 448, height: 334, accent: 'accent',
    description: '总占用率、实时频率、每核心负载与温度'
  },
  {
    type: 'gpu', name: '显卡', en: 'GPU LOAD', icon: 'gpu',
    width: 448, height: 334, accent: 'accent2',
    description: 'GPU 负载、显存占用、温度、功耗与频率'
  },
  {
    type: 'music', name: '正在播放', en: 'NOW PLAYING', icon: 'music',
    width: 572, height: 100, accent: 'lavender',
    description: '读取系统媒体会话：专辑封面、歌名、歌手与进度'
  },
  {
    type: 'memory', name: '内存', en: 'MEMORY', icon: 'memory',
    width: 248, height: 334, accent: 'mint',
    description: '物理内存占用与可用余量'
  },
  {
    type: 'thermal', name: '温度', en: 'THERMALS', icon: 'thermal',
    width: 296, height: 334, accent: 'rose',
    description: '处理器与显卡温度、散热状态'
  },
  {
    type: 'network', name: '网络吞吐', en: 'NETWORK I/O', icon: 'network',
    width: 528, height: 354, accent: 'accent',
    description: '实时下载 / 上传速率与连接信息'
  },
  {
    type: 'disk', name: '磁盘读写', en: 'DISK I/O', icon: 'disk',
    width: 400, height: 354, accent: 'amber',
    description: '磁盘实时读取 / 写入吞吐'
  },
  {
    type: 'storage', name: '存储空间', en: 'STORAGE', icon: 'storage',
    width: 256, height: 354, accent: 'accent2',
    description: '各磁盘卷的容量占用与可用空间'
  },
  {
    type: 'uptime', name: '运行时长', en: 'UPTIME', icon: 'uptime',
    width: 256, height: 354, accent: 'sky',
    description: '系统连续运行时长与开机时间'
  }
];

export const WIDGET_MAP = new Map(WIDGET_TYPES.map((item) => [item.type, item]));

const TYPE_ACCENTS = {
  mint: '#5eead4',
  rose: '#fb7185',
  amber: '#fbbf24',
  sky: '#7dd3fc',
  lavender: '#f0abfc'
};

export function allWidgetTypes() {
  return [...WIDGET_TYPES, ...extensionWidgetTypes()];
}

export function metaFor(type) {
  return WIDGET_MAP.get(type) || customWidgetDef(type) || WIDGET_TYPES[1];
}

export function accentFor(type, config, widget) {
  if (widget && widget.accent) return widget.accent;
  const meta = metaFor(type);
  const theme = (config && config.theme) || {};
  if (meta.accent === 'accent') return theme.accent || '#66e3ff';
  if (meta.accent === 'accent2') return theme.accent2 || '#a78bfa';
  return TYPE_ACCENTS[meta.accent] || theme.accent || '#66e3ff';
}

function rgbParts(hex) {
  const value = String(hex).replace('#', '');
  const num = parseInt(value.length === 3 ? value.split('').map((c) => c + c).join('') : value, 16);
  if (!Number.isFinite(num)) return [102, 227, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function applyAccent(el, accent) {
  const [r, g, b] = rgbParts(accent);
  el.style.setProperty('--a', accent);
  el.style.setProperty('--a-rgb', `${r}, ${g}, ${b}`);
  el.style.setProperty('--a-soft', `rgba(${r}, ${g}, ${b}, 0.18)`);
  el.style.setProperty('--a-fade', `rgba(${r}, ${g}, ${b}, 0.34)`);
  el.style.setProperty('--a-ghost', `rgba(${r}, ${g}, ${b}, 0.07)`);
}

function headMarkup(meta, title, badge = '') {
  return `
    <div class="w-head">
      <div class="w-ident">
        <span class="w-ico">${icon(meta.icon)}</span>
        <span class="w-heading">
          <span class="w-title">${escapeHtml(title)}</span>
          <span class="w-en">${meta.en}</span>
        </span>
      </div>
      <div class="w-head-right">
        <span class="alert-mark">${icon('bolt')}</span>
        <span class="w-badge" data-badge>${escapeHtml(badge)}</span>
      </div>
    </div>`;
}

function ringMarkup(extraClass = '') {
  return `
    <div class="ring ${extraClass}" data-ring>
      <svg class="ring-svg" viewBox="0 0 140 140" aria-hidden="true">
        <circle class="ring-halo" cx="70" cy="70" r="63"></circle>
        <circle class="ring-track" cx="70" cy="70" r="56"></circle>
        <circle class="ring-progress" cx="70" cy="70" r="56" stroke-dasharray="351.86" stroke-dashoffset="351.86"></circle>
        <circle class="ring-tick" cx="70" cy="70" r="63"></circle>
      </svg>
      <div class="ring-center" data-center></div>
    </div>`;
}

function sparkMarkup(extra = '') {
  return `
    <div class="spark-wrap ${extra}" data-chart>
      <svg class="spark" viewBox="0 0 300 90" preserveAspectRatio="none" aria-hidden="true">
        <path class="spark-grid" d="M0,22.5H300M0,45H300M0,67.5H300"></path>
        <path class="spark-area" data-area d=""></path>
        <path class="spark-line" data-line d=""></path>
      </svg>
    </div>`;
}

function setRing(el, percent) {
  if (!el) return;
  const circle = el.querySelector('.ring-progress');
  const pct = clamp(Number(percent) || 0, 0, 100);
  const circumference = 2 * Math.PI * 56;
  if (circle) circle.style.strokeDashoffset = String(circumference * (1 - pct / 100));
  el.style.setProperty('--pct', String(pct));
}

class History {
  constructor(limit = 64) {
    this.limit = limit;
    this.values = [];
    this.key = null;
  }

  push(key, value) {
    if (key === null || key === undefined) return;
    if (this.key === key) return;
    this.key = key;
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return;
    this.values.push(Number(value));
    if (this.values.length > this.limit) this.values.shift();
  }

  set(values) {
    this.values = values.slice(-this.limit);
  }
}

function paintSpark(wrap, values, max, areaSelector = '[data-area]', lineSelector = '[data-line]') {
  if (!wrap) return;
  const line = wrap.querySelector(lineSelector);
  const area = wrap.querySelector(areaSelector);
  if (!line || !area) return;
  const clean = values.filter((v) => Number.isFinite(Number(v)));
  if (clean.length < 2) {
    line.setAttribute('d', '');
    area.setAttribute('d', '');
    return;
  }
  const bounds = Math.max(Number(max) || 1, 1);
  const path = smoothPath(clean, 300, 90, bounds, 8);
  line.setAttribute('d', path.line);
  area.setAttribute('d', path.area);
}

function avg(values) {
  if (!values || !values.length) return 0;
  return values.reduce((sum, value) => sum + (Number(value) || 0), 0) / values.length;
}

function aggregateCores(perCore, maxBars = 22) {
  const values = (perCore || []).map((value) => clamp(Number(value) || 0, 0, 100));
  if (values.length <= maxBars) return values;
  const factor = values.length / maxBars;
  const grouped = [];
  for (let i = 0; i < maxBars; i += 1) {
    const slice = values.slice(Math.floor(i * factor), Math.floor((i + 1) * factor) || Math.floor(i * factor) + 1);
    grouped.push(avg(slice));
  }
  return grouped;
}

function makeCard(widget, config, options = {}) {
  const meta = metaFor(widget.type);
  const accent = accentFor(widget.type, config, widget);
  const el = document.createElement('div');
  el.className = `widget widget-${widget.type}${options.preview ? ' is-preview' : ''}`;
  el.dataset.widgetId = widget.id;
  el.dataset.type = widget.type;
  applyAccent(el, accent);
  return { el, meta, accent };
}

export function refreshWidgetAccent(widgetEl, widget, config) {
  if (!widgetEl) return;
  applyAccent(widgetEl, accentFor(widget.type, config, widget));
}

function defaultHeadTitle(widget, meta) {
  return widget.label || meta.name;
}

function badgeFor(type, metrics) {
  if (!metrics) return '';
  switch (type) {
    case 'cpu': return `${metrics.cpu.threads} 线程`;
    case 'gpu': return metrics.gpu && /nvidia/i.test(metrics.gpu.name || '') ? 'NVIDIA' : 'GPU';
    case 'music': return metrics.media && metrics.media.active ? '媒体' : '待机';
    case 'memory': return '物理内存';
    case 'thermal': return '实时温控';
    case 'network': return metrics.net.connected ? '在线' : '离线';
    case 'disk': return 'I/O 采样';
    case 'storage': return `${(metrics.volumes || []).length} 个卷`;
    case 'uptime': return '稳定运行';
    default: return '';
  }
}

function initHeader(widget, config) {
  const { el, meta } = makeCard(widget, config);
  const shortName = escapeHtml((config.identity && config.identity.shortName) || 'AURORA');
  el.innerHTML = `
    <div class="header-inner">
      <div class="header-brand">
        <div class="brand-mark" aria-hidden="true">
          <span class="brand-core"></span>
          <span class="brand-orbit orbit-1"></span>
          <span class="brand-orbit orbit-2"></span>
        </div>
        <div class="brand-copy">
          <div class="brand-name">${shortName}<span>MONITOR</span></div>
          <div class="brand-sub">SECONDARY HARDWARE TELEMETRY</div>
        </div>
      </div>
      <div class="header-mid">
        <span class="header-chip"><i class="chip-dot"></i><b data-host>—</b></span>
        <span class="header-chip header-chip-dim">${icon('monitor')}<b data-os>—</b></span>
        <span class="header-chip header-chip-live"><i></i>LIVE</span>
      </div>
      <div class="header-right">
        <div class="health-pill" data-health><i></i><span>系统平稳</span></div>
        <div class="clock-block">
          <b data-clock>--:--:--</b>
          <span data-date>—</span>
        </div>
      </div>
    </div>`;

  const refs = {
    host: el.querySelector('[data-host]'),
    os: el.querySelector('[data-os]'),
    health: el.querySelector('[data-health]'),
    clock: el.querySelector('[data-clock]'),
    date: el.querySelector('[data-date]')
  };
  const api = {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics) return;
      if (refs.host) refs.host.textContent = metrics.host || '—';
      if (refs.os) refs.os.textContent = metrics.osName || 'Windows';
      const thresholds = config.behavior.thresholds;
      let alerts = 0;
      if (metrics.cpu.usage >= thresholds.cpu) alerts += 1;
      if (metrics.gpu.usage !== null && metrics.gpu.usage >= thresholds.gpu) alerts += 1;
      if (metrics.mem.usage >= thresholds.memory) alerts += 1;
      if ((metrics.temp.cpu ?? 0) >= thresholds.temp || (metrics.temp.gpu ?? 0) >= thresholds.temp) alerts += 1;
      if (refs.health) {
        refs.health.classList.toggle('is-warn', alerts > 0);
        refs.health.querySelector('span').textContent = alerts > 0 ? `${alerts} 项负载偏高` : '系统平稳';
      }
      el.classList.toggle('is-alert', alerts > 0 && config.behavior.alerts !== false);
      el.dataset.alerts = String(alerts);
    },
    tick() {
      if (refs.clock) refs.clock.textContent = fmtClock();
      if (refs.date) refs.date.textContent = fmtDate();
    }
  };
  api.tick();
  return api;
}

function initCpu(widget, config) {
  const { el, meta } = makeCard(widget, config);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta))}
    <div class="w-body cpu-body">
      ${ringMarkup('ring-lg').replace('<div class="ring-center" data-center></div>', `
        <div class="ring-center" data-center>
          <span class="ring-number"><b data-pct>—</b><i>%</i></span>
          <small>总占用</small>
        </div>`)}
      <div class="stat-col">
        <div class="stat"><span>实时频率</span><b data-freq>—</b></div>
        <div class="stat"><span>线程</span><b data-threads>—</b></div>
        <div class="stat"><span>温度</span><b><em data-temp>—</em><small>°C</small></b></div>
      </div>
    </div>
    <div class="core-block">
      <div class="core-label"><span>核心负载</span><b data-core-max>—</b></div>
      <div class="cores" data-cores></div>
    </div>
    ${sparkMarkup('cpu-spark')}`;

  const refs = {
    ring: el.querySelector('[data-ring]'),
    pct: el.querySelector('[data-pct]'),
    freq: el.querySelector('[data-freq]'),
    threads: el.querySelector('[data-threads]'),
    temp: el.querySelector('[data-temp]'),
    coreMax: el.querySelector('[data-core-max]'),
    cores: el.querySelector('[data-cores]'),
    chart: el.querySelector('[data-chart]'),
    badge: el.querySelector('[data-badge]')
  };
  const history = new History(64);
  let bars = [];
  const api = {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics) return;
      history.push(metrics.seq, metrics.cpu.usage);
      const usage = clamp(metrics.cpu.usage, 0, 100);
      setRing(refs.ring, usage);
      animateNumber(refs.pct, usage, (v) => String(Math.round(v)));
      if (refs.freq) refs.freq.textContent = formatFrequency(metrics.cpu.frequencyMHz);
      if (refs.threads) refs.threads.textContent = String(metrics.cpu.threads);
      if (refs.temp) refs.temp.textContent = fmtTemp(metrics.cpu.temp);
      if (refs.badge) refs.badge.textContent = badgeFor('cpu', metrics);
      const cores = aggregateCores(metrics.cpu.perCore);
      if (bars.length !== cores.length) {
        refs.cores.innerHTML = cores.map(() => '<i><span></span></i>').join('');
        bars = [...refs.cores.querySelectorAll('i > span')];
      }
      let max = 0;
      cores.forEach((value, index) => {
        max = Math.max(max, value);
        const bar = bars[index];
        if (!bar) return;
        bar.style.transform = `scaleY(${clamp(value / 100, 0.02, 1)})`;
        bar.parentElement.classList.toggle('is-hot', value >= 85);
      });
      if (refs.coreMax) refs.coreMax.textContent = `${Math.round(max)}%`;
      paintSpark(refs.chart, history.values, 100);
      const thresholds = config.behavior.thresholds;
      const alert = config.behavior.alerts !== false && (usage >= thresholds.cpu || (metrics.cpu.temp ?? 0) >= thresholds.temp);
      el.classList.toggle('is-alert', alert);
      if (refs.badge && alert) refs.badge.textContent = '高负载';
    }
  };
  return api;
}

function initGpu(widget, config) {
  const { el, meta } = makeCard(widget, config);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta))}
    <div class="w-body gpu-body">
      ${ringMarkup('ring-lg').replace('<div class="ring-center" data-center></div>', `
        <div class="ring-center" data-center>
          <span class="ring-number"><b data-pct>—</b><i>%</i></span>
          <small>GPU 负载</small>
        </div>`)}
      <div class="stat-col">
        <div class="stat"><span>温度</span><b><em data-temp>—</em><small>°C</small></b></div>
        <div class="stat"><span>功耗</span><b data-power>—</b></div>
        <div class="stat"><span>核心频率</span><b data-clock>—</b></div>
      </div>
    </div>
    <div class="vram-block">
      <div class="vram-head"><span>显存</span><b data-vram>—</b></div>
      <div class="vram-bar"><i data-vram-bar></i></div>
    </div>
    <div class="gpu-foot">
      <span class="gpu-name" data-name>—</span>
      <span class="gpu-fan" data-fan>风扇 —</span>
    </div>
    ${sparkMarkup('gpu-spark')}`;

  const refs = {
    ring: el.querySelector('[data-ring]'),
    pct: el.querySelector('[data-pct]'),
    temp: el.querySelector('[data-temp]'),
    power: el.querySelector('[data-power]'),
    clock: el.querySelector('[data-clock]'),
    vram: el.querySelector('[data-vram]'),
    vramBar: el.querySelector('[data-vram-bar]'),
    name: el.querySelector('[data-name]'),
    fan: el.querySelector('[data-fan]'),
    chart: el.querySelector('[data-chart]'),
    badge: el.querySelector('[data-badge]')
  };
  const history = new History(64);
  const api = {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics || !metrics.gpu) return;
      const gpu = metrics.gpu;
      history.push(metrics.seq, gpu.usage);
      const usage = gpu.usage === null ? 0 : clamp(gpu.usage, 0, 100);
      setRing(refs.ring, usage);
      animateNumber(refs.pct, gpu.usage, (v) => String(Math.round(v)));
      if (refs.temp) refs.temp.textContent = fmtTemp(gpu.temp);
      if (refs.power) refs.power.textContent = gpu.power === null || gpu.power === undefined ? '—' : `${gpu.power.toFixed(0)} W`;
      if (refs.clock) refs.clock.textContent = gpu.clockMHz ? `${gpu.clockMHz} MHz` : '—';
      if (refs.vram) {
        refs.vram.textContent = gpu.memUsedMiB !== null && gpu.memTotalMiB
          ? `${(gpu.memUsedMiB / 1024).toFixed(1)} / ${(gpu.memTotalMiB / 1024).toFixed(0)} GB`
          : '—';
      }
      if (refs.vramBar) refs.vramBar.style.transform = `scaleX(${clamp((gpu.memUsage || 0) / 100, 0, 1)})`;
      if (refs.name) refs.name.textContent = gpu.name || '图形处理器';
      if (refs.fan) refs.fan.textContent = gpu.fan === null || gpu.fan === undefined ? '风扇 —' : `风扇 ${Math.round(gpu.fan)}%`;
      if (refs.badge) refs.badge.textContent = badgeFor('gpu', metrics);
      paintSpark(refs.chart, history.values, 100);
      const thresholds = config.behavior.thresholds;
      const alert = config.behavior.alerts !== false && ((gpu.usage ?? 0) >= thresholds.gpu || (gpu.temp ?? 0) >= thresholds.temp);
      el.classList.toggle('is-alert', alert);
      if (refs.badge && alert) refs.badge.textContent = '高负载';
    }
  };
  return api;
}

function sourceLabel(source) {
  const value = String(source || '');
  if (!value) return '系统媒体会话';
  if (/microsoft\.edge|msedge|chrome|firefox|opera|brave/i.test(value)) return '浏览器媒体';
  if (/spotify/i.test(value)) return 'Spotify';
  if (/qqmusic|tencent/i.test(value)) return 'QQ 音乐';
  if (/cloudmusic|netease/i.test(value)) return '网易云音乐';
  if (/kugou/i.test(value)) return '酷狗音乐';
  if (/kuwo/i.test(value)) return '酷我音乐';
  if (/foobar/i.test(value)) return 'foobar2000';
  if (/potplayer|vlc/i.test(value)) return '本地播放器';
  if (/zunemusic/i.test(value)) return 'Groove 音乐';
  return value.split(/[.!]/).filter(Boolean).slice(-1)[0].replace(/[_-]/g, ' ').slice(0, 22) || '系统媒体';
}

function clockTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function initMusic(widget, config, options = {}) {
  const { el, meta } = makeCard(widget, config, options);
  el.classList.add('widget-music');
  el.classList.toggle('is-compact', Number(widget.h) < 180);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta), '媒体')}
    <div class="music-body">
      <div class="music-cover" data-cover-wrap>
        <img data-cover alt="" draggable="false">
        <span class="music-cover-fallback">${icon('music')}</span>
        <span class="music-cover-sheen"></span>
        <span class="music-eq" aria-hidden="true"><i></i><i></i><i></i></span>
      </div>
      <div class="music-content">
        <div class="music-kicker">
          <span class="music-source"><i></i><b data-source>系统媒体会话</b></span>
          <span class="music-state" data-state><i></i><span data-state-text>待机</span></span>
        </div>
        <div class="music-title" data-title>未在播放</div>
        <div class="music-artist" data-artist>打开任意音乐应用，播放后会自动识别</div>
        <div class="music-progress">
          <div class="music-bar"><i data-progress></i></div>
          <div class="music-times"><span data-current>0:00</span><span data-duration>--:--</span></div>
        </div>
        <div class="music-meta"><span data-album>等待媒体会话</span><span>逐秒同步</span></div>
      </div>
      <div class="music-controls" data-controls aria-label="播放控制">
        <button type="button" class="music-ctrl" data-media-control="previous" aria-label="上一首" title="上一首" disabled>${icon('previous')}</button>
        <button type="button" class="music-ctrl music-ctrl-main" data-media-control="playpause" aria-label="播放" title="播放/暂停" disabled><span data-play-icon>${icon('play')}</span></button>
        <button type="button" class="music-ctrl" data-media-control="next" aria-label="下一首" title="下一首" disabled>${icon('next')}</button>
      </div>
    </div>`;

  const refs = {
    coverWrap: el.querySelector('[data-cover-wrap]'),
    cover: el.querySelector('[data-cover]'),
    source: el.querySelector('[data-source]'),
    state: el.querySelector('[data-state]'),
    stateText: el.querySelector('[data-state-text]'),
    title: el.querySelector('[data-title]'),
    artist: el.querySelector('[data-artist]'),
    progress: el.querySelector('[data-progress]'),
    current: el.querySelector('[data-current]'),
    duration: el.querySelector('[data-duration]'),
    album: el.querySelector('[data-album]'),
    badge: el.querySelector('[data-badge]'),
    controls: el.querySelector('[data-controls]'),
    controlButtons: [...el.querySelectorAll('[data-media-control]')],
    playButton: el.querySelector('[data-media-control="playpause"]'),
    playIcon: el.querySelector('[data-play-icon]')
  };
  let media = null;
  let basePosition = 0;
  let baseAt = Date.now();
  let lastCover = '';
  let lastTitle = '';
  let lastStamp = null;

  if (refs.cover) {
    refs.cover.addEventListener('error', () => refs.coverWrap.classList.remove('has-cover'));
  }

  function applyCover(url) {
    if (!refs.coverWrap || !refs.cover) return;
    if (url && url !== lastCover) {
      lastCover = url;
      refs.cover.src = url;
      refs.coverWrap.classList.add('has-cover');
    } else if (!url) {
      lastCover = '';
      refs.cover.removeAttribute('src');
      refs.coverWrap.classList.remove('has-cover');
    }
  }

  function applyMedia(next) {
    const previous = media;
    const previousPosition = basePosition;
    const previousAt = baseAt;
    const incomingActive = Boolean(next && next.active && next.title);
    const nextPosition = Math.max(0, Number(next && next.position) || 0);
    const stalePosition = incomingActive
      && next.status === 'Playing'
      && previous
      && previous.active
      && previous.title === next.title
      && previous.status === 'Playing'
      && nextPosition <= (Number(previous.position) || 0) + 0.05;
    if (stalePosition) {
      basePosition = previousPosition + Math.max(0, (Date.now() - previousAt) / 1000);
      baseAt = Date.now();
    } else {
      basePosition = nextPosition;
      baseAt = Number(next && next.updatedAt) || Date.now();
    }
    media = next || null;
    const active = Boolean(media && media.active && media.title);
    el.classList.toggle('is-media-idle', !active);
    el.classList.toggle('is-playing', active && media.status === 'Playing');
    const status = active ? (media.status || 'Playing') : 'Idle';
    let stateText = '待机';
    let stateClass = 'is-idle';
    if (active && status === 'Playing') { stateText = '播放中'; stateClass = 'is-playing'; }
    else if (active && status === 'Paused') { stateText = '已暂停'; stateClass = 'is-paused'; }
    else if (active) { stateText = '已就绪'; stateClass = 'is-paused'; }
    if (refs.state) {
      refs.state.className = `music-state ${stateClass}`;
    }
    if (refs.stateText) refs.stateText.textContent = stateText;
    if (refs.source) refs.source.textContent = active ? sourceLabel(media.source) : '系统媒体会话';
    if (refs.title) refs.title.textContent = active ? media.title : '未在播放';
    if (refs.artist) {
      const unavailable = media && media.available === false;
      refs.artist.textContent = active ? (media.artist || '未知艺术家') : (unavailable ? '无法读取系统媒体会话' : '打开任意音乐应用，播放后会自动识别');
    }
    if (refs.album) {
      refs.album.textContent = active
        ? (media.album ? `专辑 · ${media.album}` : sourceLabel(media.source))
        : '等待媒体会话';
    }
    if (refs.badge) refs.badge.textContent = active ? stateText : '待机';
    const controllable = Boolean(active && media.available !== false);
    if (refs.controls) refs.controls.classList.toggle('is-disabled', !controllable);
    for (const button of refs.controlButtons) button.disabled = !controllable;
    if (refs.playIcon) refs.playIcon.innerHTML = icon(active && media.status === 'Playing' ? 'pause' : 'play');
    if (refs.playButton) refs.playButton.setAttribute('aria-label', active && media.status === 'Playing' ? '暂停' : '播放');
    if (refs.duration) refs.duration.textContent = media && media.duration > 0 ? clockTime(media.duration) : '--:--';
    applyCover(active ? media.coverUrl : null);
    if (active && media.title !== lastTitle) {
      lastTitle = media.title;
      el.classList.remove('title-change');
      void el.offsetWidth;
      el.classList.add('title-change');
    }
    updateProgress();
  }

  function updateProgress() {
    if (!refs.progress || !refs.current) return;
    const active = Boolean(media && media.active && media.title);
    const duration = Number(media && media.duration) || 0;
    let position = basePosition;
    if (active && media && media.status === 'Playing') {
      position += (Date.now() - baseAt) / 1000;
    }
    if (duration > 0) position = Math.min(position, duration);
    const ratio = duration > 0 ? clamp(position / duration, 0, 1) : 0;
    refs.progress.style.transform = `scaleX(${ratio})`;
    refs.current.textContent = clockTime(active ? position : 0);
  }

  if (!options.preview) {
    const controls = el.querySelector('[data-controls]');
    controls?.addEventListener('pointerdown', (event) => event.stopPropagation());
    el.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-media-control]');
      if (!button || button.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      if (button.dataset.busy === '1') return;
      button.dataset.busy = '1';
      try {
        const result = await window.monitor.controlMedia?.(button.dataset.mediaControl);
        if (!result || !result.ok) {
          el.classList.add('is-control-failed');
          setTimeout(() => el.classList.remove('is-control-failed'), 420);
        }
      } catch {
        el.classList.add('is-control-failed');
        setTimeout(() => el.classList.remove('is-control-failed'), 420);
      } finally {
        setTimeout(() => { delete button.dataset.busy; }, 260);
      }
    });
  }

  const api = {
    el,
    type: widget.type,
    setBounds(_width, height) {
      el.classList.toggle('is-compact', Number(height) < 180);
    },
    update(metrics) {
      if (!metrics) return;
      if (!metrics.media) {
        lastStamp = null;
        applyMedia(null);
        return;
      }
      if (metrics.media.updatedAt !== lastStamp) {
        lastStamp = metrics.media.updatedAt;
        applyMedia(metrics.media);
      }
    },
    tick() {
      if (media) updateProgress();
    }
  };

  applyMedia(config && config.media ? config.media : null);
  return api;
}

function initMemory(widget, config) {  const { el, meta } = makeCard(widget, config);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta))}
    <div class="w-body mem-body">
      ${ringMarkup('ring-md').replace('<div class="ring-center" data-center></div>', `
        <div class="ring-center" data-center>
          <span class="ring-number"><b data-pct>—</b><i>%</i></span>
          <small>占用</small>
        </div>`)}
      <div class="mem-col">
        <div class="stat"><span>已使用</span><b data-used>—</b></div>
        <div class="stat"><span>总容量</span><b data-total>—</b></div>
        <div class="stat"><span>可用</span><b data-free>—</b></div>
      </div>
    </div>
    <div class="mem-bar"><i data-bar></i></div>
    <div class="mem-foot">
      <span class="mem-note">物理内存</span>
      <span class="mem-state" data-state>余量充足</span>
    </div>
    <div class="mem-ticks" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>`;

  const refs = {
    ring: el.querySelector('[data-ring]'),
    pct: el.querySelector('[data-pct]'),
    used: el.querySelector('[data-used]'),
    total: el.querySelector('[data-total]'),
    free: el.querySelector('[data-free]'),
    bar: el.querySelector('[data-bar]'),
    state: el.querySelector('[data-state]'),
    badge: el.querySelector('[data-badge]')
  };
  return {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics || !metrics.mem) return;
      const mem = metrics.mem;
      setRing(refs.ring, mem.usage);
      animateNumber(refs.pct, mem.usage, (v) => String(Math.round(v)));
      if (refs.used) refs.used.textContent = fmtBytes(mem.used);
      if (refs.total) refs.total.textContent = fmtBytes(mem.total);
      if (refs.free) refs.free.textContent = fmtBytes(mem.free);
      if (refs.bar) refs.bar.style.transform = `scaleX(${clamp(mem.usage / 100, 0, 1)})`;
      if (refs.state) {
        const alert = config.behavior.alerts !== false && mem.usage >= config.behavior.thresholds.memory;
        refs.state.textContent = alert ? '高占用' : '余量充足';
        refs.state.classList.toggle('is-warn', alert);
        el.classList.toggle('is-alert', alert);
      }
      if (refs.badge) refs.badge.textContent = badgeFor('memory', metrics);
    }
  };
}

function initThermal(widget, config) {
  const { el, meta } = makeCard(widget, config);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta))}
    <div class="thermal-list">
      <div class="thermal-item">
        <div class="thermal-top"><span><i class="thermal-dot"></i>处理器</span><b><em data-cpu>—</em><small>°C</small></b></div>
        <div class="thermal-bar"><i data-cpu-bar></i></div>
        <div class="thermal-foot"><span>CPU</span><span data-cpu-state>—</span></div>
      </div>
      <div class="thermal-item">
        <div class="thermal-top"><span><i class="thermal-dot"></i>显卡</span><b><em data-gpu>—</em><small>°C</small></b></div>
        <div class="thermal-bar"><i data-gpu-bar></i></div>
        <div class="thermal-foot"><span>GPU</span><span data-gpu-state>—</span></div>
      </div>
    </div>
    <div class="thermal-scale"><span>40</span><span>60</span><span>80</span><span>100°C</span></div>
    <div class="thermal-note">
      <span>${icon('bolt')}高负载阈值</span>
      <b><em data-threshold>85</em> °C</b>
    </div>`;

  const refs = {
    cpu: el.querySelector('[data-cpu]'),
    gpu: el.querySelector('[data-gpu]'),
    cpuBar: el.querySelector('[data-cpu-bar]'),
    gpuBar: el.querySelector('[data-gpu-bar]'),
    cpuState: el.querySelector('[data-cpu-state]'),
    gpuState: el.querySelector('[data-gpu-state]'),
    threshold: el.querySelector('[data-threshold]'),
    badge: el.querySelector('[data-badge]')
  };
  return {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics) return;
      const { cpu, gpu } = metrics.temp;
      if (refs.cpu) refs.cpu.textContent = fmtTemp(cpu);
      if (refs.gpu) refs.gpu.textContent = fmtTemp(gpu);
      if (refs.cpuBar) refs.cpuBar.style.transform = `scaleX(${clamp((cpu ?? 0) / 100, 0, 1)})`;
      if (refs.gpuBar) refs.gpuBar.style.transform = `scaleX(${clamp((gpu ?? 0) / 100, 0, 1)})`;
      const threshold = config.behavior.thresholds.temp;
      if (refs.cpuState) {
        refs.cpuState.textContent = heatLabel(cpu, threshold - 10);
        refs.cpuState.classList.toggle('is-warn', (cpu ?? 0) >= threshold - 10);
      }
      if (refs.gpuState) {
        refs.gpuState.textContent = heatLabel(gpu, threshold - 10);
        refs.gpuState.classList.toggle('is-warn', (gpu ?? 0) >= threshold - 10);
      }
      if (refs.threshold) refs.threshold.textContent = String(threshold);
      if (refs.badge) refs.badge.textContent = badgeFor('thermal', metrics);
      const alert = config.behavior.alerts !== false && ((cpu ?? 0) >= threshold || (gpu ?? 0) >= threshold);
      el.classList.toggle('is-alert', alert);
    }
  };
}

function initNetwork(widget, config) {
  const { el, meta } = makeCard(widget, config);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta))}
    <div class="net-cards">
      <div class="net-card net-down">
        <div class="net-card-top"><span class="net-arrow">${icon('arrowDown')}</span><span>下载</span></div>
        <div class="net-value"><b data-rx>—</b><span data-rx-unit>KB/s</span></div>
      </div>
      <div class="net-card net-up">
        <div class="net-card-top"><span class="net-arrow">${icon('arrowUp')}</span><span>上传</span></div>
        <div class="net-value"><b data-tx>—</b><span data-tx-unit>KB/s</span></div>
      </div>
    </div>
    <div class="net-chart-wrap">
      <div class="chart-caption"><span><i class="legend-down"></i>接收</span><span><i class="legend-up"></i>发送</span><b data-peak>峰值 —</b></div>
      <div class="net-chart">
        <svg class="spark spark-dual" viewBox="0 0 300 90" preserveAspectRatio="none" aria-hidden="true">
          <path class="spark-grid" d="M0,22.5H300M0,45H300M0,67.5H300"></path>
          <path class="spark-area" data-area-rx d=""></path>
          <path class="spark-line" data-line-rx d=""></path>
          <path class="spark-area area-tx" data-area-tx d=""></path>
          <path class="spark-line line-tx" data-line-tx d=""></path>
        </svg>
      </div>
    </div>
    <div class="net-foot">
      <span class="net-adapter"><i></i><b data-adapter>—</b></span>
      <span class="net-ip" data-ip>—</span>
    </div>`;

  const rxHistory = new History(64);
  const txHistory = new History(64);
  const refs = {
    rx: el.querySelector('[data-rx]'),
    tx: el.querySelector('[data-tx]'),
    rxUnit: el.querySelector('[data-rx-unit]'),
    txUnit: el.querySelector('[data-tx-unit]'),
    areaRx: el.querySelector('[data-area-rx]'),
    lineRx: el.querySelector('[data-line-rx]'),
    areaTx: el.querySelector('[data-area-tx]'),
    lineTx: el.querySelector('[data-line-tx]'),
    peak: el.querySelector('[data-peak]'),
    adapter: el.querySelector('[data-adapter]'),
    ip: el.querySelector('[data-ip]'),
    badge: el.querySelector('[data-badge]')
  };
  return {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics || !metrics.net) return;
      const net = metrics.net;
      rxHistory.push(metrics.sensorTs, net.rx);
      txHistory.push(metrics.sensorTs, net.tx);
      const rx = rateParts(net.rx);
      const tx = rateParts(net.tx);
      if (refs.rx) animateNumber(refs.rx, Number(rx.value.replace(/,/g, '')), (v) => (
        Number(rx.value) < 10 && rx.unit !== 'B/s' ? v.toFixed(2) : Number(rx.value) < 100 ? v.toFixed(1) : v.toFixed(0)
      ));
      if (refs.tx) animateNumber(refs.tx, Number(tx.value.replace(/,/g, '')), (v) => (
        Number(tx.value) < 10 && tx.unit !== 'B/s' ? v.toFixed(2) : Number(tx.value) < 100 ? v.toFixed(1) : v.toFixed(0)
      ));
      if (refs.rxUnit) refs.rxUnit.textContent = rx.unit;
      if (refs.txUnit) refs.txUnit.textContent = tx.unit;
      const peak = Math.max(net.rx, net.tx);
      const max = Math.max(64 * 1024, peak * 1.2);
      paintSpark(el, rxHistory.values, max, '[data-area-rx]', '[data-line-rx]');
      paintSpark(el, txHistory.values, max, '[data-area-tx]', '[data-line-tx]');
      if (refs.peak) refs.peak.textContent = `峰值 ${fmtRate(peak)}`;
      if (refs.adapter) refs.adapter.textContent = shortAdapter(net.name, 30);
      if (refs.ip) refs.ip.textContent = net.ip || '—';
      if (refs.badge) refs.badge.textContent = badgeFor('network', metrics);
    }
  };
}

function initDisk(widget, config) {
  const { el, meta } = makeCard(widget, config);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta))}
    <div class="disk-cards">
      <div class="disk-card">
        <div class="disk-label"><span class="disk-dot read"></span>读取</div>
        <div class="disk-value"><b data-read>—</b><span data-read-unit>KB/s</span></div>
      </div>
      <div class="disk-card">
        <div class="disk-label"><span class="disk-dot write"></span>写入</div>
        <div class="disk-value"><b data-write>—</b><span data-write-unit>KB/s</span></div>
      </div>
    </div>
    <div class="disk-chart-wrap">
      <div class="chart-caption"><span><i class="legend-read"></i>Read</span><span><i class="legend-write"></i>Write</span><b data-total>合计 —</b></div>
      <div class="disk-chart">
        <svg class="spark spark-dual" viewBox="0 0 300 90" preserveAspectRatio="none" aria-hidden="true">
          <path class="spark-grid" d="M0,22.5H300M0,45H300M0,67.5H300"></path>
          <path class="spark-area" data-area-r d=""></path>
          <path class="spark-line" data-line-r d=""></path>
          <path class="spark-area area-tx" data-area-w d=""></path>
          <path class="spark-line line-tx" data-line-w d=""></path>
        </svg>
      </div>
    </div>
    <div class="disk-foot"><span>磁盘活动</span><span class="disk-pulse"><i></i>持续采样</span></div>`;

  const readHistory = new History(64);
  const writeHistory = new History(64);
  const refs = {
    read: el.querySelector('[data-read]'),
    write: el.querySelector('[data-write]'),
    readUnit: el.querySelector('[data-read-unit]'),
    writeUnit: el.querySelector('[data-write-unit]'),
    areaR: el.querySelector('[data-area-r]'),
    lineR: el.querySelector('[data-line-r]'),
    areaW: el.querySelector('[data-area-w]'),
    lineW: el.querySelector('[data-line-w]'),
    total: el.querySelector('[data-total]'),
    badge: el.querySelector('[data-badge]')
  };
  return {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics || !metrics.disk) return;
      const disk = metrics.disk;
      readHistory.push(metrics.sensorTs, disk.read);
      writeHistory.push(metrics.sensorTs, disk.write);
      const read = rateParts(disk.read);
      const write = rateParts(disk.write);
      if (refs.read) animateNumber(refs.read, Number(read.value), (v) => (Number(read.value) < 10 && read.unit !== 'B/s' ? v.toFixed(2) : Number(read.value) < 100 ? v.toFixed(1) : v.toFixed(0)));
      if (refs.write) animateNumber(refs.write, Number(write.value), (v) => (Number(write.value) < 10 && write.unit !== 'B/s' ? v.toFixed(2) : Number(write.value) < 100 ? v.toFixed(1) : v.toFixed(0)));
      if (refs.readUnit) refs.readUnit.textContent = read.unit;
      if (refs.writeUnit) refs.writeUnit.textContent = write.unit;
      const peak = Math.max(disk.read, disk.write);
      const max = Math.max(256 * 1024, peak * 1.2);
      paintSpark(el, readHistory.values, max, '[data-area-r]', '[data-line-r]');
      paintSpark(el, writeHistory.values, max, '[data-area-w]', '[data-line-w]');
      if (refs.total) refs.total.textContent = `合计 ${fmtRate(disk.read + disk.write)}`;
      if (refs.badge) refs.badge.textContent = badgeFor('disk', metrics);
    }
  };
}

function initStorage(widget, config) {
  const { el, meta } = makeCard(widget, config);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta))}
    <div class="storage-total">
      <span>总容量</span><b data-total>—</b>
    </div>
    <div class="vol-list" data-vol-list>
      ${[0, 1, 2, 3].map(() => `
        <div class="vol" hidden>
          <div class="vol-top"><span class="vol-name" data-vol-name>—</span><span class="vol-free" data-vol-free>—</span></div>
          <div class="vol-bar"><i data-vol-bar></i></div>
          <div class="vol-sub"><span data-vol-used>—</span><b data-vol-pct>—</b></div>
        </div>`).join('')}
    </div>
    <div class="storage-foot"><span>${icon('storage')}本地磁盘</span><span data-count>—</span></div>`;

  const refs = {
    total: el.querySelector('[data-total]'),
    list: el.querySelector('[data-vol-list]'),
    count: el.querySelector('[data-count]'),
    badge: el.querySelector('[data-badge]')
  };
  return {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics) return;
      const volumes = (metrics.volumes || []).slice().sort((a, b) => b.total - a.total).slice(0, 4);
      if (refs.total) refs.total.textContent = fmtBytes(volumes.reduce((sum, v) => sum + v.total, 0));
      if (refs.count) refs.count.textContent = `${(metrics.volumes || []).length} 个卷`;
      if (refs.badge) refs.badge.textContent = badgeFor('storage', metrics);
      const rows = [...refs.list.querySelectorAll('.vol')];
      rows.forEach((row, index) => {
        const volume = volumes[index];
        row.hidden = !volume;
        if (!volume) return;
        row.querySelector('[data-vol-name]').textContent = volume.mount;
        row.querySelector('[data-vol-free]').textContent = `${fmtBytes(volume.free)} 可用`;
        row.querySelector('[data-vol-bar]').style.transform = `scaleX(${clamp(volume.usage / 100, 0, 1)})`;
        row.querySelector('[data-vol-bar]').classList.toggle('is-warn', volume.usage >= 88);
        row.querySelector('[data-vol-used]').textContent = `${fmtBytes(volume.used)} / ${fmtBytes(volume.total)}`;
        row.querySelector('[data-vol-pct]').textContent = `${Math.round(volume.usage)}%`;
      });
    }
  };
}

function initUptime(widget, config) {
  const { el, meta } = makeCard(widget, config);
  el.innerHTML = `
    ${headMarkup(meta, defaultHeadTitle(widget, meta))}
    <div class="uptime-visual">
      <div class="uptime-orbits"><span></span><span></span><span></span></div>
      <div class="uptime-days"><b data-days>0</b><span>天</span></div>
      <div class="uptime-clock" data-clock>00:00:00</div>
    </div>
    <div class="uptime-progress"><i data-day-progress></i></div>
    <div class="uptime-meta">
      <div><span>开机时间</span><b data-boot>—</b></div>
      <div><span>状态</span><b class="ok">运行中</b></div>
    </div>
    <div class="uptime-foot"><i class="live-dot"></i>UPTIME STREAM · 稳定</div>`;

  const refs = {
    days: el.querySelector('[data-days]'),
    clock: el.querySelector('[data-clock]'),
    boot: el.querySelector('[data-boot]'),
    progress: el.querySelector('[data-day-progress]'),
    badge: el.querySelector('[data-badge]')
  };
  let bootTime = Date.now() - 1;
  return {
    el,
    type: widget.type,
    update(metrics) {
      if (!metrics) return;
      bootTime = metrics.bootTime;
      if (refs.boot) refs.boot.textContent = fmtDateTime(metrics.bootTime);
      if (refs.badge) refs.badge.textContent = badgeFor('uptime', metrics);
      this.tick();
    },
    tick() {
      const duration = fmtDuration((Date.now() - bootTime) / 1000);
      if (refs.days) refs.days.textContent = String(duration.days);
      if (refs.clock) refs.clock.textContent = duration.clock;
      if (refs.progress) refs.progress.style.transform = `scaleX(${((Date.now() - bootTime) / 86400000) % 1})`;
    }
  };
}

export function createWidget(widget, config, options = {}) {
  if (String(widget.type || '').startsWith('custom:')) {
    return createCustomWidget(widget, config, options);
  }
  switch (widget.type) {
    case 'header': return initHeader(widget, config);
    case 'cpu': return initCpu(widget, config);
    case 'gpu': return initGpu(widget, config);
    case 'music': return initMusic(widget, config, options);
    case 'memory': return initMemory(widget, config);
    case 'thermal': return initThermal(widget, config);
    case 'network': return initNetwork(widget, config);
    case 'disk': return initDisk(widget, config);
    case 'storage': return initStorage(widget, config);
    case 'uptime': return initUptime(widget, config);
    default: return null;
  }
}

export function createWidgetSkeleton(widget, config, options = {}) {
  const api = createWidget(widget, config, options);
  if (api) {
    api.el.style.width = '100%';
    api.el.style.height = '100%';
  }
  return api;
}
