'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const candidates = [
  path.join(root, 'runtime', 'electron', 'electron.exe'),
  path.join(root, 'runtime', 'electron', 'electron'),
  path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
];
const binary = candidates.find((file) => fs.existsSync(file));
if (!binary) {
  console.error('未找到 Electron 运行时。请先运行：npm run download:electron');
  console.error('如果下载成功，请将 electron 压缩包解压到 runtime/electron。');
  process.exit(1);
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const args = [root, ...process.argv.slice(2)];
const child = spawn(binary, args, {
  cwd: root,
  env,
  stdio: 'inherit',
  windowsHide: false
});
child.on('exit', (code) => process.exit(code ?? 0));
child.on('error', (error) => {
  console.error('启动失败：', error.message);
  process.exit(1);
});
