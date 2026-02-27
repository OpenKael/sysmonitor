import { readFileSync } from "fs";
import { join } from "path";
import { cpus, totalmem, freemem, loadavg, hostname, uptime, networkInterfaces } from "os";
import { statfsSync } from "fs";

const PORT = 3333;
const DIR = import.meta.dir;

function getSystemStats() {
  const cpuList = cpus();
  const cpuUsages = cpuList.map((cpu) => {
    const total = Object.values(cpu.times).reduce((a, b) => a + b, 0);
    const idle = cpu.times.idle;
    return ((total - idle) / total) * 100;
  });
  const avgCpu = cpuUsages.reduce((a, b) => a + b, 0) / cpuUsages.length;

  const totalMem = totalmem();
  const freeMem = freemem();
  const usedMem = totalMem - freeMem;

  const disk = statfsSync("/");
  const diskTotal = disk.blocks * disk.bsize;
  const diskFree = disk.bfree * disk.bsize;
  const diskUsed = diskTotal - diskFree;

  const nets = networkInterfaces();
  let netInfo: { name: string; address: string }[] = [];
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === "IPv4" && !addr.internal) {
        netInfo.push({ name, address: addr.address });
      }
    }
  }

  const load = loadavg();

  return {
    timestamp: Date.now(),
    hostname: hostname(),
    uptime: uptime(),
    cpu: {
      cores: cpuList.length,
      model: cpuList[0]?.model || "Unknown",
      usage: Math.round(avgCpu * 10) / 10,
      perCore: cpuUsages.map((u) => Math.round(u * 10) / 10),
    },
    memory: {
      total: totalMem,
      used: usedMem,
      free: freeMem,
      percent: Math.round((usedMem / totalMem) * 1000) / 10,
    },
    disk: {
      total: diskTotal,
      used: diskUsed,
      free: diskFree,
      percent: Math.round((diskUsed / diskTotal) * 1000) / 10,
    },
    load: {
      "1m": Math.round(load[0] * 100) / 100,
      "5m": Math.round(load[1] * 100) / 100,
      "15m": Math.round(load[2] * 100) / 100,
    },
    network: netInfo,
  };
}

const clients = new Set<any>();

setInterval(() => {
  const stats = JSON.stringify(getSystemStats());
  for (const ws of clients) {
    ws.send(stats);
  }
}, 1000);

Bun.serve({
  port: PORT,
  fetch(req, server) {
    const url = new URL(req.url);

    if (url.pathname === "/ws") {
      if (server.upgrade(req)) return undefined;
      return new Response("WebSocket upgrade failed", { status: 500 });
    }

    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(readFileSync(join(DIR, "index.html")), {
        headers: { "Content-Type": "text/html" },
      });
    }

    return new Response("Not found", { status: 404 });
  },
  websocket: {
    open(ws) {
      clients.add(ws);
      ws.send(JSON.stringify(getSystemStats()));
    },
    close(ws) {
      clients.delete(ws);
    },
    message() {},
  },
});

console.log(`⚡ SysMonitor running on http://localhost:${PORT}`);
