'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const runtime = path.join(root, 'runtime', 'electron');
const electronExe = path.join(runtime, 'electron.exe');
const distRoot = path.join(root, 'dist');
const appDir = path.join(distRoot, 'AuroraMonitor');
const appResources = path.join(appDir, 'resources', 'app');
const targetExe = path.join(appDir, 'AuroraMonitor.exe');

function copyDir(source, target, filter = () => true) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const src = path.join(source, entry.name);
    const dest = path.join(target, entry.name);
    if (!filter(src, entry)) continue;
    if (entry.isDirectory()) copyDir(src, dest, filter);
    else fs.copyFileSync(src, dest);
  }
}

if (!fs.existsSync(electronExe)) {
  console.error('缺少 runtime/electron。请先运行 npm run download:electron，然后解压到 runtime/electron。');
  process.exit(1);
}

fs.rmSync(appDir, { recursive: true, force: true });
fs.mkdirSync(appDir, { recursive: true });

// Copy the Electron runtime, then rename the launcher.
for (const entry of fs.readdirSync(runtime, { withFileTypes: true })) {
  if (entry.name === 'electron.exe') continue;
  const src = path.join(runtime, entry.name);
  const dest = path.join(appDir, entry.name);
  if (entry.isDirectory()) copyDir(src, dest);
  else fs.copyFileSync(src, dest);
}
fs.copyFileSync(electronExe, targetExe);

const rcedit = path.join(root, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
const icon = path.join(root, 'src', 'assets', 'icon.ico');
if (fs.existsSync(rcedit) && fs.existsSync(icon)) {
  const result = spawnSync(rcedit, [
    targetExe,
    '--set-icon', icon,
    '--set-file-version', '1.10.2.0',
    '--set-product-version', '1.10.2.0',
    '--set-version-string', 'ProductName', 'AURORA 副屏监控',
    '--set-version-string', 'FileDescription', 'AURORA 液态玻璃副屏硬件监控面板',
    '--set-version-string', 'CompanyName', 'AURORA Studio',
    '--set-version-string', 'LegalCopyright', 'AURORA Studio'
  ], { windowsHide: true });
  if (result.status !== 0) console.warn('设置应用图标失败，可继续使用默认图标。', result.stderr?.toString() || '');
}

const appFiles = ['package.json', 'main.js', 'preload.js', 'lib', 'collector', 'config', 'src', 'extensions'];
for (const file of appFiles) {
  const src = path.join(root, file);
  const dest = path.join(appResources, file);
  if (fs.statSync(src).isDirectory()) {
    copyDir(src, dest, (sourcePath) => !sourcePath.includes(`${path.sep}node_modules${path.sep}`));
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

// Ship a tiny launcher for people who unpack the portable build.
fs.writeFileSync(path.join(distRoot, '启动 AURORA.cmd'), [
  '@echo off',
  'cd /d "%~dp0"',
  'start "" "%~dp0AuroraMonitor\\AuroraMonitor.exe"'
].join('\r\n'), 'utf8');

fs.writeFileSync(path.join(distRoot, 'AURORA 启动说明.txt'), [
  'AURORA 副屏硬件监控面板',
  '',
  '1. 双击 AuroraMonitor/AuroraMonitor.exe 启动（或使用同目录的「启动 AURORA.cmd」）。',
  '2. 首次启动会自动识别副屏；若只有一块屏幕，会使用主屏。',
  '3. 鼠标移动到屏幕右上角可打开设置，或按 Ctrl+Alt+M。',
  '4. 设置里可以开关开机自启、全屏、置顶、刷新率、组件与背景。',
  '5. 右侧「行为 → 退出 AURORA」或托盘菜单可退出并停止采集。',
  '',
  '配置与自定义壁纸保存在：%APPDATA%\\AuroraMonitor',
  '（如设置了 AURORA_USER_DATA 环境变量，则使用该目录。）'
].join('\r\n'), 'utf8');

fs.writeFileSync(path.join(distRoot, '创建桌面快捷方式.cmd'), [
  '@echo off',
  'cd /d "%~dp0"',
  'powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath(\'Desktop\')+\'\\AURORA 副屏监控.lnk\'); $s.TargetPath=\'%~dp0AuroraMonitor\\AuroraMonitor.exe\'; $s.IconLocation=\'%~dp0AuroraMonitor\\resources\\app\\src\\assets\\icon.ico\'; $s.WorkingDirectory=\'%~dp0AuroraMonitor\'; $s.Description=\'AURORA 副屏硬件监控面板\'; $s.Save()"',
  'echo 已创建桌面快捷方式：AURORA 副屏监控',
  'pause'
].join('\r\n'), 'utf8');

console.log('打包完成：', appDir);
console.log('启动程序：', targetExe);
