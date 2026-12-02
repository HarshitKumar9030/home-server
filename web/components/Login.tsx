"use client";
import { useState } from "react";
import { api } from "./api";
import { motion, ARRIVE, FAST } from "./motion";
import { ServerIllo } from "./Illustrations";
import { PasswordInput } from "./ui/password-input";

export default function Login({ onDone }: { onDone: () => void }) {
  const [reset, setReset] = useState(false);
  const [next, setNext] = useState("");
  const [notice, setNotice] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      if (reset) {
        await api("/api/password/reset", { method: "POST", body: JSON.stringify({ vnc: pw, new: next }) });
        setReset(false); setPw(""); setNext("");
        setNotice("Password reset. Sign in with your new password.");
      } else {
        await api("/api/login", { method: "POST", body: JSON.stringify({ password: pw }) });
        onDone();
      }
    } catch (error) { setErr(reset ? (error as Error).message : "That password didn't work."); }
    finally { setBusy(false); }
  };

  return (
    <div className="login">
      <motion.form className="login-card" onSubmit={submit} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: FAST, ease: ARRIVE }}>
        <ServerIllo />
        <div className="wordmark" style={{ padding: 0 }}>Home Server</div>
        <div>
          <div className="login-title">{reset ? "Reset dashboard password" : "Sign in to your server"}</div>
          <div className="muted" style={{ marginTop: 2 }}>{reset ? "Use your VNC desktop password from a direct LAN connection." : "Enter the dashboard password you set during install."}</div>
        </div>
        <PasswordInput autoFocus placeholder={reset ? "VNC password" : "Password"} value={pw} onChange={setPw} strength={false} className="max-w-none" />
        {reset && <PasswordInput placeholder="New dashboard password" autoComplete="new-password" value={next} onChange={setNext} className="max-w-none" />}
        {notice && <div className="muted" role="status">{notice}</div>}
        {err && <motion.div className="err" initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: [6, -4, 2, 0] }} transition={{ duration: 0.35 }}>{err}</motion.div>}
        <button className="btn primary" style={{ height: 36 }} disabled={busy || !pw || (reset && next.length < 10)}>
          {busy ? "Working…" : reset ? "Reset password" : "Continue"}
        </button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => {
          setReset(!reset); setPw(""); setNext(""); setErr(""); setNotice("");
        }}>{reset ? "Back to sign in" : "Forgot password?"}</button>
        <div className="faint" style={{ fontSize: 12, textAlign: "center", marginTop: 8 }}>Powered by <a href="https://folioo.tech" target="_blank" rel="noopener">Folioo</a> · Made by <a href="https://harshit.page" target="_blank" rel="noopener">Harshit</a></div>
      </motion.form>
    </div>
  );
}
