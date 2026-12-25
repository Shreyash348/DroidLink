// Drives the running Electron app over CDP: clicks sidebar pages,
// (optionally starts mirroring), and captures screenshots to ui-*.png.
// Launch first:  npx electron --remote-debugging-port=9223 .
import { writeFile } from "node:fs/promises";

const PORT = 9223;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 20; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch {}
  await wait(500);
}
const page = targets.find((t) => t.type === "page" && t.title.includes("DroidLink")) ?? targets[0];
if (!page) { console.error("no page target"); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Page.enable");
await send("Runtime.enable");

async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  return r?.result?.value;
}
async function clickText(text) {
  return evaluate(`(() => { const els = [...document.querySelectorAll('*')]; const el = els.find(e => e.children.length <= 2 && e.textContent.trim() === '${text}'); if (!el) return false; (el.closest('.navitem') || el).click(); return true; })()`);
}
async function shot(name) {
  await wait(1600);
  const r = await send("Page.captureScreenshot", { format: "png" });
  if (r?.data) { await writeFile(`ui-${name}.png`, Buffer.from(r.data, "base64")); console.log("shot", name); }
}

await wait(2500);
console.log("dashboard text has phone:", await evaluate(`document.body.innerText.includes('CPH2495')`));
await shot("dashboard");

for (const [label, file] of [["Mirror & Control", "mirror"], ["File Manager", "files"], ["Applications", "apps"], ["Notifications", "notifications"]]) {
  console.log(label, "click:", await clickText(label));
  await shot(file);
}

// Start scrcpy video from the merged page, confirm it launched, screenshot, stop.
await clickText("Mirror & Control");
await wait(800);
console.log("live frame present:", await evaluate(`!!document.querySelector('img[alt="Phone screen"]')`));
await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Start scrcpy')); if (b) b.click(); return !!b; })()`);
await wait(5000);
console.log("mirror status text:", await evaluate(`document.body.innerText.includes('scrcpy video since')`));
await shot("mirror-running");
await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Stop'); if (b) b.click(); return !!b; })()`);
await wait(1500);
ws.close();
console.log("UI SHOTS DONE");
