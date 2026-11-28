"use client";
import { useState } from "react";
import { api } from "./api";

export default function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await api("/api/login", { method: "POST", body: JSON.stringify({ password: pw }) }); onDone(); }
    catch { setErr("That password didn't work."); }
    finally { setBusy(false); }
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand-mark" style={{ width: 36, height: 36, borderRadius: 10 }}><span /></div>
        <div>
          <h1>Sign in to your server</h1>
          <div className="muted">Folioo keeps your home server one tab away.</div>
        </div>
        <input className="input" type="password" autoFocus placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <div className="err">{err}</div>}
        <button className="btn primary" style={{ height: 38, justifyContent: "center" }} disabled={busy || !pw}>
          {busy ? "Signing in…" : "Continue"}
        </button>
        <div className="faint" style={{ fontSize: 12, textAlign: "center", marginTop: 8 }}>Powered by Folioo</div>
      </form>
    </div>
  );
}
