import { useEffect, useState } from "react";
import { Battery, BatteryCharging, Cable, Cpu, FolderSync, HardDrive, MonitorSmartphone, Puzzle, RefreshCw, Smartphone, Usb, Wifi } from "lucide-react";
import { useStore, fmtBytes, groupDevices, type DeviceGroup } from "../stores/devices";
import type { DeviceInfo } from "@droidlink/shared";

function transportLabel(t: DeviceInfo): string {
  return t.connectionType === "usb" ? "USB" : `TCP ${t.serial}`;
}

function stateColor(d: DeviceInfo) {
  if (d.state === "device") return "var(--color-ok)";
  if (d.state === "unauthorized") return "var(--color-warn)";
  return "var(--color-bad)";
}
function stateLabel(d: DeviceInfo) {
  if (d.state === "device") return "Connected";
  if (d.state === "unauthorized") return "Unauthorized — tap “Allow USB debugging” on the phone";
  if (d.state === "offline") return "Offline";
  return "Unknown state";
}

function DeviceCard({ group }: { group: DeviceGroup }) {
  const d = group.primary;
  const setPage = useStore((s) => s.setPage);
  const storagePct = d.storageTotalBytes ? Math.round(((d.storageTotalBytes - (d.storageFreeBytes ?? 0)) / d.storageTotalBytes) * 100) : null;
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-xl p-2.5" style={{ background: "#182238" }}>
            <Smartphone size={26} style={{ color: "var(--color-accent)" }} />
          </div>
          <div>
            <div className="font-semibold">{d.model}</div>
            <div className="text-xs" style={{ color: "var(--color-dim)" }}>
              {d.manufacturer || "Android"} · Android {d.androidVersion || "—"}{d.apiLevel ? ` (API ${d.apiLevel})` : ""}
            </div>
            <div className="text-xs mt-0.5" style={{ color: "var(--color-dim)" }}>
              {group.transports.length > 1
                ? <>1 phone · {group.transports.length} transports: {group.transports.map(transportLabel).join(" · ")}</>
                : <>Serial {d.serial}</>}
            </div>
          </div>
        </div>
        <span className="flex items-center gap-1.5 text-xs font-medium">
          <span className="dot pulse" style={{ background: stateColor(d) }} />{stateLabel(d)}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-3 mt-4 text-sm">
        <div>
          <div className="text-xs flex items-center gap-1" style={{ color: "var(--color-dim)" }}>
            {d.charging ? <BatteryCharging size={13} /> : <Battery size={13} />} Battery
          </div>
          <div className="font-medium mt-0.5">{d.batteryPercent != null ? `${d.batteryPercent}%${d.charging ? " · charging" : ""}` : "—"}</div>
        </div>
        <div>
          <div className="text-xs flex items-center gap-1" style={{ color: "var(--color-dim)" }}><HardDrive size={13} /> Storage free</div>
          <div className="font-medium mt-0.5">{fmtBytes(d.storageFreeBytes)}{d.storageTotalBytes ? ` of ${fmtBytes(d.storageTotalBytes)}` : ""}</div>
        </div>
        <div>
          <div className="text-xs flex items-center gap-1" style={{ color: "var(--color-dim)" }}>
            {d.connectionType === "usb" ? <Usb size={13} /> : <Wifi size={13} />} Via
          </div>
          <div className="font-medium mt-0.5">{d.connectionType === "usb" ? "USB (ADB)" : "Wi-Fi (ADB)"}</div>
        </div>
      </div>
      {storagePct != null && (
        <div className="mt-3">
          <div className="h-1.5 rounded-full" style={{ background: "#1c2636" }}>
            <div className="h-1.5 rounded-full" style={{ width: `${storagePct}%`, background: "linear-gradient(90deg,var(--color-accent),var(--color-accent2))" }} />
          </div>
          <div className="text-[11px] mt-1" style={{ color: "var(--color-dim)" }}>{storagePct}% used</div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mt-4">
        <button className="btn btn-primary" disabled={d.state !== "device"} onClick={() => setPage("mirror")}>
          <MonitorSmartphone size={14} /> Screen Mirror
        </button>
        <button className="btn" disabled={d.state !== "device"} onClick={() => setPage("files")}>File Manager</button>
        <button className="btn" disabled={d.state !== "device"} onClick={() => setPage("device")}>Device Info</button>
      </div>
      {d.state !== "device" && (
        <p className="text-xs mt-3" style={{ color: "var(--color-warn)" }}>
          {d.state === "unauthorized"
            ? "Unlock the phone and tap “Allow” on the USB debugging prompt, then DroidLink will connect automatically."
            : "Check the USB cable / debugging is enabled (Settings → Developer options → USB debugging)."}
        </p>
      )}
    </div>
  );
}

export function Dashboard() {
  const { devices, adb, error, loading, refresh, setPage } = useStore();
  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Dashboard</h1>
          <p className="text-sm mt-0.5" style={{ color: "var(--color-dim)" }}>
            {adb.available ? <>ADB ready · <span className="font-mono text-xs">{adb.path}</span></> : "ADB not found"}
          </p>
        </div>
        <button className="btn" onClick={() => void refresh()}><RefreshCw size={14} /> Refresh</button>
      </div>

      {error && (
        <div className="card p-4 mt-4 text-sm" style={{ borderColor: "#5b3a2a", color: "#fca5a5" }}>
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2 mt-4">
        <button className="btn btn-primary" onClick={() => setPage("mirror")}><MonitorSmartphone size={15} /> Mirror & Control</button>
        <button className="btn" onClick={() => setPage("files")}><FolderSync size={15} /> Files</button>
        <button className="btn" onClick={() => setPage("apps")}><Puzzle size={15} /> Apps</button>
        <button className="btn" onClick={() => setPage("connection")}><Cable size={15} /> Connect / Pairing</button>
      </div>

      {loading && devices.length === 0 ? (
        <div className="card p-10 mt-5 text-center text-sm" style={{ color: "var(--color-dim)" }}>
          <RefreshCw size={18} className="inline animate-spin mr-2" /> Scanning for Android devices…
        </div>
      ) : devices.length === 0 ? (
        <div className="card p-8 mt-5">
          <div className="flex items-center gap-3">
            <div className="rounded-xl p-3" style={{ background: "#182238" }}><Cable size={24} style={{ color: "var(--color-accent)" }} /></div>
            <div>
              <div className="font-semibold">No Android device detected yet</div>
              <div className="text-sm" style={{ color: "var(--color-dim)" }}>DroidLink checks over USB every 3 seconds when the app is open.</div>
            </div>
          </div>
          <ol className="list-decimal ml-6 mt-4 space-y-1.5 text-sm" style={{ color: "#c3cedd" }}>
            <li>Plugin your phone with a USB data cable (charge-only cables won't work).</li>
            <li>On the phone: <b>Settings → About phone</b>, tap <b>Build number</b> 7 times to enable Developer options.</li>
            <li>Enable <b>USB debugging</b>, then tap <b>Allow</b> on the “Allow USB debugging?” prompt.</li>
            <li>For wireless later: Developer options → <b>Wireless debugging</b> (Phase 6).</li>
          </ol>
          <p className="text-xs mt-4" style={{ color: "var(--color-dim)" }}>
            Screen mirroring and remote control (Phases 3–4) plug into the detected device shown here.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 mt-5" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(420px,1fr))" }}>
          {groupDevices(devices).map((g) => <DeviceCard key={g.key} group={g} />)}
        </div>
      )}
    </div>
  );
}
