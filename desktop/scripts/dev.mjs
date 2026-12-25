import { spawn } from "node:child_process";
import { build } from "./build-main.mjs";

// Dev loop: build main+preload once, start Vite, then launch Electron
// pointed at the Vite server. Ctrl-C stops everything.
await build();
const vite = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["vite"], { stdio: "inherit" });
await new Promise((r) => setTimeout(r, 1500));
const electron = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["electron", "."], {
  stdio: "inherit",
  env: { ...process.env, DROIDLINK_DEV_URL: "http://localhost:5173" },
});
const stop = () => { vite.kill(); electron.kill(); process.exit(0); };
process.on("SIGINT", stop);
electron.on("exit", stop);
