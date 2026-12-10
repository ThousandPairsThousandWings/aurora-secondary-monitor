'use strict';

const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const dns = require('dns');
const path = require('path');
const readline = require('readline');

const SCRIPT = path.join(__dirname, '..', 'collector', 'collect.ps1');
const NATIVE_SENSOR = path.join(__dirname, '..', 'collector', 'AuroraSensor.exe');
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const num = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  if (!text || /^\[?n\/a\]?$/i.test(text)) return null;
  const parsed = Number(text.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
};

class Collector extends EventEmitter {
  constructor(options = {}) {
    super();
    this.intervalMs = clamp(Number(options.intervalMs) || 1000, 500, 5000);
    this.latestSensor = null;
    this.gpus = [];
    this.gpuNames = [];
    this.cpuPrev = this.readCpuTimes();
    this.cpuUsage = 0;
    this.cpuPerCore = [];
    this.timer = null;
    this.psProcess = null;
    this.nativeSensor = process.platform === 'win32' && fs.existsSync(NATIVE_SENSOR);
    this.nvProcess = null;
    this.psRestartTimer = null;
    this.nvRestartTimer = null;
    this.stopping = false;
    this.volumes = [];
    this.volumeSampledAt = 0;
    this.psRestarts = 0;
    this.nvRestarts = 0;
    this.startedAt = Date.now();
    this.system = this.describeSystem();
    this.emitCount = 0;
  }

  describeSystem() {
    const cpus = os.cpus();
    const model = (cpus[0] && cpus[0].model ? cpus[0].model : '未知处理器')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      hostname: os.hostname(),
      platform: process.platform,
      arch: process.arch,
      osName: this.friendlyOs(),
      osRelease: os.release(),
      cpuModel: model,
      logicalCores: cpus.length,
      totalMem: os.totalmem(),
      appUptimeOrigin: this.startedAt
    };
  }

  friendlyOs() {
    if (process.platform !== 'win32') return `${os.type()} ${os.release()}`;
    const version = os.version() || '';
    if (/Windows 11/i.test(version)) return 'Windows 11';
    if (/Windows 10/i.test(version)) return 'Windows 10';
    return version.replace(/^Microsoft /, '').split(' ').slice(0, 3).join(' ') || 'Windows';
  }

  start() {
    this.stopping = false;
    this.warmCpu();
    this.startPowerShell();
    this.startNvidiaSmi();
    this.sampleVolumes(true);
    this.discoverGpuNames();
    this.timer = setInterval(() => this.tick(), this.intervalMs);
    setTimeout(() => this.tick(), 280);
  }

  setIntervalMs(ms) {
    const next = clamp(Number(ms) || 1000, 500, 5000);
    if (next === this.intervalMs) return;
    this.intervalMs = next;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = setInterval(() => this.tick(), this.intervalMs);
    }
  }

  stop() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    clearTimeout(this.psRestartTimer);
    clearTimeout(this.nvRestartTimer);
    for (const child of [this.psProcess, this.nvProcess]) {
      if (child && !child.killed) {
        try { child.kill(); } catch { /* ignore */ }
      }
    }
    this.psProcess = null;
    this.nvProcess = null;
  }

  warmCpu() {
    this.cpuPrev = this.readCpuTimes();
    setTimeout(() => this.computeCpu(), 300);
  }

  readCpuTimes() {
    return os.cpus().map((cpu) => ({ ...cpu.times }));
  }

  computeCpu() {
    const next = this.readCpuTimes();
    const prev = this.cpuPrev;
    if (!prev || prev.length !== next.length) {
      this.cpuPrev = next;
      return;
    }
    let totalDelta = 0;
    let idleDelta = 0;
    const perCore = [];
    for (let i = 0; i < next.length; i += 1) {
      const n = next[i];
      const p = prev[i];
      const total = (n.user - p.user) + (n.nice - p.nice) + (n.sys - p.sys) + (n.idle - p.idle) + (n.irq - p.irq);
      const idle = n.idle - p.idle;
      totalDelta += total;
      idleDelta += idle;
      perCore.push(total > 0 ? clamp(((total - idle) / total) * 100, 0, 100) : 0);
    }
    if (totalDelta > 0) {
      this.cpuUsage = clamp(((totalDelta - idleDelta) / totalDelta) * 100, 0, 100);
      this.cpuPerCore = perCore;
    }
    this.cpuPrev = next;
  }

  startPowerShell() {
    if (process.platform !== 'win32' || this.stopping) return;
    const useNative = this.nativeSensor && fs.existsSync(NATIVE_SENSOR);
    if (!useNative && !fs.existsSync(SCRIPT)) {
      console.warn('传感器脚本不存在：', SCRIPT);
      return;
    }
    let child;
    try {
      child = useNative
        ? spawn(NATIVE_SENSOR, [String(this.intervalMs), String(process.pid)], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          cwd: path.dirname(NATIVE_SENSOR)
        })
        : spawn('powershell.exe', [
          '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
          '-File', SCRIPT
        ], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          cwd: path.dirname(SCRIPT)
        });
    } catch (error) {
      if (useNative) this.nativeSensor = false;
      console.warn('无法启动传感器：', error.message);
      this.schedulePsRestart();
      return;
    }
    this.psProcess = child;
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      const text = line.trim();
      if (!text || text[0] !== '{') return;
      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') return;
        this.psRestarts = 0;
        this.latestSensor = this.normalizeSensor(parsed);
      } catch { /* ignore malformed line */ }
    });
    let errText = '';
    child.stderr.on('data', (chunk) => {
      errText = (errText + chunk.toString()).slice(-800);
    });
    child.on('error', (error) => {
      if (useNative) this.nativeSensor = false;
      console.warn('传感器进程错误：', error.message);
    });
    child.on('exit', (code) => {
      this.psProcess = null;
      if (errText.trim()) console.warn('传感器输出：', errText.trim());
      if (!this.stopping) {
        if (useNative && code !== 0) this.nativeSensor = false;
        this.schedulePsRestart();
      }
    });
  }

  normalizeSensor(raw) {
    const adapters = Array.isArray(raw.adapters) ? raw.adapters : [];
    const cleanedAdapters = adapters
      .map((a) => ({
        name: this.prettyAdapter(a && a.name),
        rawName: String(a && a.name || ''),
        rx: num(a && a.rx) || 0,
        tx: num(a && a.tx) || 0
      }))
      .filter((a) => a.rawName)
      .sort((a, b) => (b.rx + b.tx) - (a.rx + a.tx));
    return {
      ts: Number(raw.ts) || Date.now(),
      gpu3d: raw.gpu3d === null || raw.gpu3d === undefined ? null : clamp(num(raw.gpu3d) || 0, 0, 100),
      cpuTemp: num(raw.cpuTemp),
      cpuTempRaw: num(raw.cpuTempRaw),
      diskRead: Math.max(0, num(raw.diskRead) || 0),
      diskWrite: Math.max(0, num(raw.diskWrite) || 0),
      netRx: Math.max(0, num(raw.netRx) || 0),
      netTx: Math.max(0, num(raw.netTx) || 0),
      adapters: cleanedAdapters,
      available: raw.available || {},
      error: raw.error || null
    };
  }

  prettyAdapter(name) {
    if (!name) return '网络适配器';
    return String(name)
      .replace(/\[.*?\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\bwi-fi\b/i, 'Wi-Fi')
      .replace(/\bgbe\b/i, 'GbE');
  }

  schedulePsRestart() {
    if (this.psRestarts >= 5) {
      console.warn('传感器进程多次启动失败，已停止重试。请检查 PowerShell 是否可用。');
      return;
    }
    this.psRestarts += 1;
    clearTimeout(this.psRestartTimer);
    this.psRestartTimer = setTimeout(() => {
      if (!this.stopping) this.startPowerShell();
    }, 4000);
  }

  startNvidiaSmi() {
    if (process.platform !== 'win32' || this.stopping) return;
    const args = [
      '--query-gpu=index,name,utilization.gpu,utilization.memory,memory.used,memory.total,temperature.gpu,fan.speed,power.draw,clocks.current.graphics',
      '--format=csv,noheader,nounits',
      '--loop=1'
    ];
    let child;
    try {
      child = spawn('nvidia-smi.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      return;
    }
    this.nvProcess = child;
    let gotData = false;
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      const text = line.trim();
      if (!text || text.startsWith('NVIDIA-SMI')) return;
      const parts = text.split(',').map((p) => p.trim());
      if (parts.length < 10) return;
      const gpu = {
        index: num(parts[0]) ?? 0,
        name: parts[1] || 'NVIDIA GPU',
        usage: num(parts[2]),
        memController: num(parts[3]),
        memUsedMiB: num(parts[4]),
        memTotalMiB: num(parts[5]),
        temp: num(parts[6]),
        fan: num(parts[7]),
        power: num(parts[8]),
        clockMHz: num(parts[9]),
        source: 'nvidia-smi',
        ts: Date.now()
      };
      if (gpu.usage !== null || gpu.temp !== null) {
        gotData = true;
        this.nvRestarts = 0;
        const index = Number(gpu.index) || 0;
        this.gpus[index] = gpu;
        if (!this.gpuNames.includes(gpu.name)) this.gpuNames.push(gpu.name);
      }
    });
    child.stderr.on('data', () => { /* driver warnings are noisy */ });
    child.on('exit', () => {
      this.nvProcess = null;
      if (gotData) this.gpus = [];
      if (!this.stopping && this.nvRestarts < 5) {
        this.nvRestarts += 1;
        clearTimeout(this.nvRestartTimer);
        this.nvRestartTimer = setTimeout(() => this.startNvidiaSmi(), 8000);
      }
    });
    child.on('error', () => { this.nvProcess = null; });
  }

  discoverGpuNames() {
    if (process.platform !== 'win32') return;
    let child;
    try {
      child = spawn('powershell.exe', [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-Command',
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object { $_.Name }"
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { return; }
    let text = '';
    child.stdout.on('data', (chunk) => { text += chunk.toString(); });
    child.on('error', () => {});
    child.on('exit', () => {
      const names = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 6);
      if (names.length) this.gpuNames = [...new Set([...this.gpuNames, ...names])];
    });
  }

  sampleVolumes(force = false) {
    if (Date.now() - this.volumeSampledAt < 25000 && !force) return;
    this.volumeSampledAt = Date.now();
    const volumes = [];
    if (process.platform === 'win32') {
      for (let code = 67; code <= 90; code += 1) {
        const root = `${String.fromCharCode(code)}:\\`;
        try {
          if (!fs.existsSync(root)) continue;
          const stats = fs.statfsSync(root);
          const total = Number(stats.bsize) * Number(stats.blocks);
          const free = Number(stats.bsize) * Number(stats.bavail);
          if (!Number.isFinite(total) || total <= 0) continue;
          const used = Math.max(0, total - free);
          if (total > 200 * 1024 ** 4) continue;
          volumes.push({
            mount: `${String.fromCharCode(code)}:`,
            label: `${String.fromCharCode(code)}: 本地磁盘`,
            total,
            free,
            used,
            usage: clamp((used / total) * 100, 0, 100)
          });
        } catch { /* inaccessible drive */ }
      }
    } else {
      try {
        const stats = fs.statfsSync('/');
        const total = Number(stats.bsize) * Number(stats.blocks);
        const free = Number(stats.bsize) * Number(stats.bavail);
        volumes.push({ mount: '/', label: '系统磁盘', total, free, used: total - free, usage: ((total - free) / total) * 100 });
      } catch { /* ignore */ }
    }
    this.volumes = volumes;
  }

  currentGpu(sensor) {
    const nv = this.gpus.find(Boolean);
    if (nv) {
      return {
        name: nv.name,
        usage: nv.usage,
        memUsedMiB: nv.memUsedMiB,
        memTotalMiB: nv.memTotalMiB,
        memUsage: nv.memUsedMiB !== null && nv.memTotalMiB ? clamp((nv.memUsedMiB / nv.memTotalMiB) * 100, 0, 100) : null,
        temp: nv.temp,
        fan: nv.fan,
        power: nv.power,
        clockMHz: nv.clockMHz,
        source: 'nvidia-smi'
      };
    }
    const name = this.gpuNames.find((n) => !/microsoft basic|remote display/i.test(n)) || this.gpuNames[0] || '图形处理器';
    return {
      name,
      usage: sensor ? sensor.gpu3d : null,
      memUsedMiB: null,
      memTotalMiB: null,
      memUsage: null,
      temp: null,
      fan: null,
      power: null,
      clockMHz: null,
      source: sensor && sensor.available.gpu ? 'perf-counter' : 'unavailable'
    };
  }

  networkInfo(sensor) {
    const interfaces = os.networkInterfaces();
    const virtualPattern = /virtual|vEthernet|vmware|virtualbox|hyper-v|wsl|docker|loopback|bluetooth|tailscale|zerotier|npcap|tap|tun/i;
    const virtualMac = /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:1c:14|00:05:69|00:15:5d|00:1c:42|02:42)/i;
    const candidates = [];
    const all = [];
    for (const [name, entries] of Object.entries(interfaces)) {
      for (const item of entries || []) {
        if (item.family !== 'IPv4' || item.internal) continue;
        const entry = {
          name,
          address: item.address,
          netmask: item.netmask,
          mac: item.mac,
          virtual: virtualPattern.test(name) || virtualMac.test(item.mac || '')
        };
        all.push(entry);
        if (!entry.virtual) candidates.push(entry);
      }
    }
    const dnsServers = (dns.getServers() || []).filter((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
    const toInt = (ip) => String(ip).split('.').reduce((acc, part) => ((acc << 8) | (Number(part) & 255)) >>> 0, 0);
    const sameSubnet = (a, b, mask) => {
      try {
        const m = toInt(mask || '255.255.255.0');
        return ((toInt(a) & m) >>> 0) === ((toInt(b) & m) >>> 0);
      } catch { return false; }
    };
    let selected = candidates.find((entry) => dnsServers.some((server) => sameSubnet(entry.address, server, entry.netmask)));
    if (!selected) selected = candidates[0] || all[0] || null;
    const ifaceName = selected ? selected.name : '';
    const address = selected ? selected.address : '';
    const mac = selected ? selected.mac : '';

    const adapters = sensor ? sensor.adapters : [];
    const active = adapters.find((a) => {
      const raw = String(a.rawName || '').toLowerCase();
      return ifaceName && raw && (raw.includes(ifaceName.toLowerCase()) || ifaceName.toLowerCase().includes(raw.split(' ')[0]));
    }) || adapters.find((a) => a.rx + a.tx > 0) || adapters[0];
    const activeHasTraffic = Boolean(active && (active.rx + active.tx) > 0);
    return {
      rx: sensor ? sensor.netRx : 0,
      tx: sensor ? sensor.netTx : 0,
      name: active && activeHasTraffic ? active.name : (ifaceName || (active && active.name) || '网络适配器'),
      ip: address || '—',
      mac,
      connected: Boolean(address),
      adapters
    };
  }

  buildSnapshot() {
    this.computeCpu();
    this.sampleVolumes();
    const sensor = this.latestSensor;
    const memTotal = os.totalmem();
    const memFree = os.freemem();
    const memUsed = Math.max(0, memTotal - memFree);
    const gpu = this.currentGpu(sensor);
    const net = this.networkInfo(sensor);
    const cpuTemp = sensor ? sensor.cpuTemp : null;
    const uptimeSec = os.uptime();
    const cpus = os.cpus();
    const avgSpeed = cpus.length ? cpus.reduce((sum, c) => sum + (c.speed || 0), 0) / cpus.length : 0;
    return {
      seq: ++this.emitCount,
      ts: Date.now(),
      sensorTs: sensor ? sensor.ts : null,
      ready: Boolean(sensor),
      host: os.hostname(),
      osName: this.system.osName,
      cpu: {
        name: this.system.cpuModel,
        usage: this.cpuUsage,
        perCore: this.cpuPerCore.length ? this.cpuPerCore : cpus.map(() => 0),
        threads: cpus.length,
        frequencyMHz: avgSpeed,
        temp: cpuTemp
      },
      mem: {
        total: memTotal,
        used: memUsed,
        free: memFree,
        usage: memTotal > 0 ? clamp((memUsed / memTotal) * 100, 0, 100) : 0
      },
      gpu,
      net,
      disk: {
        read: sensor ? sensor.diskRead : 0,
        write: sensor ? sensor.diskWrite : 0,
        available: sensor ? Boolean(sensor.available.disk) : false
      },
      temp: {
        cpu: cpuTemp,
        gpu: gpu.temp,
        available: cpuTemp !== null || gpu.temp !== null
      },
      volumes: this.volumes,
      uptime: uptimeSec,
      bootTime: Date.now() - uptimeSec * 1000,
      sensorError: sensor ? sensor.error : null,
      sensorAvailable: sensor ? sensor.available : null
    };
  }

  tick() {
    if (this.stopping) return;
    let snapshot;
    try {
      snapshot = this.buildSnapshot();
    } catch (error) {
      console.warn('采集失败：', error.message);
      return;
    }
    this.emit('data', snapshot);
  }

  getSystemSummary() {
    return {
      ...this.system,
      gpuNames: this.gpuNames,
      engines: {
        nvidia: Boolean(this.nvProcess),
        performanceCounters: Boolean(this.psProcess)
      }
    };
  }
}

module.exports = { Collector };
