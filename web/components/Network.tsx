"use client";
import { useEffect, useState } from "react";
import { Cable, Globe, Laptop, Radio, Router, Smartphone, Monitor, Server, Wifi, WifiOff, Hash, Fingerprint, SquareTerminal } from "lucide-react";
import { api } from "./api";
import { Ring } from "./Chart";
import { BrandIcon, CardSkeleton, Chip, CopyChip, RowsSkeleton, Tooltip } from "./ui/kit";
import { Item, item, Stagger } from "./motion";
import PublicAddress from "./PublicAddress";

type N = {
  interfaces: { name: string; state: string; mac: string; addrs: string[] | null }[];
  wifi: { ssid: string; signal: number | null; rate: string } | null;
  tailscale: { state: string; ip: string; dns: string; peers: { name: string; online: boolean; os: string; ip: string }[] | null } | null;
  cloudflared: boolean;
  public_ip: string | null;
  listening: { addr: string; proc: string | null }[];
};

const osIcon = (os: string) => /ios|android/i.test(os) ? <Smartphone size={14} /> : /windows|macos|darwin/i.test(os) ? <Laptop size={14} /> : /linux/i.test(os) ? <Server size={14} /> : <Monitor size={14} />;
const ifaceIcon = (n: string) => n.startsWith("wl") ? <Wifi size={14} /> : n.startsWith("tailscale") ? <BrandIcon name="tailscale" size={14} mono /> : n.startsWith("docker") || n.startsWith("br-") || n.startsWith("veth") ? <BrandIcon name="docker" size={14} mono /> : <Cable size={14} />;

function Empty({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }) {
  return <div className="empty-block"><span className="ico">{icon}</span><span className="strong">{title}</span>{children && <span style={{ fontSize: 12.5, maxWidth: 360 }}>{children}</span>}</div>;
}

export default function Network() {
  const [n, setN] = useState<N | null>(null);
  useEffect(() => { const l = () => api<N>("/api/network").then(setN).catch(() => {}); l(); const t = setInterval(l, 10000); return () => clearInterval(t); }, []);
  if (!n) return (
    <div className="stack">
      <div className="grid g3"><CardSkeleton /><CardSkeleton /><CardSkeleton /></div>
      <div className="grid g2"><CardSkeleton lines={3} big={false} /><CardSkeleton lines={3} big={false} /></div>
      <RowsSkeleton rows={4} cols={2} />
    </div>
  );
  const ts = n.tailscale;
  const signal = n.wifi?.signal ?? 0;

  return (
    <Stagger className="stack">
      <Item variants={item}><PublicAddress /></Item>
      <Item variants={item} className="grid g3">
        <div className="card">
          <div className="card-head"><div className="card-title"><Wifi size={14} /> Wi-Fi</div>
            {n.wifi && <Chip className="end" tone={signal < 40 ? "warn" : "ok"} icon={<Radio size={12} />}>{signal < 40 ? "Weak" : signal < 70 ? "Good" : "Strong"}</Chip>}</div>
          {n.wifi ? (
            <div className="row-gap" style={{ gap: 14, flexWrap: "nowrap" }}>
              <Ring value={signal} size={52} tone={signal < 40 ? "var(--ss-warning)" : "var(--ss-success)"} />
              <div style={{ minWidth: 0 }}>
                <div className="big">{signal}<small>% signal</small></div>
                <div className="chips" style={{ marginTop: 8 }}><Chip icon={<Router size={12} />}>{n.wifi.ssid}</Chip><Chip icon={<Hash size={12} />}>{n.wifi.rate}</Chip></div>
              </div>
            </div>
          ) : <Empty icon={<WifiOff size={18} />} title="No Wi-Fi link">Wired, or NetworkManager isn&apos;t running.</Empty>}
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title"><BrandIcon name="tailscale" size={14} mono /> Tailscale</div>
            <Chip className="end" tone={ts?.state === "Running" ? "ok" : "warn"} icon={<span className="dot" data-tone={ts?.state === "Running" ? "ok" : "warn"} />}>{ts ? ts.state : "Not installed"}</Chip></div>
          {ts ? <>
            <div className="big" style={{ fontSize: 20 }}>{ts.ip}</div>
            <div className="chips" style={{ marginTop: 8 }}><CopyChip value={ts.ip} icon={<Hash size={12} />} /><CopyChip value={ts.dns?.replace(/\.$/, "")} icon={<Globe size={12} />} /></div>
          </> : (
            <div className="stack" style={{ gap: 8 }}>
              <div className="muted" style={{ fontSize: 13 }}>Private access to SSH, RDP and the dashboard from your own devices.</div>
              <div><CopyChip value="./deploy/tunnel.sh tailscale" icon={<SquareTerminal size={12} />} /></div>
            </div>
          )}
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title"><BrandIcon name="cloudflare" size={14} /> Cloudflare Tunnel</div>
            <Chip className="end" tone={n.cloudflared ? "ok" : undefined} icon={<span className="dot" data-tone={n.cloudflared ? "ok" : undefined} />}>{n.cloudflared ? "Connected" : "Off"}</Chip></div>
          <div className="big" style={{ fontSize: 20 }}>{n.public_ip ?? "Unknown"}</div>
          <div className="chips" style={{ marginTop: 8 }}>
            <Tooltip label="Your ISP shares this address between customers, so nothing can connect in. Tunnels connect out instead."><Chip tone="warn" icon={<Globe size={12} />}>CGNAT</Chip></Tooltip>
            <Chip icon={<Radio size={12} />}>No inbound ports</Chip>
          </div>
        </div>
      </Item>

      <Item variants={item} className="grid g2">
        <div className="card">
          <div className="card-head"><div className="card-title"><Cable size={14} /> Interfaces</div><span className="end faint" style={{ fontSize: 12 }}>{n.interfaces.length}</span></div>
          {n.interfaces.length === 0 ? <Empty icon={<Cable size={18} />} title="No interfaces reported">The <span className="mono">ip</span> command isn&apos;t available on this machine.</Empty>
            : n.interfaces.map((i) => (
              <div key={i.name} className="list-row" style={{ padding: "9px 4px", alignItems: "center" }}>
                <span className="chip-icon" style={{ width: 28, height: 28, borderRadius: 8, background: "var(--ss-ink-2)" }}>{ifaceIcon(i.name)}</span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row-gap"><span className="strong">{i.name}</span><span className="dot" data-tone={i.state === "UP" ? "ok" : undefined} /></div>
                  <div className="chips" style={{ marginTop: 4 }}>
                    {(i.addrs ?? []).filter((a) => !a.includes(":")).map((a) => <CopyChip key={a} value={a.split("/")[0]} label={a} icon={<Hash size={11} />} />)}
                    {i.mac && <Tooltip label="Hardware (MAC) address"><Chip mono icon={<Fingerprint size={11} />}>{i.mac}</Chip></Tooltip>}
                  </div>
                </div>
              </div>
            ))}
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title"><Laptop size={14} /> Your devices</div>{ts?.peers && <span className="end faint" style={{ fontSize: 12 }}>{ts.peers.filter((p) => p.online).length} online</span>}</div>
          {ts?.peers?.length ? ts.peers.map((p) => (
            <div key={p.ip} className="list-row" style={{ padding: "9px 4px" }}>
              <span className="chip-icon" style={{ width: 28, height: 28, borderRadius: 8, background: "var(--ss-ink-2)" }}>{osIcon(p.os)}</span>
              <div style={{ minWidth: 0, flex: 1 }}><div className="strong">{p.name}</div><div className="faint" style={{ fontSize: 12 }}>{p.os}</div></div>
              <span className="dot" data-tone={p.online ? "ok" : undefined} />
              <CopyChip value={p.ip} icon={<Hash size={11} />} />
            </div>
          )) : <Empty icon={<Laptop size={18} />} title="No devices yet">Phones and laptops on your tailnet show up here once Tailscale is running.</Empty>}
        </div>
      </Item>

      <Item variants={item} className="card card-flush">
        <div className="card-head" style={{ paddingBottom: 12 }}><div className="card-title"><Radio size={14} /> Listening ports</div>
          <Tooltip label="Nothing here is reachable from the internet; only your LAN and tunnels can connect."><Chip className="end" icon={<Globe size={12} />}>LAN and tunnels only</Chip></Tooltip></div>
        {n.listening.length === 0 ? <Empty icon={<Radio size={18} />} title="Nothing listening">Or the <span className="mono">ss</span> command isn&apos;t available here.</Empty> : (
          <table>
            <thead><tr><th>Address</th><th>Process</th></tr></thead>
            <tbody>{n.listening.map((l, i) => <tr key={i}><td><Chip mono icon={<Hash size={11} />}>{l.addr}</Chip></td><td className="strong">{l.proc ?? ""}</td></tr>)}</tbody>
          </table>
        )}
      </Item>
    </Stagger>
  );
}
