"use client";
import { useEffect, useState } from "react";
import { Bot, KeyRound, MonitorSmartphone, Package, Power, RotateCcw } from "lucide-react";
import { api } from "./api";

export default function System() {
  const [u, setU] = useState<{ count: number; packages: string[]; reboot_required: boolean } | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { api<typeof u>("/api/updates").then(setU).catch(() => {}); }, []);

  const power = async (a: "reboot" | "shutdown") => {
    if (!confirm(a === "reboot" ? "Reboot the server now? The dashboard will be back in about a minute." : "Shut the server down? You'll need physical access to turn it back on.")) return;
    try { await api(`/api/power/${a}`, { method: "POST" }); setMsg(a === "reboot" ? "Rebooting…" : "Shutting down…"); }
    catch (e) { setMsg((e as Error).message); }
  };

  const spawnUpgrade = async () => {
    await api("/api/agents", { method: "POST", body: JSON.stringify({ name: "System upgrade", goal: "Run a full apt update and upgrade non-interactively with sudo, then autoremove. Report what changed and whether a reboot is required. Do not reboot." }) });
    setMsg("Started an agent to upgrade the system. Watch it in Agents.");
  };

  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <div className="card">
        <div className="card-head"><div className="card-title"><Package size={14} /> Software updates</div>
          {u?.reboot_required && <span className="badge end" data-tone="warn">Reboot required</span>}</div>
        <div className="big">{u?.count ?? "…"}<small>packages can be upgraded</small></div>
        {u && u.count > 0 && <div className="sub" style={{ marginTop: 8, lineHeight: 1.6 }}>{u.packages.slice(0, 24).join(", ")}{u.count > 24 ? `, and ${u.count - 24} more` : ""}</div>}
        <div className="row-gap" style={{ marginTop: 14 }}>
          <button className="btn primary" onClick={spawnUpgrade} disabled={!u?.count}><Bot size={14} /> Upgrade with an agent</button>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title"><MonitorSmartphone size={14} /> Connect from anywhere</div></div>
        <div className="grid g2">
          <div><div className="strong">SSH</div><div className="mono faint" style={{ marginTop: 4 }}>tailscale ssh {"<user>"}@{"<host>"}</div></div>
          <div><div className="strong">Remote Desktop (RDP)</div><div className="faint" style={{ marginTop: 4 }}>Microsoft Remote Desktop to your Tailscale IP, port 3389 (xrdp, XFCE)</div></div>
          <div><div className="strong">Files (SMB)</div><div className="faint" style={{ marginTop: 4 }}>Mount the NAS share over Tailscale exactly as on your LAN</div></div>
          <div><div className="strong">Browser</div><div className="faint" style={{ marginTop: 4 }}>Terminal and Desktop tabs work through the Cloudflare URL too</div></div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title"><KeyRound size={14} /> Access</div></div>
        <div className="faint">Change the dashboard password in <span className="mono">server/.env</span> (HS_PASSWORD), then restart the home-server service. Put Cloudflare Access in front of a public URL for a second factor.</div>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title"><Power size={14} /> Power</div></div>
        <div className="row-gap">
          <button className="btn" onClick={() => power("reboot")}><RotateCcw size={14} /> Reboot</button>
          <button className="btn danger" onClick={() => power("shutdown")}><Power size={14} /> Shut down</button>
          {msg && <span className="faint">{msg}</span>}
        </div>
      </div>
    </div>
  );
}
