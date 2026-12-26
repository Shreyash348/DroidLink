import { Smartphone } from "lucide-react";
import { useStore, fmtBytes, groupDevices } from "../stores/devices";

export function DeviceInfoPage() {
  const devices = useStore((s) => s.devices);
  const authorized = groupDevices(devices).filter((g) => g.primary.state === "device").map((g) => g.primary);
  if (authorized.length === 0) {
    return (
      <div>
        <h1 className="text-xl font-semibold">Device Information</h1>
        <div className="card p-8 mt-5 max-w-2xl text-sm" style={{ color: "var(--color-dim)" }}>
          <Smartphone size={22} className="mb-2" /> Connect and authorize a phone over USB (Dashboard) to see its details here.
          {devices.length > 0 && <> Detected but not authorized: {devices.map((d) => `${d.model} (${d.state})`).join(", ")}.</>}
        </div>
      </div>
    );
  }
  const rows = (d: (typeof authorized)[number]) => [
    ["Model", d.model], ["Manufacturer", d.manufacturer || "—"],
    ["Android", d.androidVersion ? `${d.androidVersion} (API ${d.apiLevel ?? "—"})` : "—"],
    ["Serial", d.serial],
    ["Battery", d.batteryPercent != null ? `${d.batteryPercent}%${d.charging ? " · charging" : ""}` : "—"],
    ["Storage", d.storageTotalBytes ? `${fmtBytes(d.storageTotalBytes - (d.storageFreeBytes ?? 0))} used · ${fmtBytes(d.storageFreeBytes)} free of ${fmtBytes(d.storageTotalBytes)}` : "—"],
    ["Screen", d.screenWidth ? `${d.screenWidth} × ${d.screenHeight}` : "—"],
    ["Connection", d.connectionType === "usb" ? "USB (ADB)" : "Wi-Fi (ADB)"],
  ] as const;
  return (
    <div>
      <h1 className="text-xl font-semibold">Device Information</h1>
      <div className="grid gap-4 mt-5" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(400px,1fr))" }}>
        {authorized.map((d) => (
          <div key={d.serial} className="card p-5">
            <div className="font-semibold mb-3">{d.model}</div>
            <dl className="text-sm space-y-2">
              {rows(d).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4">
                  <dt style={{ color: "var(--color-dim)" }}>{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}
