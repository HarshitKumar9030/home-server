"use client";
import { useEffect, useState } from "react";
import { Cable, Cloud, Globe, Laptop, Radio, Shield, Wifi } from "lucide-react";
import { api } from "./api";
import { Ring } from "./Chart";

type N = {
  interfaces: { name: string; state: string; mac: string; addrs: string[] | null }[];
  wifi: { ssid: string; signal: number | null; rate: string } | null;
  tailscale: { state: string; ip: string; dns: string; peers: { name: string; online: boolean; os: string; ip: string }[] | null } | null;
  cloudflared: boolean;
  public_ip: string | null;
  listening: { addr: string; proc: string | null }[];
};

export default function Network() {
  const [n, setN] = useState<N | null>(null);
  useEffect(() => { const l = () => api<N>("/api/network").then(setN).catch(() => {}); l(); const t = setInterval(l, 10000); return () => clearInterval(t); }, []);
  if (!n) return <div className="faint">Reading network…</div>;
  const ts = n.tailscale;

  return (
    <div className="stack">
      <div className="grid g3">
        <div className="card">
          <div className="card-head"><div className="card-title"><Wifi size={14} /> Wi-Fi</div></div>
          {n.wifi ? (
            <div className="row-gap" style={{ gap: 14, flexWrap: "nowrap" }}>
              <Ring value={n.wifi.signal ?? 0} size={52} tone={(n.wifi.signal ?? 0) < 40 ? "var(--ss-warning)" : "var(--ss-success)"} />
              <div><div className="big">{n.wifi.signal ?? "?"}<small>% signal</small></div><div className="sub">{n.wifi.ssid} · {n.wifi.rate}</div></div>
            </div>
          ) : <div className="faint">Not on Wi-Fi (or NetworkManager is off).</div>}
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title"><Shield size={14} /> Tailscale</div>
            <span className="badge end" data-tone={ts?.state === "Running" ? "ok" : "warn"}>{ts ? ts.state : "Not installed"}</span></div>
          {ts ? <>
            <div className="big" style={{ fontSize: 20 }}>{ts.ip}</div>
            <div className="sub mono">{ts.dns?.replace(/\.$/, "")}</div>
          </> : <div className="faint">Run <span className="mono">./deploy/tunnel.sh tailscale</span> for SSH and RDP from anywhere.</div>}
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title"><Cloud size={14} /> Cloudflare Tunnel</div>
            <span className="badge end" data-tone={n.cloudflared ? "ok" : undefined}>{n.cloudflared ? "Connected" : "Off"}</span></div>
          <div className="big" style={{ fontSize: 20 }}>{n.public_ip ?? "unknown"}</div>
          <div className="sub">Public IP, shared by your ISP (CGNAT), so no inbound ports</div>
        </div>
      </div>

      <div className="grid g2">
        <div className="card">
          <div className="card-head"><div className="card-title"><Cable size={14} /> Interfaces</div></div>
          {n.interfaces.map((i) => (
            <div key={i.name} className="list-row" style={{ padding: "8px 0" }}>
              <span className="dot" data-tone={i.state === "UP" ? "ok" : undefined} />
              <span className="strong" style={{ width: 110 }}>{i.name}</span>
              <span className="mono faint" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{i.addrs?.filter((a) => !a.includes(":")).join(", ") || i.state.toLowerCase()}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title"><Laptop size={14} /> Your devices</div></div>
          {ts?.peers?.length ? ts.peers.map((p) => (
            <div key={p.ip} className="list-row" style={{ padding: "8px 0" }}>
              <span className="dot" data-tone={p.online ? "ok" : undefined} />
              <span className="strong">{p.name}</span>
              <span className="faint">{p.os}</span>
              <span className="mono faint" style={{ marginLeft: "auto" }}>{p.ip}</span>
            </div>
          )) : <div className="faint">Devices on your tailnet show up here.</div>}
        </div>
      </div>

      <div className="card card-flush">
        <div className="card-head" style={{ paddingBottom: 12 }}><div className="card-title"><Radio size={14} /> Listening ports</div><span className="faint end" style={{ fontSize: 12 }}><Globe size={12} /> reachable only on your LAN or tunnels</span></div>
        <table>
          <thead><tr><th>Address</th><th>Process</th></tr></thead>
          <tbody>{n.listening.map((l, i) => <tr key={i}><td className="mono">{l.addr}</td><td className="muted">{l.proc ?? ""}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
