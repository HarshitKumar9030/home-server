"use client";
// The assistant: a streaming Gemini chat that acts on the server, plus a web search agent.
// Hold send to think harder (Quick, Think, Think deeply map to Gemini thinking levels).
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Globe, Workflow } from "lucide-react";
import { api } from "./api";
import { ToolStep, type Step } from "./Steps";
import { motion, AnimatePresence, ARRIVE } from "./motion";
import { ChatIllo } from "./Illustrations";
import { PromptBox, type PromptEffort } from "./ui/prompt-box";
import { ModelPicker, type PickerModel } from "./ui/model-picker";
import { AiStatus } from "./ui/ai-status";
import { WebSearch, WebSearchAnswer, WebSearchCitation, type WebSource } from "./ui/web-search";
import { toast } from "./ui/toast";
import { BrandIcon, providerBrand } from "./ui/kit";
import { Cpu } from "@phosphor-icons/react";
import ShatterText from "./ui/shatter-text";
import { useReducedMotion } from "motion/react";

const HERO_PHRASES = ["What should your server do?", "Spin up a Minecraft world?", "Back up your photos tonight?", "Free up some disk space?", "Check why it's running hot?"];

/** The empty-state heading: phrases shatter into the next one. Redrawn on theme change so the ink matches. */
function HeroText() {
  const reduced = useReducedMotion();
  const [key, setKey] = useState("");
  useEffect(() => {
    const read = () => setKey(`${document.documentElement.dataset.theme}-${document.documentElement.dataset.accent ?? ""}`);
    read();
    const m = new MutationObserver(read);
    m.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent"] });
    return () => m.disconnect();
  }, []);
  if (reduced || !key) return <div className="empty-title">{HERO_PHRASES[0]}</div>;
  return (
    <ShatterText key={key} phrases={HERO_PHRASES} className="hero-shatter" fontSize={24} fontWeight={600}
      particleCount={5000} displayDuration={3.2} shimmerWidth={90} scatterRadius={[12, 34]} />
  );
}

type AiTurn = { role: "ai"; id: number; status: string; detail?: string; steps: Step[]; text: string; error?: string; started: number; elapsed?: number };
type SearchTurn = { role: "search"; id: number; query: string; status: "searching" | "done"; sources: WebSource[]; answer: string; error?: string };
type Turn = { role: "user"; id: number; text: string; web?: boolean } | AiTurn | SearchTurn;

const EFFORTS: PromptEffort[] = [
  { id: "quick", label: "Quick" },
  { id: "think", label: "Think", color: "#F5A524" },
  { id: "deep", label: "Think deeply", color: "#F2552C" },
];
const PLACEHOLDERS = ["Ask your server anything", "Why is the fan so loud?", "Install Jellyfin and point it at my Media folder", "Back up /srv/nas/Photos every night", "What's eating my disk?"];
const SEARCH_PLACEHOLDERS = ["Search the web", "Best Minecraft server settings for 4 GB RAM", "Is my kernel version affected by the latest CVE?"];
const SUGGESTIONS = ["Why is my server slow right now?", "Install Docker and run Jellyfin", "Set up nightly backups of /srv/nas", "Check disk health and clean up old logs"];

const iconFor = (hint: string) => {
  const b = providerBrand(hint);
  return b ? <BrandIcon name={b} size={14} /> : <Cpu size={14} weight="duotone" />;
};

function detailFor(step: Step) {
  const a = (step.args ?? {}) as Record<string, unknown>;
  return String(a.query ?? a.command ?? a.path ?? a.label ?? a.name ?? "").slice(0, 80) || undefined;
}

/** Light markdown: code blocks, lists, bold and inline code. */
function Markdown({ text }: { text: string }) {
  const blocks = text.split(/```/);
  return (
    <>
      {blocks.map((b, i) => i % 2 === 1
        ? <pre key={i} className="md-pre">{b.replace(/^[a-z]*\n/, "")}</pre>
        : b.split(/\n{2,}/).filter((p) => p.trim()).map((p, j) => {
            const lines = p.split("\n");
            if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l))) {
              return <ul key={`${i}-${j}`} className="md-ul">{lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ""))}</li>)}</ul>;
            }
            return <p key={`${i}-${j}`} className="md-p">{inline(p)}</p>;
          }))}
    </>
  );
}
function inline(s: string): ReactNode[] {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") ? <code key={i} className="md-code">{part.slice(1, -1)}</code>
    : part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong>
    : <Fragment key={i}>{part}</Fragment>);
}

/** A grounded answer with [[1,2]] markers turned into citation chips. */
function Answer({ text, sources }: { text: string; sources: WebSource[] }) {
  const cite = (s: string, key: string): ReactNode[] => s.split(/(\[\[[\d,]+\]\])/).map((part, i) => {
    const m = /^\[\[([\d,]+)\]\]$/.exec(part);
    if (!m) return [part.replace(/\*\*/g, "")];
    return m[1].split(",").map(Number).filter((n) => sources[n - 1]).map((n) =>
      <WebSearchCitation key={`${key}-${i}-${n}`} source={sources[n - 1]} index={n} />);
  }).flat();
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim());
  return (
    <WebSearchAnswer>
      {paragraphs.map((p, i) => {
        const lines = p.split("\n");
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l))) {
          return <ul key={i}>{lines.map((l, k) => <li key={k}>{cite(l.replace(/^\s*([-*]|\d+\.)\s+/, ""), `${i}-${k}`)}</li>)}</ul>;
        }
        return <p key={i}>{cite(p, `${i}`)}</p>;
      })}
    </WebSearchAnswer>
  );
}

export default function Assistant({ onAgents }: { onAgents: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<unknown[]>([]);
  const [busy, setBusy] = useState(false);
  const [web, setWeb] = useState(false);
  const [models, setModels] = useState<PickerModel[]>([]);
  const [model, setModel] = useState<string>("");
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    let saved = "";
    try { saved = localStorage.getItem("hs-model") ?? ""; } catch {}
    api<{ default: string; models: { id: string; name: string; description?: string; provider?: string; kind?: string }[] }>("/api/ai/models").then((r) => {
      setModels(r.models.map((m) => ({ id: m.id, name: m.name || m.id, provider: m.provider, description: m.description?.split(". ")[0], icon: iconFor(`${m.kind ?? ""} ${m.provider ?? ""} ${m.id} ${m.description ?? ""}`) })));
      setModel(r.models.some((m) => m.id === saved) ? saved : r.default);
    }).catch(() => {});
  }, []);
  useEffect(() => { try { if (model) localStorage.setItem("hs-model", model); } catch {} }, [model]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns]);

  const patch = <T extends Turn>(id: number, f: (t: T) => T) => setTurns((v) => v.map((t) => (t.id === id ? f(t as T) : t)));

  const search = async (query: string) => {
    const uid = ++seq.current, id = ++seq.current;
    setTurns((v) => [...v, { role: "user", id: uid, text: query, web: true }, { role: "search", id, query, status: "searching", sources: [], answer: "" }]);
    setBusy(true);
    try {
      const r = await api<{ answer: string; sources: WebSource[] }>("/api/ai/search", { method: "POST", body: JSON.stringify({ query, model }) });
      patch<SearchTurn>(id, (t) => ({ ...t, status: "done", sources: r.sources, answer: r.answer }));
    } catch (e) {
      patch<SearchTurn>(id, (t) => ({ ...t, status: "done", error: (e as Error).message }));
    } finally { setBusy(false); }
  };

  const chat = async (message: string, effort: PromptEffort) => {
    const uid = ++seq.current, id = ++seq.current;
    setTurns((v) => [...v, { role: "user", id: uid, text: message }, { role: "ai", id, status: "thinking", steps: [], text: "", started: Date.now() }]);
    setBusy(true);
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const res = await fetch("/api/ai/stream", {
        method: "POST", signal: ctl.signal, credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, history, model, effort: effort.id }),
      });
      if (!res.ok || !res.body) throw new Error((await res.text()) || res.statusText);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let cut;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, cut); buf = buf.slice(cut + 2);
          const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
          if (!data) continue;
          const ev = JSON.parse(data);
          if (ev.type === "step") {
            const st: Step = ev.step;
            if (st.kind === "status") patch<AiTurn>(id, (t) => ({ ...t, status: st.text ?? "thinking", detail: detailFor(st) }));
            else if (st.kind === "tool") patch<AiTurn>(id, (t) => ({ ...t, steps: [...t.steps, st] }));
          } else if (ev.type === "done") {
            setHistory(ev.history);
            patch<AiTurn>(id, (t) => ({ ...t, status: "done", detail: undefined, text: ev.reply, elapsed: Math.round((Date.now() - t.started) / 1000) }));
          } else if (ev.type === "error") {
            patch<AiTurn>(id, (t) => ({ ...t, status: "error", detail: undefined, error: ev.message, elapsed: Math.round((Date.now() - t.started) / 1000) }));
          }
        }
      }
    } catch (e) {
      const stopped = (e as Error).name === "AbortError";
      patch<AiTurn>(id, (t) => ({ ...t, status: stopped ? "done" : "error", error: stopped ? undefined : (e as Error).message, text: t.text || (stopped ? "Stopped." : ""), elapsed: Math.round((Date.now() - t.started) / 1000) }));
    } finally { setBusy(false); abort.current = null; }
  };

  const submit = (prompt: string, effort: PromptEffort) => (web ? search(prompt) : chat(prompt, effort));
  const pickerModels = useMemo(() => (models.length ? models : model ? [{ id: model, name: model, icon: iconFor(model) }] : []), [models, model]);

  return (
    <div className="chat">
      <div className="thread">
        <div className="thread-inner">
          {turns.length === 0 && (
            <motion.div className="empty" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: ARRIVE }}>
              <div style={{ display: "grid", placeItems: "center", marginBottom: 12 }}><ChatIllo /></div>
              <HeroText />
              <div className="muted">It can inspect, install, fix, search the web and automate. Hold send to think harder; long jobs run as background agents.</div>
              <div className="suggest">
                {SUGGESTIONS.map((s) => <button key={s} className="btn" onClick={() => chat(s, EFFORTS[0])}>{s}</button>)}
              </div>
            </motion.div>
          )}
          <AnimatePresence initial={false}>
            {turns.map((t) => {
              if (t.role === "user") return (
                <motion.div key={t.id} className="msg-user" initial={{ opacity: 0, y: 14, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ type: "spring", duration: 0.45, bounce: 0.15 }} style={{ transformOrigin: "bottom right" }}>
                  {t.web && <Globe size={13} style={{ display: "inline", marginRight: 6, verticalAlign: -2, opacity: 0.85 }} />}{t.text}
                </motion.div>
              );
              if (t.role === "search") return (
                <motion.div key={t.id} className="msg-ai" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: ARRIVE }}>
                  <WebSearch sources={t.sources} status={t.status} query={t.query} label={t.error ? "Search failed" : undefined} />
                  {t.error && <div className="err" style={{ marginTop: 10 }}>{t.error}</div>}
                  {t.answer && <div style={{ marginTop: 14 }}><Answer text={t.answer} sources={t.sources} /></div>}
                </motion.div>
              );
              return (
                <motion.div key={t.id} className="msg-ai" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: ARRIVE }}>
                  <AiStatus state={t.status} detail={t.detail} elapsed={t.elapsed} states={{ working: { label: "Running", active: true } }} />
                  <div style={{ marginTop: 6 }}>
                    {t.steps.map((s, j) => s.name === "web_search" && s.result && !("error" in (s.result as object))
                      ? <div key={j} style={{ margin: "8px 0" }}><WebSearch sources={((s.result as { sources?: WebSource[] }).sources) ?? []} status="done" defaultOpen={false} /></div>
                      : <ToolStep key={j} s={s} />)}
                  </div>
                  {t.steps.some((s) => s.name === "spawn_agent") && (
                    <button className="btn" style={{ margin: "6px 0 10px", display: "inline-flex" }} onClick={onAgents}><Workflow size={14} /> Open agents</button>
                  )}
                  {t.error && <div className="err" style={{ marginTop: 6 }}>{t.error}</div>}
                  {t.text && <motion.div className="md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}><Markdown text={t.text} /></motion.div>}
                </motion.div>
              );
            })}
          </AnimatePresence>
          <div ref={end} />
        </div>
      </div>
      <div className="composer">
        <PromptBox
          className="prompt"
          onSubmit={submit}
          status={busy ? "streaming" : "idle"}
          onStop={() => { if (abort.current) abort.current.abort(); else toast.info("A web search can't be stopped midway"); }}
          efforts={web ? [EFFORTS[0]] : EFFORTS}
          placeholder={web ? SEARCH_PLACEHOLDERS : PLACEHOLDERS}
          hint={web ? null : "Hold to think harder"}
          actions={
            <>
              {pickerModels.length > 0 && <ModelPicker models={pickerModels} value={model} onChange={setModel} />}
              <button type="button" className="chip-toggle" data-on={web || undefined} onClick={() => setWeb((w) => !w)} aria-pressed={web}>
                <Globe size={14} /> Search the web
              </button>
            </>
          }
        />
      </div>
    </div>
  );
}
