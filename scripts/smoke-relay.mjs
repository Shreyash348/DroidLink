// Mobile/internet relay check: register a relay token, connect phone+laptop
// WebSocket clients with it, relay a frame-sized payload laptop -> phone.
import { spawn } from "node:child_process";
const PORT = 18799;
const base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ["backend/dist/server.js"], {
  env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", JWT_SECRET: "relay-smoke-secret" },
  stdio: ["ignore", "ignore", "pipe"],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (let i = 0; i < 30; i++) {
    try { const r = await fetch(base + "/health"); if (r.ok) break; } catch {}
    await wait(300);
  }
  const token = "relay-smoke-token-123456";
  const reg = await fetch(base + "/api/relay/register", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }),
  });
  console.log("register:", reg.status);
  const mk = (deviceId) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/signaling?token=${token}&deviceId=${deviceId}`);
    const msgs = [];
    ws.onopen = () => resolve({ ws, msgs });
    ws.onerror = () => reject(new Error("ws fail " + deviceId));
    ws.onmessage = (ev) => msgs.push(JSON.parse(ev.data));
  });
  const phone = await mk("phone");
  const laptop = await mk("laptop");
  await wait(300);
  laptop.ws.send(JSON.stringify({
    version: 1, type: "CONNECTION_STATUS", requestId: "f1", deviceId: "phone",
    payload: { kind: "frame", png: "aGVsbG8=", w: 854, h: 480 },
  }));
  await wait(500);
  const got = phone.msgs.find((m) => m.payload?.kind === "frame");
  console.log("phone received relayed frame:", !!got, got?.payload?.png);
  laptop.ws.close(); phone.ws.close();
  console.log(reg.status === 200 && got ? "RELAY PASS" : "RELAY FAIL");
  process.exitCode = reg.status === 200 && got ? 0 : 1;
} finally { server.kill(); }
