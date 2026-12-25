import type { LucideIcon } from "lucide-react";
import { Construction } from "lucide-react";
import { useStore } from "../stores/devices";

/** Honest placeholder for later phases: states the phase and what the
 *  current build already provides instead of pretending to work. */
export function Placeholder({ icon: Icon, title, phase, description }: {
  icon: LucideIcon; title: string; phase: string; description: string;
}) {
  const devices = useStore((s) => s.devices);
  const connected = devices.filter((d) => d.state === "device");
  return (
    <div>
      <h1 className="text-xl font-semibold">{title}</h1>
      <div className="card p-8 mt-5 max-w-2xl">
        <div className="flex items-center gap-3">
          <div className="rounded-xl p-3" style={{ background: "#182238" }}><Icon size={24} style={{ color: "var(--color-accent)" }} /></div>
          <div>
            <div className="font-semibold flex items-center gap-2"><Construction size={15} style={{ color: "var(--color-warn)" }} /> {phase}</div>
            <p className="text-sm mt-1" style={{ color: "var(--color-dim)" }}>{description}</p>
          </div>
        </div>
        <p className="text-sm mt-4" style={{ color: "#c3cedd" }}>
          {connected.length > 0
            ? <>Connected: <b>{connected.map((d) => d.model).join(", ")}</b> — this feature will attach to that session when its phase lands.</>
            : "No authorized device yet — connect via USB on the Dashboard and this page will light up with your phone."}
        </p>
      </div>
    </div>
  );
}
