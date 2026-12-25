import { useEffect } from "react";
import {
  Bell, ClipboardPaste, FolderSync, History, LayoutDashboard, MonitorSmartphone,
  MousePointer2, Puzzle, Satellite, Settings as SettingsIcon, Smartphone, Usb, Wifi, Cable,
} from "lucide-react";
import { useStore, type Page } from "./stores/devices";
import { Dashboard } from "./pages/Dashboard";
import { Placeholder } from "./pages/Placeholder";
import { DeviceInfoPage } from "./pages/DeviceInfo";
import { ConnectionPage } from "./pages/Connection";
import { SettingsPage } from "./pages/Settings";

const NAV: Array<{ id: Page; label: string; icon: typeof LayoutDashboard }> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "mirror", label: "Screen Mirror", icon: MonitorSmartphone },
  { id: "control", label: "Remote Control", icon: MousePointer2 },
  { id: "files", label: "File Manager", icon: FolderSync },
  { id: "clipboard", label: "Clipboard", icon: ClipboardPaste },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "apps", label: "Applications", icon: Puzzle },
  { id: "device", label: "Device Information", icon: Smartphone },
  { id: "connection", label: "Connection Manager", icon: Cable },
  { id: "history", label: "Transfer History", icon: History },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

const PHASES: Partial<Record<Page, { phase: string; description: string }>> = {
  mirror: { phase: "Phase 3 — Screen Mirroring", description: "Real-time H.264 screen video (scrcpy transport first, then native MediaProjection + WebRTC) will appear here for the USB-connected phone." },
  control: { phase: "Phase 4 — Remote Control", description: "Mouse/keyboard input mapped to Android touch & keys via the ADB input provider first, then the Accessibility provider when you enable it on the phone." },
  files: { phase: "Phase 5 — File Manager", description: "Two-panel browse (laptop ↔ phone) with chunked, checksummed transfers over ADB/USB first, then Wi-Fi/WebRTC data channels." },
  clipboard: { phase: "Phase 7 — Clipboard Sync", description: "Two-way, opt-in text clipboard sync respecting Android's background clipboard limits. Nothing is collected without your toggle." },
  notifications: { phase: "Phase 7 — Notifications", description: "Android NotificationListenerService events mirrored here, only after you grant notification access on the phone." },
  apps: { phase: "Phase 7 — Applications", description: "Installed-app list (name, package, version) within Android's package-visibility rules. No silent installs." },
  history: { phase: "Phase 5 — Transfer History", description: "Every file transfer will be recorded here with size, direction and state (the server never stores your files)." },
};

export default function App() {
  const { page, setPage, devices, adb, init } = useStore();
  useEffect(() => { init(); }, [init]);
  const connected = devices.filter((d) => d.state === "device").length;

  return (
    <div className="flex h-full">
      <aside className="flex flex-col shrink-0" style={{ width: 232, background: "#0d1219", borderRight: "1px solid var(--color-line)" }}>
        <div className="flex items-center gap-2.5 px-4 py-4">
          <div className="rounded-lg p-2" style={{ background: "linear-gradient(135deg,var(--color-accent),var(--color-accent2))" }}>
            <Smartphone size={18} color="white" />
          </div>
          <div>
            <div className="font-bold leading-tight">DroidLink</div>
            <div className="text-[11px]" style={{ color: "var(--color-dim)" }}>Android Remote Access</div>
          </div>
        </div>
        <nav className="px-2.5 space-y-0.5 flex-1 overflow-y-auto">
          {NAV.map((n) => (
            <div key={n.id} className={`navitem ${page === n.id ? "active" : ""}`} onClick={() => setPage(n.id)}>
              <n.icon size={16} /> <span className="flex-1">{n.label}</span>
              {n.id === "dashboard" && connected > 0 && (
                <span className="text-[11px] px-1.5 py-0.5 rounded-full" style={{ background: "#14532d", color: "#86efac" }}>{connected}</span>
              )}
            </div>
          ))}
        </nav>
        <div className="px-4 py-3 text-[11px]" style={{ borderTop: "1px solid var(--color-line)", color: "var(--color-dim)" }}>
          <div className="flex items-center gap-1.5">
            <span className="dot" style={{ background: adb.available ? "var(--color-ok)" : "var(--color-bad)" }} />
            {adb.available ? "ADB ready" : "ADB not found"}
          </div>
          <div className="flex items-center gap-1.5 mt-1.5"><Usb size={11} /> USB <Wifi size={11} className="ml-2" /> Wi-Fi <Satellite size={11} className="ml-2" /> Remote</div>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto p-6" style={{ minWidth: 0 }}>
        {page === "dashboard" && <Dashboard />}
        {page === "device" && <DeviceInfoPage />}
        {page === "connection" && <ConnectionPage />}
        {page === "settings" && <SettingsPage />}
        {PHASES[page] && (() => {
          const Icon = NAV.find((n) => n.id === page)!.icon;
          return <Placeholder icon={Icon} title={NAV.find((n) => n.id === page)!.label} {...PHASES[page]!} />;
        })()}
      </main>
    </div>
  );
}
