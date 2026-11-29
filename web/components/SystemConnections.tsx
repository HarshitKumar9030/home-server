"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, Network, RefreshCw, Send } from "lucide-react";
import { api } from "./api";
import { Bone, Chip, CopyChip, dialog } from "./ui/kit";
import { toast } from "./ui/toast";

type Lan = { enabled: boolean; bind: string; addresses: string[] };

export function LocalAccess() {
  const [lan, setLan] = useState<Lan>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api<Lan>("/api/system/local-access").then((value) => { setLan(value); setError(""); })
      .catch((error: Error) => setError(error.message));
  }, []);

  useEffect(load, [load]);

  const change = async () => {
    if (!lan || busy) return;
    const enabled = !lan.enabled;
    if (!await dialog.confirm({
      title: enabled ? "Enable local network access?" : "Disable local network access?",
      body: enabled
        ? "The dashboard will restart and listen on all IPv4 interfaces. Direct LAN access uses plain HTTP. Enable it only on a trusted network."
        : "The dashboard will restart and LAN connections will close. Use a configured tunnel or access it from the server.",
      confirm: enabled ? "Enable and restart" : "Disable and restart",
      icon: <Network size={18} />,
    })) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ bind: string; restarting: boolean }>("/api/system/local-access", {
        method: "POST", body: JSON.stringify({ enabled }),
      });
      setLan({ ...lan, enabled, bind: result.bind });
      toast.success(result.restarting ? "Restart scheduled" : "Local network access updated");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="local-network-title">
      <div className="card-head">
        <h2 className="card-title" id="local-network-title"><Network size={14} /> Local network access</h2>
        {lan && <Chip className="end" tone={lan.enabled ? "ok" : undefined}>{lan.enabled ? "Enabled" : "Disabled"}</Chip>}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!lan && (error ? <button className="btn" onClick={load}>Retry</button> : <Bone w="35%" />)}
      {lan && <>
        <p className="muted">Listening on <span className="mono">{lan.bind}</span>. HTTPS tunnel access uses the same port.</p>
        {lan.enabled && <div className="row-gap">
          {lan.addresses.map((address) => <CopyChip key={address} value={address} />)}
          {!lan.addresses.length && <span className="faint">No private IPv4 address detected.</span>}
        </div>}
        <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={change}>
          {busy ? "Applying…" : lan.enabled ? "Disable LAN access" : "Enable LAN access"}
        </button>
      </>}
    </section>
  );
}

type Draft = { id: string; to: string; subject: string; body: string; sender?: string; uncertain: boolean };
type Outbox = { configured: boolean; drafts: Draft[] };

export function GmailOutbox() {
  const [outbox, setOutbox] = useState<Outbox>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api<Outbox>("/api/gmail/drafts").then((value) => { setOutbox(value); setError(""); })
      .catch((error: Error) => setError(error.message));
  }, []);

  useEffect(load, [load]);

  const act = async (draft: Draft, send: boolean) => {
    const confirmed = await dialog.confirm(send
      ? { title: "Send this email?", body: <><strong>{draft.subject}</strong><div>To {draft.to}</div><p className="app-review-body gmail-confirm-body">{draft.body}</p></>, confirm: "Send email", icon: <Send size={18} /> }
      : { title: "Remove this draft?", body: draft.subject, confirm: "Remove draft", danger: true });
    if (!confirmed) return;
    setBusy(draft.id);
    try {
      await api(`/api/gmail/drafts/${draft.id}`, { method: send ? "POST" : "DELETE" });
      setOutbox((current) => current && ({ ...current, drafts: current.drafts.filter((item) => item.id !== draft.id) }));
      toast.success(send ? "Email sent" : "Draft removed");
    } catch (error) {
      toast.error((error as Error).message);
      load();
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="card" aria-labelledby="gmail-title">
      <div className="card-head">
        <h2 className="card-title" id="gmail-title"><Mail size={14} /> Gmail outbox</h2>
        <button className="btn ghost icon end" type="button" aria-label="Refresh Gmail drafts" onClick={load} disabled={!!busy}><RefreshCw size={14} /></button>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!outbox && !error && <Bone w="40%" />}
      {outbox && <>
        {!outbox.configured
          ? <p className="muted">Add Gmail OAuth credentials to <code>server/.env</code> and restart Home Server. <a href="https://github.com/HarshitKumar9030/home-server#gmail-for-the-assistant" target="_blank" rel="noreferrer">Setup guide</a></p>
          : <p className="muted">Ask the assistant or an agent to draft a Gmail message. Review it here to send.</p>}
        {outbox.configured && !outbox.drafts.length && <p className="faint">No drafts waiting.</p>}
        {outbox.drafts.map((draft) => (
          <details className="app-review" key={draft.id}>
            <summary><strong>{draft.subject}</strong><span className="muted">To {draft.to}</span></summary>
            {draft.sender && <div className="muted">From {draft.sender}</div>}
            <p className="app-review-body">{draft.body}</p>
            {draft.uncertain && <p className="err">Delivery is unconfirmed. Check Gmail Sent before creating a replacement.</p>}
            <div className="row-gap">
              <button className="btn primary" disabled={!outbox.configured || !!busy || draft.uncertain} onClick={() => act(draft, true)}>
                <Send size={14} /> {busy === draft.id ? "Working…" : "Send email"}
              </button>
              <button className="btn ghost" disabled={!!busy} onClick={() => act(draft, false)}>Remove draft</button>
            </div>
          </details>
        ))}
      </>}
    </section>
  );
}
