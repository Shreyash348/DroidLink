import { writeFile } from "node:fs/promises";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 30; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT || 9223}/json/list`)).json(); if (targets.length) break; } catch {}
  await wait(500);
}
const page = targets.find((t) => t.type === "page" && t.title.includes("DroidLink")) ?? targets[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Runtime.enable"); await send("Page.enable");
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true }))?.result?.value;

console.log("link status via API:", await evaluate(`window.droidlink?.linkStatus().then(s => JSON.stringify(s))`));
console.log("subscribe:", await evaluate(`(() => { window.__fc = 0; __unsub = window.droidlink?.onLinkFrame(f => { window.__fc++; window.__lastKey = f.key; window.__lastLen = f.dataB64.length; }); return typeof __unsub; })()`));
await wait(5000);
console.log("frames received in 5s:", await evaluate(`window.__fc`), "lastKey:", await evaluate(`window.__lastKey`), "lastLen:", await evaluate(`window.__lastLen`));
console.log("canvas:", await evaluate(`(() => { const c = document.querySelector('canvas'); return c ? c.width + 'x' + c.height : 'none'; })()`));
console.log("body has decode error:", await evaluate(`document.body.innerText.includes('video decode')`));
console.log("error text:", await evaluate(`document.body.innerText.match(/video decode:[^\\n]*/)?.[0] ?? 'none'`));
const shot = await send("Page.captureScreenshot", { format: "png" });
if (shot?.data) await writeFile("ui-diag.png", Buffer.from(shot.data, "base64"));
ws.close();
console.log("DIAG DONE");
