// CDP: connect phone link by USB, open Mirror & Control, enable Native video,
// wait for WebCodecs-decoded frames, screenshot.
import { writeFile } from "node:fs/promises";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 30; i++) {
  try { targets = await (await fetch("http://127.0.0.1:9223/json/list")).json(); if (targets.length) break; } catch {}
  await wait(500);
}
const page = targets.find((t) => t.type === "page" && t.title.includes("DroidLink")) ?? targets[0];
if (!page) { console.error("no CDP page"); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Page.enable"); await send("Runtime.enable");
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true }))?.result?.value;
const token = process.argv[2];

await evaluate(`(() => { const el = [...document.querySelectorAll('.navitem')].find(e => e.textContent.includes('Connection Manager')); el?.click(); })()`);
await wait(1500);
await evaluate(`(() => {
  const inputs = [...document.querySelectorAll('input')];
  const tok = inputs.find(i => (i.placeholder||'').includes('pairing token'));
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  if (tok) { setter.call(tok, '${token}'); tok.dispatchEvent(new Event('input', { bubbles: true })); }
})()`);
await wait(400);
console.log("usb:", await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Connect by USB')); if (b) { b.click(); return !b.disabled; } return 'nf'; })()`));
await wait(3000);
await evaluate(`(() => { const el = [...document.querySelectorAll('.navitem')].find(e => e.textContent.includes('Mirror & Control')); el?.click(); })()`);
await wait(1500);
console.log("native on:", await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Native video'); if (b) { b.click(); return true; } return false; })()`));
await wait(6000);
console.log("canvas:", await evaluate(`(() => { const c = document.querySelector('canvas'); return c ? c.width + 'x' + c.height : 'none'; })()`));
console.log("decode error shown:", await evaluate(`document.body.innerText.includes('video decode')`));
const shot = await send("Page.captureScreenshot", { format: "png" });
if (shot?.data) await writeFile("ui-native.png", Buffer.from(shot.data, "base64"));
ws.close();
console.log("NATIVE CHECK DONE");
