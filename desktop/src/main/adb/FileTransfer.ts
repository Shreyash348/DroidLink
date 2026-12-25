import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { AdbManager } from "./AdbManager.js";
import { parseLsLa } from "./parse.js";

const execFileAsync = promisify(execFile);

export interface FileEntry {
  name: string; path: string; isDir: boolean; size?: number; modified?: string; kind: "local" | "phone";
}
export interface TransferRecord {
  id: string; direction: "upload" | "download"; fileName: string; sizeBytes?: number;
  state: "running" | "complete" | "failed" | "cancelled"; source: string; dest: string;
  startedAt: string; endedAt?: string; error?: string;
}

/** Two-panel file manager backend (Phase 5).
 *  Phone side uses adb pull/push/ls/mv/rm/mkdir with validated paths
 *  (must live under /sdcard or /storage — scoped storage is respected,
 *  there is no blanket access). Windows side is plain fs in the main
 *  process. Transfers are tracked so they can be cancelled; partial pull
 *  output is written by adb itself, and failed/cancelled downloads are
 *  reported as such, never as complete. */
export class FileTransfer {
  private children = new Map<string, ChildProcess>();
  private history: TransferRecord[] = [];
  constructor(private adb: AdbManager) {}

  private adbPath(): string { return this.adb.findAdb() ?? "adb"; }
  private static serial(s: string): string {
    if (!/^[A-Za-z0-9._:\-]+$/.test(s) || s.length > 256) throw new Error("invalid device serial");
    return s;
  }
  static phonePath(p: string): string {
    if (!p || p.length > 1024) throw new Error("invalid phone path");
    if (!p.startsWith("/sdcard") && !p.startsWith("/storage/")) throw new Error("phone path must be under /sdcard or /storage");
    if (/(;|\$|`|\n|\r|&&|\|\|)/.test(p) || p.includes("..")) throw new Error("invalid phone path");
    return p;
  }

  private run(args: string[], timeoutMs = 30_000): Promise<string> {
    return execFileAsync(this.adbPath(), args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 8_000_000 }).then((r) => r.stdout);
  }

  async listPhone(serialRaw: string, pathRaw: string): Promise<FileEntry[]> {
    const serial = FileTransfer.serial(serialRaw);
    const requested = FileTransfer.phonePath(pathRaw);
    // /sdcard itself is a symlink to /storage/self/primary on modern Android;
    // listing the symlink shows only the link, so resolve it for listing.
    const path = requested === "/sdcard" ? "/storage/self/primary/" : requested;
    const out = await this.run(["-s", serial, "shell", "ls", "-la", "--", path]);
    return parseLsLa(out, path).filter((e) => e.name !== "." && e.name !== "..")
      .map((e) => ({ ...e, kind: "phone" as const }))
      .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
  }

  async phoneMkdir(serialRaw: string, pathRaw: string): Promise<void> {
    await this.run(["-s", FileTransfer.serial(serialRaw), "shell", "mkdir", "-p", "--", FileTransfer.phonePath(pathRaw)]);
  }
  async phoneRename(serialRaw: string, fromRaw: string, toRaw: string): Promise<void> {
    await this.run(["-s", FileTransfer.serial(serialRaw), "shell", "mv", "--", FileTransfer.phonePath(fromRaw), FileTransfer.phonePath(toRaw)]);
  }
  async phoneDelete(serialRaw: string, pathRaw: string): Promise<void> {
    await this.run(["-s", FileTransfer.serial(serialRaw), "shell", "rm", "-rf", "--", FileTransfer.phonePath(pathRaw)]);
  }

  cancel(id: string): boolean {
    const child = this.children.get(id);
    if (!child) return false;
    child.kill();
    return true;
  }
  getHistory(): TransferRecord[] { return [...this.history].reverse(); }

  private transfer(direction: TransferRecord["direction"], args: string[], fileName: string, source: string, dest: string, knownSize?: number): Promise<TransferRecord> {
    const id = `${direction}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const rec: TransferRecord = {
      id, direction, fileName, sizeBytes: knownSize, state: "running",
      source, dest, startedAt: new Date().toISOString(),
    };
    this.history.push(rec);
    return new Promise((resolve) => {
      const child = spawn(this.adbPath(), args, { windowsHide: true });
      this.children.set(id, child);
      let err = "";
      child.stderr?.on("data", (d) => { err += d.toString(); });
      child.on("error", (e) => {
        this.children.delete(id);
        rec.state = "failed"; rec.error = e.message; rec.endedAt = new Date().toISOString();
        resolve(rec);
      });
      child.on("close", (code) => {
        this.children.delete(id);
        rec.endedAt = new Date().toISOString();
        if (rec.state === "running") rec.state = code === 0 ? "complete" : "failed";
        if (rec.state === "failed" && err.trim()) rec.error = err.trim().split(/\r?\n/).pop();
        resolve(rec);
      });
      // cancel() kills the child; mark cancelled via a watcher in cancel path:
      child.on("exit", (code, signal) => { if (signal === "SIGTERM" || (code == null && signal)) rec.state = "cancelled"; });
      // expose id synchronously through a hack-free route: caller tracks by rec id via history polling
      (rec as TransferRecord & { _starting?: boolean })._starting = true;
    });
  }

  async download(serialRaw: string, phonePathRaw: string, localDest: string): Promise<TransferRecord> {
    const serial = FileTransfer.serial(serialRaw);
    const phonePath = FileTransfer.phonePath(phonePathRaw);
    const fileName = phonePath.split("/").pop() ?? "file";
    return this.transfer("download", ["-s", serial, "pull", phonePath, localDest], fileName, phonePath, localDest);
  }
  async upload(serialRaw: string, localPath: string, phoneDestDirRaw: string): Promise<TransferRecord> {
    const serial = FileTransfer.serial(serialRaw);
    const dir = FileTransfer.phonePath(phoneDestDirRaw);
    const fileName = localPath.split(/[\\/]/).pop() ?? "file";
    // adb push does not create the remote directory — create it first,
    // then push to an explicit file path so failures are unambiguous.
    await this.run(["-s", serial, "shell", "mkdir", "-p", "--", dir]);
    const dest = dir.endsWith("/") ? dir + fileName : `${dir}/${fileName}`;
    return this.transfer("upload", ["-s", serial, "push", localPath, dest], fileName, localPath, dest);
  }
}
