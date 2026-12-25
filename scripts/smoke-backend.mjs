// Smoke test: boots the built backend on a scratch port and exercises
// health → register → pair → session lifecycle with real HTTP calls.
import { spawn } from "node:child_process";
const PORT = 18787;
const base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ["backend/dist/server.js"], {
  env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", JWT_SECRET: "smoke-test-secret" },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(method, path, body, token) {
  const r = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
try {
  for (let i = 0; i < 30; i++) {
    try { const h = await req("GET", "/health"); if (h.status === 200) break; } catch {}
    await wait(300);
  }
  const health = await req("GET", "/health");
  console.log("health:", health.status, health.body.status);
  const creds = { email: `smoke${Date.now()}@example.com`, password: "smoke-password-1" };
  const reg = await req("POST", "/api/auth/register", creds);
  console.log("register:", reg.status, reg.body.accessToken ? "token ok" : "NO TOKEN");
  const token = reg.body.accessToken;
  const pair = await req("POST", "/api/devices/pair", { name: "Smoke Phone", platform: "android", serial: "R58SMOKE" }, token);
  console.log("pair:", pair.status, pair.body.device?.name, pair.body.pairingToken ? "pairingToken issued" : "NO TOKEN");
  const list = await req("GET", "/api/devices", null, token);
  console.log("devices:", list.status, `count=${list.body.devices?.length}`);
  const ses = await req("POST", "/api/sessions", { deviceId: pair.body.device.id, options: { video: true } }, token);
  console.log("session create:", ses.status, ses.body.session?.state);
  const ap = await req("POST", `/api/sessions/${ses.body.session.id}/approve`, {}, token);
  console.log("session approve:", ap.status, ap.body.session?.state);
  const bad = await req("GET", "/api/devices");
  console.log("unauth devices (expect 401):", bad.status);
  const ok = health.status === 200 && reg.status === 201 && pair.status === 201 && list.body.devices?.length === 1 && ap.body.session?.state === "active" && bad.status === 401;
  console.log(ok ? "SMOKE PASS" : "SMOKE FAIL");
  process.exitCode = ok ? 0 : 1;
} finally {
  server.kill();
}
