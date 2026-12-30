"use client";
import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { RotateCw } from "lucide-react";
import { wsUrl } from "./api";

export default function Terminal() {
  const el = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"connecting" | "on" | "closed">("connecting");
  const [session, setSession] = useState(0);

  useEffect(() => {
    let live = true;
    setState("connecting");
    const term = new XTerm({
      cursorBlink: true, fontSize: 13, fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
      theme: { background: "#0b0b0d", foreground: "#e8eaed", cursor: "#e8eaed", selectionBackground: "#ffffff33" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el.current!);
    fit.fit();

    const ws = new WebSocket(wsUrl("/ws/terminal"));
    ws.binaryType = "arraybuffer";
    const resize = () => { fit.fit(); if (ws.readyState === 1) ws.send(JSON.stringify({ resize: [term.cols, term.rows] })); };
    ws.onopen = () => { setState("on"); resize(); term.focus(); };
    ws.onmessage = (e) => term.write(typeof e.data === "string" ? e.data : new Uint8Array(e.data));
    ws.onclose = () => { if (!live) return; setState("closed"); term.write("\r\n\x1b[90m[session closed]\x1b[0m\r\n"); };
    const sub = term.onData((d) => ws.readyState === 1 && ws.send(d));
    const ro = new ResizeObserver(resize);
    ro.observe(el.current!);

    return () => { live = false; ro.disconnect(); sub.dispose(); ws.close(); term.dispose(); };
  }, [session]);

  return (
    <>
      <div className="link-bar" role="status">
        <span className="dot" data-tone={state === "on" ? "ok" : state === "closed" ? "bad" : undefined} />
        {state === "on" ? "Connected. Closing this page ends the session." : state === "closed" ? "The session ended." : "Connecting…"}
        {state === "closed" && <div className="end"><button className="btn" onClick={() => setSession((n) => n + 1)}><RotateCw size={14} /> New session</button></div>}
      </div>
      <div className="term-wrap"><div ref={el} style={{ height: "100%" }} /></div>
    </>
  );
}
