// Downloads the Electron runtime zip without running the package's postinstall.
const fs = require('fs');
const path = require('path');

const version = process.env.ELECTRON_VERSION || '38.8.6';
const url = `https://github.com/electron/electron/releases/download/v${version}/electron-v${version}-win32-x64.zip`;
const out = path.join(__dirname, '..', '.electron-cache', `electron-v${version}-win32-x64.zip`);

(async () => {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (fs.existsSync(out) && fs.statSync(out).size > 100_000_000) {
    console.log('already downloaded', out, fs.statSync(out).size);
    return;
  }
  console.log('downloading', url);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length') || 0);
  let received = 0;
  const tmp = out + '.part';
  const file = fs.createWriteStream(tmp);
  const reader = res.body.getReader();
  let last = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (!file.write(Buffer.from(value))) await new Promise(r => file.once('drain', r));
    if (Date.now() - last > 1500) {
      last = Date.now();
      console.log(`  ${(received / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`);
    }
  }
  await new Promise(r => file.end(r));
  fs.renameSync(tmp, out);
  console.log('saved', out, fs.statSync(out).size);
})().catch(err => { console.error(err); process.exit(1); });
