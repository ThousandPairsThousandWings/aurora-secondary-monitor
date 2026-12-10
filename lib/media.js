'use strict';

const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { pathToFileURL } = require('url');

const INACTIVE = {
  available: true,
  active: false,
  title: '',
  artist: '',
  album: '',
  status: 'Stopped',
  position: 0,
  duration: 0,
  source: '',
  coverUrl: null,
  error: null,
  updatedAt: Date.now()
};

class MediaSession extends EventEmitter {
  constructor(options = {}) {
    super();
    this.coverDir = options.coverDir || path.join(process.cwd(), '.media');
    this.exePath = options.exePath || path.join(__dirname, '..', 'collector', 'AuroraMediaPoller.exe');
    this.intervalMs = options.intervalMs || 1200;
    this.latest = { ...INACTIVE, updatedAt: Date.now() };
    this.child = null;
    this.stopping = false;
    this.restarts = 0;
    this.restartTimer = null;
    this.fields = {};
    this.lastCoverKey = '';
  }

  start() {
    if (this.stopping) this.stopping = false;
    fs.mkdirSync(this.coverDir, { recursive: true });
    this.spawnHelper();
  }

  spawnHelper() {
    if (this.stopping) return;
    if (!fs.existsSync(this.exePath)) {
      this.setUnavailable('媒体采集组件缺失');
      return;
    }
    let child;
    try {
      child = spawn(this.exePath, [this.coverDir, String(this.intervalMs), String(process.pid)], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch (error) {
      this.setUnavailable(`媒体采集启动失败：${error.message}`);
      this.scheduleRestart();
      return;
    }
    this.child = child;
    this.fields = {};
    if (child.stdin) child.stdin.on('error', () => { /* helper may close stdin while exiting */ });
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => this.handleLine(line));
    let errors = '';
    child.stderr.on('data', (chunk) => {
      errors = (errors + chunk.toString()).slice(-600);
    });
    child.on('error', (error) => {
      this.setUnavailable(`媒体采集错误：${error.message}`);
    });
    child.on('exit', () => {
      this.child = null;
      if (errors.trim()) console.warn('媒体采集输出：', errors.trim());
      if (!this.stopping) {
        this.setUnavailable('媒体采集进程已退出');
        this.scheduleRestart();
      }
    });
  }

  setUnavailable(message) {
    this.latest = {
      ...INACTIVE,
      available: false,
      error: message,
      updatedAt: Date.now()
    };
    this.emit('data', this.latest);
  }

  scheduleRestart() {
    if (this.restarts >= 5) return;
    this.restarts += 1;
    clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      if (!this.stopping) this.spawnHelper();
    }, 5000);
  }

  handleLine(line) {
    const text = line.trim();
    if (!text) return;
    const index = text.indexOf('=');
    if (index < 0) return;
    const key = text.slice(0, index);
    const value = text.slice(index + 1);
    this.fields[key] = value;
    if (key === 'error') this.flush();
  }

  flush() {
    const f = this.fields;
    this.fields = {};
    this.restarts = 0;
    const available = f.available === '1';
    const active = f.active === '1' && Boolean(f.title);
    const coverPath = f.cover || '';
    let coverUrl = null;
    if (coverPath && fs.existsSync(coverPath)) {
      try {
        const stat = fs.statSync(coverPath);
        coverUrl = `${pathToFileURL(coverPath).href}?v=${Math.round(stat.mtimeMs)}`;
        this.lastCoverKey = coverPath;
      } catch {
        coverUrl = null;
      }
    }
    const next = {
      available,
      active,
      title: f.title || '',
      artist: f.artist || '',
      album: f.album || '',
      status: f.status || 'Stopped',
      position: Math.max(0, Number(f.position) || 0),
      duration: Math.max(0, Number(f.duration) || 0),
      source: f.source || '',
      coverUrl,
      error: f.error || null,
      updatedAt: Date.now()
    };
    this.latest = next;
    this.emit('data', next);
  }

  getSnapshot() {
    return { ...this.latest };
  }

  control(action) {
    if (!['playpause', 'next', 'previous'].includes(action)) return false;
    if (!this.child || this.child.killed || !this.child.stdin || this.child.stdin.destroyed) return false;
    try {
      this.child.stdin.write(`${action}\n`);
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    this.stopping = true;
    clearTimeout(this.restartTimer);
    if (this.child && !this.child.killed) {
      try { this.child.kill(); } catch { /* ignore */ }
    }
    this.child = null;
  }
}

module.exports = { MediaSession };
