import { execFileSync } from "node:child_process";
export async function build() {
  execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["tsc", "-p", "tsconfig.main.json"], { stdio: "inherit" });
}
if (import.meta.url === `file://${process.argv[1]}`.replace(/\\/g, "/")) await build();
