export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export const pad = (n, len = 2) => String(Math.max(0, Math.floor(n))).padStart(len, '0');

export function fmtBytes(bytes, digits = 1) {
  if (bytes === null || bytes === undefined || !Number.isFinite(Number(bytes))) return '—';
  const value = Math.max(0, Number(bytes));
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let unit = 0;
  let n = value;
  while (n >= 1024 && unit < units.length - 1) { n /= 1024; unit += 1; }
  const fixed = n >= 100 || unit === 0 ? 0 : n >= 10 ? Math.min(1, digits) : digits;
  return `${n.toFixed(fixed)} ${units[unit]}`;
}

export function fmtRate(bytesPerSec, digits = 1) {
  const text = fmtBytes(bytesPerSec, digits);
  return text === '—' ? text : `${text}/s`;
}

export function rateParts(bytesPerSec) {
  if (bytesPerSec === null || bytesPerSec === undefined || !Number.isFinite(Number(bytesPerSec))) {
    return { value: '—', unit: 'B/s' };
  }
  const value = Math.max(0, Number(bytesPerSec));
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let unit = 0;
  let n = value;
  while (n >= 1024 && unit < units.length - 1) { n /= 1024; unit += 1; }
  let fixed = 0;
  if (n > 0 && n < 10 && unit > 0) fixed = 2;
  else if (n < 100 && unit > 0) fixed = 1;
  return { value: n.toFixed(fixed), unit: units[unit] };
}

export function fmtPercent(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return Number(value).toFixed(digits);
}

export function fmtTemp(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return Number(value).toFixed(digits);
}

export function fmtDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  return {
    days,
    clock: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
    full: days > 0 ? `${days} 天 ${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
  };
}

export function fmtClock(date = new Date()) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function fmtDate(date = new Date()) {
  const week = ['日', '一', '二', '三', '四', '五', '六'][date.getDay()];
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}  周${week}`;
}

export function fmtDateTime(timestamp) {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function shortAdapter(name, max = 26) {
  if (!name) return '网络适配器';
  let text = String(name)
    .replace(/realtek|mediatek|intel\(r\)|qualcomm|atheros|killer/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/wireless lan card|family controller|ethernet controller|wi-fi 6e/gi, '')
    .trim();
  text = text || String(name);
  text = text.replace(/^\W+|\W+$/g, '');
  if (text.length > max) text = `${text.slice(0, max - 1)}…`;
  return text;
}

export function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '');
  if (value.length !== 6) return [102, 227, 255];
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

export function tint(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function formatFrequency(mhz) {
  if (!mhz || !Number.isFinite(Number(mhz))) return '—';
  const value = Number(mhz);
  if (value >= 1000) return `${(value / 1000).toFixed(2)} GHz`;
  return `${Math.round(value)} MHz`;
}

export function heatLabel(temp, warn = 75) {
  if (temp === null || temp === undefined) return '不可用';
  if (temp >= warn + 12) return '过热';
  if (temp >= warn) return '偏高';
  return '正常';
}

export const ANIMATION_MS = 480;
const tweens = new WeakMap();

export function animateNumber(el, target, formatter = (v) => Math.round(v), duration = ANIMATION_MS) {
  if (!el) return;
  if (target === null || target === undefined || !Number.isFinite(Number(target))) {
    el.textContent = '—';
    tweens.delete(el);
    return;
  }
  const to = Number(target);
  const previous = tweens.get(el);
  if (previous) cancelAnimationFrame(previous.frame);
  const from = Number(el.dataset.value ?? to);
  el.dataset.value = String(to);
  const start = performance.now();
  const state = { frame: 0 };
  const step = (now) => {
    const t = clamp((now - start) / duration, 0, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    const value = from + (to - from) * eased;
    el.textContent = formatter(value);
    if (t < 1) state.frame = requestAnimationFrame(step);
    else tweens.delete(el);
  };
  state.frame = requestAnimationFrame(step);
  tweens.set(el, state);
}

export function setText(root, selector, value) {
  const el = root.querySelector(selector);
  if (el) el.textContent = value;
  return el;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

export function smoothPath(values, width, height, max, pad = 6) {
  const list = values.filter((v) => Number.isFinite(Number(v))).map(Number);
  if (list.length === 0) return { line: '', area: '' };
  const n = Math.max(1, list.length);
  const step = n > 1 ? width / (n - 1) : width;
  const top = pad;
  const usable = Math.max(1, height - pad * 2);
  const pts = list.map((value, index) => {
    const x = n === 1 ? width : index * step;
    const ratio = clamp(value / (max || 1), 0, 1);
    return [x, height - top - ratio * usable];
  });
  let line = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    line += ` C${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  const area = `${line} L${width},${height} L${pts[0][0]},${height} Z`;
  return { line, area };
}
