"use client";
import { useEffect, useRef, useState } from "react";
import { Maximize2, MonitorPlay } from "lucide-react";
import { wsUrl } from "./api";

export default function Desktop() {
  const el = useRef<HTMLDivElement>(null);
  const rfb = useRef<{ disconnect(): void } | null>(null);
  const [state, setState] = useState<"idle" | "connecting" | "on" | "off">("idle");
  const [pw, setPw] = useState("");

  const connect = async () => {
    setState("connecting");
    // @ts-expect-error noVNC ships without types
    const { default: RFB } = await import("@novnc/novnc/lib/rfb");
    const r = new RFB(el.current!, wsUrl("/ws/vnc"), { credentials: { password: pw } });
    r.scaleViewport = true;
    r.resizeSession = true;
    r.addEventListener("connect", () => setState("on"));
    r.addEventListener("disconnect", () => setState("off"));
    rfb.current = r;
  };

  useEffect(() => () => rfb.current?.disconnect(), []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {state !== "on" && (
        <div className="card" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <MonitorPlay size={18} />
          <div style={{ marginRight: "auto" }}>
            <div style={{ fontWeight: 600 }}>XFCE desktop</div>
            <div className="faint" style={{ fontSize: 13 }}>{state === "off" ? "Disconnected. Is the VNC service running?" : "Streams over the same secure tunnel as the dashboard."}</div>
          </div>
          <input className="input" type="password" placeholder="VNC password" style={{ width: 200, flex: "none" }} value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className="btn primary" onClick={connect} disabled={state === "connecting"}>{state === "connecting" ? "Connecting…" : "Connect"}</button>
        </div>
      )}
      <div className="vnc" style={{ height: state === "on" ? undefined : 0, border: state === "on" ? undefined : 0 }}>
        <div ref={el} />
      </div>
      {state === "on" && (
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" onClick={() => el.current?.requestFullscreen()}><Maximize2 size={13} /> Fullscreen</button>
          <button className="btn ghost" onClick={() => rfb.current?.disconnect()}>Disconnect</button>
        </div>
      )}
    </div>
  );
}
