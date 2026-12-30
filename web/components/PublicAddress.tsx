"use client";
// "Your address": a fixed public URL for the dashboard, from a custom domain (named Cloudflare
// Tunnel via a token) or Tailscale Funnel (no domain). Replaces the random quick-tunnel URL.
import { useEffect, useState } from "react";
import { ArrowSquareOut, Globe, Key, Lightning } from "@phosphor-icons/react";
import { api } from "./api";
import { BrandIcon, Chip, CopyChip, Bone, Tooltip, Tabs } from "./ui/kit";
import { toast } from "./ui/toast";
import { motion } from "./motion";

type Access = {
  cloudflare: { installed: boolean; active: boolean; domains: string[] };
  tailscale: { running: boolean; name: string | null; funnel: boolean };
};

export default function PublicAddress() {
  const [a, setA] = useState<Access | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<"domain" | "funnel">("domain");
  const [token, setToken] = useState("");
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api<Access>("/api/access").then((v) => { setA(v); setFailed(false); }).catch(() => setFailed(true));
  useEffect(() => { load(); }, []);

  const urls = [
    ...(a?.cloudflare.domains ?? []).map((d) => ({ url: `https://${d}`, via: "cloudflare" as const, live: !!a?.cloudflare.active })),
    ...(a?.tailscale.funnel && a.tailscale.name ? [{ url: `https://${a.tailscale.name}`, via: "tailscale" as const, live: true }] : []),
  ];

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await toast.promise(api("/api/access/cloudflare", { method: "POST", body: JSON.stringify({ token, domain }) }), {
      loading: "Installing the tunnel…",
      success: domain ? `Live at https://${domain}` : "Tunnel installed",
      error: (er) => (er as Error).message,
    }).then(() => { setToken(""); load(); }).catch(() => {});
    setBusy(false);
  };
  const funnel = async (on: boolean) => {
    setBusy(true);
    await toast.promise(api("/api/access/funnel", { method: "POST", body: JSON.stringify({ on }) }), {
      loading: on ? "Turning on Funnel…" : "Turning off Funnel…",
      success: on ? "Public at your Tailscale name" : "Funnel off",
      error: (er) => (er as Error).message,
    }).then(load).catch(() => {});
    setBusy(false);
  };

  return (
    <div className="card">
      <div className="card-head">
        <div className="card-title"><span className="ico-tile sm" style={{ ["--t" as string]: "var(--ss-accent)" }}><Globe size={14} weight="duotone" /></span> Your address</div>
        {a && <Chip className="end" tone={urls.some((u) => u.live) ? "ok" : "warn"} icon={<span className="dot" data-tone={urls.some((u) => u.live) ? "ok" : "warn"} />}>{urls.some((u) => u.live) ? "Fixed URL live" : "No fixed URL yet"}</Chip>}
      </div>

      {!a && (failed ? <p className="muted" role="status" style={{ marginTop: 0 }}>Couldn’t read your address. <button className="btn ghost" onClick={load}>Try again</button></p> : <Bone w="45%" h={22} />)}
      {a && urls.length > 0 && (
        <div className="stack" style={{ gap: 8, marginBottom: 14 }}>
          {urls.map((u) => (
            <div key={u.url} className="row-gap" style={{ flexWrap: "nowrap" }}>
              <BrandIcon name={u.via} size={16} mono={u.via === "tailscale"} />
              <a className="addr-link" href={u.url} target="_blank" rel="noopener">{u.url.replace("https://", "")} <ArrowSquareOut size={13} /></a>
              <CopyChip value={u.url} label="Copy" icon={<Key size={11} />} />
              {!u.live && <Tooltip label="The service isn't running right now"><Chip tone="warn">Offline</Chip></Tooltip>}
            </div>
          ))}
        </div>
      )}
      {a && urls.length === 0 && (
        <div className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
          A quick tunnel gives a new random URL on every restart. Pick one of these once and the address stays the same, even after reboots.
        </div>
      )}

      <Tabs size="sm" value={mode} onChange={setMode} items={[
        { id: "domain", label: "My own domain", icon: <BrandIcon name="cloudflare" size={12} /> },
        { id: "funnel", label: "Free, no domain", icon: <Lightning size={12} weight="bold" /> },
      ]} />

      <>
        {mode === "domain" ? (
          <motion.form key="d" onSubmit={connect} className="addr-form" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
            <ol className="addr-steps">
              <li>In Cloudflare Zero Trust, open <b>Networks → Tunnels</b> and create a tunnel. Your domain must use Cloudflare DNS.</li>
              <li>Under <b>Public hostname</b>, add e.g. <span className="mono">dash.yourdomain.com</span> → <span className="mono">http://localhost:8080</span>.</li>
              <li>Copy the token from the install command (the long value after <span className="mono">--token</span>) and paste it here.</li>
            </ol>
            <div className="grid g2" style={{ gap: 8 }}>
              <input className="input" placeholder="dash.yourdomain.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
              <input className="input" type="password" placeholder="Tunnel token" value={token} onChange={(e) => setToken(e.target.value)} required />
            </div>
            <div className="row-gap" style={{ justifyContent: "flex-end" }}>
              <span className="faint" style={{ fontSize: 12, marginRight: "auto" }}>Runs as a service, so it survives reboots. Tip: put Cloudflare Access in front for a second login.</span>
              <button className="btn primary" disabled={busy || token.length < 80}>Connect domain</button>
            </div>
          </motion.form>
        ) : (
          <motion.div key="f" className="addr-form" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
            <div className="muted" style={{ fontSize: 13 }}>
              Tailscale Funnel publishes the dashboard at your machine&apos;s permanent name
              {a?.tailscale.name ? <> (<span className="mono">{a.tailscale.name}</span>)</> : null}, with HTTPS, no domain or account at Cloudflare needed.
            </div>
            {!a?.tailscale.running ? (
              <div className="row-gap"><span className="faint" style={{ fontSize: 12.5 }}>Tailscale isn&apos;t running yet. Run</span><CopyChip value="./deploy/tunnel.sh funnel" /></div>
            ) : (
              <div className="row-gap">
                {a.tailscale.funnel
                  ? <button className="btn" disabled={busy} onClick={() => funnel(false)}>Turn off Funnel</button>
                  : <button className="btn primary" disabled={busy} onClick={() => funnel(true)}><Lightning size={14} weight="bold" /> Make it public</button>}
                <span className="faint" style={{ fontSize: 12 }}>If it&apos;s refused, enable Funnel once in your Tailscale admin console.</span>
              </div>
            )}
          </motion.div>
        )}
      </>
    </div>
  );
}
