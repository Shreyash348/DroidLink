// CDP drive: Connection page -> fill pairing token -> Connect by USB ->
// Share laptop screen -> report framesSent from the UI.
import { writeFile } from "node:fs/promises";
const PORT = 9223;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 20; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch {}
  await wait(500);
}
const page = targets.find((t) => t.type === "page" && t.title.includes("DroidLink")) ?? targets[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Page.enable"); await send("Runtime.enable");
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true }))?.result?.value;

const token = process.argv[2];
await evaluate(`(() => { const el = [...document.querySelectorAll('.navitem')].find(e => e.textContent.includes('Connection Manager')); el?.click(); return !!el; })()`);
await wait(1500);
const filled = await evaluate(`(() => {
  const inputs = [...document.querySelectorAll('input')];
  const tok = inputs.find(i => (i.placeholder||'').includes('pairing token'));
  if (!tok) return 'no token input';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(tok, '${token}');
  tok.dispatchEvent(new Event('input', { bubbles: true }));
  return 'filled';
})()`);
console.log("token fill:", filled);
await wait(400);
console.log("usb click:", await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Connect by USB')); if (b) { b.click(); return !b.disabled; } return 'not found'; })()`));
await wait(3500);
const statusText = await evaluate("document.body.innerText.includes('Phone app connected') ? 'connected-msg' : (document.body.innerText.match(/Connected \\((usb|wifi|internet)\\)/)?.[0] ?? 'no status')");
console.log("after connect text:", statusText);
await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Share laptop screen')); if (b) b.click(); return !!b; })()`);
await wait(4000);
console.log("frames:", await evaluate(`document.body.innerText.match(/frames sent: \\d+/)?.[0] ?? 'none'`));
const shot = await send("Page.captureScreenshot", { format: "png" });
if (shot?.data) await writeFile("ui-link.png", Buffer.from(shot.data, "base64"));
ws.close();
console.log("LINK CHECK DONE");
