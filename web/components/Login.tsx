"use client";
import { useState } from "react";
import { api } from "./api";
import { motion, ARRIVE } from "./motion";
import { ServerIllo } from "./Illustrations";
import { PasswordInput } from "./ui/password-input";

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
      <motion.form className="login-card" onSubmit={submit} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: ARRIVE }}>
        <ServerIllo />
        <div className="wordmark" style={{ padding: 0 }}>Home Server</div>
        <div>
          <div className="login-title">Sign in to your server</div>
          <div className="muted" style={{ marginTop: 2 }}>Enter the dashboard password you set during install.</div>
        </div>
        <PasswordInput autoFocus placeholder="Password" value={pw} onChange={setPw} strength={false} className="max-w-none" />
        {err && <motion.div className="err" initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: [6, -4, 2, 0] }} transition={{ duration: 0.35 }}>{err}</motion.div>}
        <button className="btn primary" style={{ height: 36 }} disabled={busy || !pw}>
          {busy ? "Signing in…" : "Continue"}
        </button>
        <div className="faint" style={{ fontSize: 12, textAlign: "center", marginTop: 8 }}>Powered by <a href="https://folioo.tech" target="_blank" rel="noopener">Folioo</a> · Made by <a href="https://harshit.page" target="_blank" rel="noopener">Harshit</a></div>
      </motion.form>
    </div>
  );
}
