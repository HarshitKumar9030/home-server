"use client";
import { useEffect, useRef } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { wsUrl } from "./api";

export default function Terminal() {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = new XTerm({
      cursorBlink: true, fontSize: 13, fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
      theme: { background: "#07080a", foreground: "#e8eaed", cursor: "#4f8cff", selectionBackground: "#4f8cff44" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el.current!);
    fit.fit();

    const ws = new WebSocket(wsUrl("/ws/terminal"));
    ws.binaryType = "arraybuffer";
    const resize = () => { fit.fit(); if (ws.readyState === 1) ws.send(JSON.stringify({ resize: [term.cols, term.rows] })); };
    ws.onopen = () => { resize(); term.focus(); };
    ws.onmessage = (e) => term.write(typeof e.data === "string" ? e.data : new Uint8Array(e.data));
    ws.onclose = () => term.write("\r\n\x1b[90m[session closed]\x1b[0m\r\n");
    const sub = term.onData((d) => ws.readyState === 1 && ws.send(d));
    const ro = new ResizeObserver(resize);
    ro.observe(el.current!);

    return () => { ro.disconnect(); sub.dispose(); ws.close(); term.dispose(); };
  }, []);

  return <div className="term-wrap"><div ref={el} style={{ height: "100%" }} /></div>;
}
