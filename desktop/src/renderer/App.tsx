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
import { MirrorPage } from "./pages/Mirror";
import { ControlPage } from "./pages/Control";
import { FilesPage } from "./pages/Files";
import { ClipboardPage, NotificationsPage, AppsPage, HistoryPage } from "./pages/Extras";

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
  // All sidebar pages are now backed by real features (Phases 3-7).
  // This map is retained only as a fallback for future pages.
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
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap"><Usb size={11} /> USB · Tether <Wifi size={11} className="ml-2" /> Wi-Fi <Satellite size={11} className="ml-2" /> BT · Remote</div>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto p-6" style={{ minWidth: 0 }}>
        {page === "dashboard" && <Dashboard />}
        {page === "mirror" && <MirrorPage />}
        {page === "control" && <ControlPage />}
        {page === "files" && <FilesPage />}
        {page === "clipboard" && <ClipboardPage />}
        {page === "notifications" && <NotificationsPage />}
        {page === "apps" && <AppsPage />}
        {page === "device" && <DeviceInfoPage />}
        {page === "connection" && <ConnectionPage />}
        {page === "history" && <HistoryPage />}
        {page === "settings" && <SettingsPage />}
        {PHASES[page] && (() => {
          const Icon = NAV.find((n) => n.id === page)!.icon;
          return <Placeholder icon={Icon} title={NAV.find((n) => n.id === page)!.label} {...PHASES[page]!} />;
        })()}
      </main>
    </div>
  );
}
