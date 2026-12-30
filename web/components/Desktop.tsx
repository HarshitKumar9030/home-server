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
    rfb.current?.disconnect();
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

  const busy = state === "connecting";
  return (
    <>
      {state !== "on" && (
        <form className="connect" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          <h2>{state === "off" ? "Disconnected" : "Open the desktop"}</h2>
          <p>{state === "off" ? "Check the VNC password, and that the VNC service is running, then connect again." : "The full XFCE desktop, in this page. Use the VNC password you set during install."}</p>
          <div className="connect-row">
            <input className="input" type="password" autoComplete="current-password" placeholder="VNC password" aria-label="VNC password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button className="btn primary" disabled={busy || !pw}><MonitorPlay size={15} /> {busy ? "Connecting…" : state === "off" ? "Connect again" : "Connect"}</button>
          </div>
        </form>
      )}
      {state === "on" && (
        <div className="link-bar" role="status"><span className="dot" data-tone="ok" /> Connected
          <div className="end">
            <button className="btn" onClick={() => el.current?.requestFullscreen()}><Maximize2 size={13} /> Full screen</button>
            <button className="btn ghost" onClick={() => rfb.current?.disconnect()}>Disconnect</button>
          </div>
        </div>
      )}
      <div className="vnc" style={{ height: state === "on" ? undefined : 0, border: state === "on" ? undefined : 0 }}><div ref={el} /></div>
    </>
  );
}
