const { Collector } = require('../lib/collector');
const collector = new Collector({ intervalMs: 1000 });
let count = 0;
collector.on('data', (data) => {
  count += 1;
  console.log(JSON.stringify({
    seq: data.seq,
    cpu: `${data.cpu.usage.toFixed(1)}%`, perCore: data.cpu.perCore.length,
    mem: `${data.mem.usage.toFixed(1)}%`,
    gpu: data.gpu,
    net: { rx: data.net.rx, tx: data.net.tx, name: data.net.name, ip: data.net.ip },
    disk: data.disk,
    temp: data.temp,
    volumes: data.volumes.map((v) => `${v.mount} ${Math.round(v.usage)}%`),
    uptime: Math.round(data.uptime)
  }, null, 2));
  if (count >= 3) {
    collector.stop();
    process.exit(0);
  }
});
collector.start();
setTimeout(() => {
  console.error('collector timeout', collector.getSystemSummary());
  collector.stop();
  process.exit(2);
}, 12000);
