// Impersonates the phone app's TCP server: accepts the laptop's AUTH,
// replies AUTH_OK, then sends INPUT_TOUCH + INPUT_KEY like a tap on the
// laptop screen would. Verifies Windows-side input injection (cursor moves).
import { createServer } from "node:net";
import { execFileSync } from "node:child_process";

const server = createServer((sock) => {
  let buf = "";
  let sent = false;
  sock.on("data", (chunk) => {
    buf += chunk.toString();
    if (!sent && buf.includes('"AUTH"')) {
      sent = true;
      sock.write(JSON.stringify({ type: "AUTH_OK", device: "FakePhone" }) + "\n");
      setTimeout(() => {
        sock.write(JSON.stringify({ type: "INPUT_TOUCH", action: "tap", x: 0.25, y: 0.25 }) + "\n");
        console.log("fake phone sent tap(0.25,0.25) (once, no volume key)");
      }, 600);
    }
  });
  sock.on("error", () => undefined);
});
await new Promise((res) => server.listen(27184, "127.0.0.1", res));
console.log("fake phone listening on 27184");

// Drive Electron UI: Connection page, token + IP, Connect by IP
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 20; i++) {
  try { targets = await (await fetch("http://127.0.0.1:9223/json/list")).json(); if (targets.length) break; } catch {}
  await wait(500);
}
const page = targets.find((t) => t.type === "page" && t.title.includes("DroidLink")) ?? targets[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Runtime.enable");
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true }))?.result?.value;
await evaluate(`(() => { const el = [...document.querySelectorAll('.navitem')].find(e => e.textContent.includes('Connection Manager')); el?.click(); })()`);
await wait(1200);
await evaluate(`(() => {
  const inputs = [...document.querySelectorAll('input')];
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  const tok = inputs.find(i => (i.placeholder||'').includes('pairing token'));
  const ip = inputs.find(i => (i.placeholder||'').includes('phone IP'));
  if (tok) { setter.call(tok, 'test-token'); tok.dispatchEvent(new Event('input', { bubbles: true })); }
  if (ip) { setter.call(ip, '127.0.0.1'); ip.dispatchEvent(new Event('input', { bubbles: true })); }
  return [!!tok, !!ip];
})()`);
await wait(400);
console.log("connect-by-ip click:", await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Connect by IP')); if (b) { b.click(); return !b.disabled; } return 'nf'; })()`));
await wait(3500);
const cursor = execFileSync("powershell.exe", ["-NoProfile", "-Command",
  "Add-Type -AssemblyName System.Windows.Forms; $p=[System.Windows.Forms.Cursor]::Position; \"$($p.X),$($p.Y)\""],
  { encoding: "utf8" }).trim();
console.log("cursor after phone tap (expect near top-left ~2% of screen):", cursor);
ws.close();
server.close();
console.log("FAKE PHONE DONE");
