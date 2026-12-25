// Phase 8 plumbing check: two authenticated WebSocket clients relay a
// protocol-validated signaling message through /ws/signaling.
import { spawn } from "node:child_process";
const PORT = 18788;
const base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ["backend/dist/server.js"], {
  env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", JWT_SECRET: "signal-smoke-secret" },
  stdio: ["ignore", "ignore", "pipe"],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(method, path, body) {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
function wsClient(token, deviceId) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/signaling?token=${token}&deviceId=${deviceId}`);
    const messages = [];
    ws.onopen = () => resolve({ ws, messages });
    ws.onerror = (e) => reject(new Error("ws error"));
    ws.onmessage = (ev) => messages.push(JSON.parse(ev.data));
  });
}
try {
  for (let i = 0; i < 30; i++) { try { if ((await req("GET", "/health")).status === 200) break; } catch {} await wait(300); }
  const reg = await req("POST", "/api/auth/register", { email: `sig${Date.now()}@example.com`, password: "signal-password-1" });
  const token = reg.body.accessToken;
  const phone = await wsClient(token, "phone-1");
  const laptop = await wsClient(token, "laptop-1");
  await wait(300);
  laptop.ws.send(JSON.stringify({ version: 1, type: "SESSION_START", requestId: "r1", deviceId: "phone-1", payload: { video: true, audio: false, control: true } }));
  await wait(500);
  const got = phone.messages.find((m) => m.type === "SESSION_START");
  console.log("phone received SESSION_START:", !!got, got?.payload);
  laptop.ws.send("not json");
  await wait(300);
  const err = laptop.messages.find((m) => m.type === "ERROR");
  console.log("invalid message rejected with ERROR:", !!err);
  laptop.ws.close(); phone.ws.close();
  const ok = !!got && !!err;
  console.log(ok ? "SIGNALING PASS" : "SIGNALING FAIL");
  process.exitCode = ok ? 0 : 1;
} finally { server.kill(); }
