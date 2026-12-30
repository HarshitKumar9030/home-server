"use client";
// The assistant: a streaming Gemini chat that acts on the server, plus a web search agent.
// Hold send to think harder (Quick, Think, Think deeply map to Gemini thinking levels).
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, AudioLines, Download, Globe, Image as ImageIcon, MessageSquarePlus, Mic, MicOff, PanelLeft, Square, Trash2, Workflow } from "lucide-react";
import { Markdown } from "./Markdown";
import { dialog, Tooltip } from "./ui/kit";
import { api } from "./api";
import { ToolStep, type Step } from "./Steps";
import { motion, AnimatePresence, ARRIVE, FAST, PANEL_CLOSE, QUICK } from "./motion";
import { BorderBeam } from "border-beam";
import { VoiceBeam } from "voice-glow";
import { liveBlocked, liveLabels, useLive, type LiveEvent } from "./live";
import { useServer } from "./server";
import { PromptBox, type PromptEffort } from "./ui/prompt-box";
import { ModelPicker, type PickerModel } from "./ui/model-picker";
import { AiStatus } from "./ui/ai-status";
import { WebSearch, WebSearchAnswer, WebSearchCitation, type WebSource } from "./ui/web-search";
import { toast } from "./ui/toast";
import { BrandIcon, Orb, providerBrand, useDark } from "./ui/kit";
import { Cpu } from "@phosphor-icons/react";
import GridReveal from "./ui/grid-reveal";
import ShatterText from "./ui/shatter-text";
import { useReducedMotion } from "motion/react";

const HERO_PHRASES = ["What should your server do?", "Spin up a Minecraft world?", "Back up your photos tonight?", "Free up some disk space?", "Check why it's running hot?"];

/** The heading on a quiet day: phrases shatter into the next one. Redrawn on theme change so the ink matches. */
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
  // The canvas draws one line, so phones get plain text that can wrap.
  if (reduced || !key || window.innerWidth <= 760) return <h1>{HERO_PHRASES[0]}</h1>;
  return (
    <ShatterText key={key} phrases={HERO_PHRASES} className="hero-shatter" fontSize={34} fontWeight={600} textAlign="left"
      particleCount={5000} displayDuration={3.2} shimmerWidth={90} scatterRadius={[12, 34]} />
  );
}

type AiTurn = { role: "ai"; id: number; status: string; detail?: string; steps: Step[]; text: string; error?: string; started: number; elapsed?: number; image?: string; image_model?: string; revealFinished?: boolean };
type SearchTurn = { role: "search"; id: number; query: string; status: "searching" | "done"; sources: WebSource[]; answer: string; error?: string };
type Conv = { id: string; title: string; updated: number; model: string; count: number };
type Turn = { role: "user"; id: number; text: string; web?: boolean } | AiTurn | SearchTurn;

const EFFORTS: PromptEffort[] = [
  { id: "quick", label: "Quick" },
  { id: "think", label: "Think", color: "#F5A524" },
  { id: "deep", label: "Think deeply", color: "#F2552C" },
];
const PLACEHOLDERS = ["Ask your server anything", "Why is the fan so loud?", "Install Jellyfin and point it at my Media folder", "Back up /srv/nas/Photos every night", "What's eating my disk?"];
const SEARCH_PLACEHOLDERS = ["Search the web", "Best Minecraft server settings for 4 GB RAM", "Is my kernel version affected by the latest CVE?"];

const iconFor = (hint: string) => {
  const b = providerBrand(hint);
  return b ? <BrandIcon name={b} size={14} /> : <Cpu size={14} weight="duotone" />;
};

function detailFor(step: Step) {
  const a = (step.args ?? {}) as Record<string, unknown>;
  return String(a.query ?? a.command ?? a.path ?? a.label ?? a.name ?? "").slice(0, 80) || undefined;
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

const orbFor = (status: string) => ({ thinking: "solving", researching: "searching", writing: "composing", generating: "shaping" } as const)[status as "thinking"] ?? "working";

export default function Assistant({ onAgents, question, onAsked }: {
  onAgents: () => void; question?: { id: number; text: string } | null; onAsked?: () => void;
}) {
  const { health, headline, suggestions, issues } = useServer();
  const reduced = useReducedMotion();
  const dark = useDark();
  const asked = useRef(0);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [resuming, setResuming] = useState<string | null>(null);
  const [convId, setConvId] = useState<string | null>(null);
  const [convs, setConvs] = useState<Conv[]>([]);
  const [desktopList, setDesktopList] = useState(true);
  const [mobileList, setMobileList] = useState(false);
  const [mobile, setMobile] = useState(false);
  const showList = mobile ? mobileList : desktopList;
  const setShowList = mobile ? setMobileList : setDesktopList;
  const loadConvs = () => api<Conv[]>("/api/conversations").then(setConvs).catch(() => {});
  useEffect(() => {
    loadConvs();
    try { if (localStorage.getItem("hs-chats-open") === "0") setDesktopList(false); } catch {}
    try { const last = localStorage.getItem("hs-chat"); if (last && !question) openConv(last); } catch {}
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 760px)");
    const sync = () => { setMobile(narrow.matches); setMobileList(false); };
    sync();
    narrow.addEventListener("change", sync);
    return () => narrow.removeEventListener("change", sync);
  }, []);
  useEffect(() => { try { localStorage.setItem("hs-chats-open", desktopList ? "1" : "0"); } catch {} }, [desktopList]);
  useEffect(() => { try { if (convId) localStorage.setItem("hs-chat", convId); else localStorage.removeItem("hs-chat"); } catch {} }, [convId]);

  const openConv = async (id: string, refresh = false) => {
    if (busy && !refresh) return;
    try {
      const c = await api<{ id: string; updated: number; turns: { pending?: boolean; role: "user" | "ai"; text: string; steps?: Step[]; error?: string; elapsed?: number; image?: string; image_model?: string }[] }>(`/api/conversations/${id}`);
      const pending = c.turns.at(-1)?.pending && Date.now() - c.updated < 31 * 60_000;
      if (refresh && pending) return;
      setResuming(pending ? c.id : null);
      setBusy(Boolean(pending));
      setConvId(c.id);
      setMobileList(false);
      setTurns(c.turns.map((t) => t.role === "user"
        ? { role: "user", id: ++seq.current, text: t.text }
        : { role: "ai", id: ++seq.current, status: t.pending && pending ? "thinking" : t.error || t.pending ? "error" : "done", steps: t.steps ?? [], text: t.text, error: t.error ?? (t.pending && !pending ? "The reply was interrupted." : undefined), started: t.pending ? c.updated : 0, elapsed: t.elapsed, image: t.image, image_model: t.image_model }));
    } catch { if (!refresh) setConvId(null); }
  };
  useEffect(() => {
    if (!resuming) return;
    const timer = window.setInterval(() => void openConv(resuming, true), 2500);
    return () => window.clearInterval(timer);
  }, [resuming]); // eslint-disable-line react-hooks/exhaustive-deps
  const newChat = () => { if (!busy && !calling) { setConvId(null); setTurns([]); setMobileList(false); } };
  const removeConv = async (c: Conv) => {
    if (!(await dialog.confirm({ title: "Delete this chat?", body: `"${c.title}" will be removed from the server.`, confirm: "Delete", danger: true, icon: <Trash2 size={18} /> }))) return;
    await api(`/api/conversations/${c.id}`, { method: "DELETE" }).catch(() => {});
    if (c.id === convId) newChat();
    loadConvs();
  };
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"chat" | "web" | "image">("chat");
  const [imageModels, setImageModels] = useState<PickerModel[]>([]);
  const [imageModel, setImageModel] = useState("");
  const [imageModelsError, setImageModelsError] = useState("");
  const [imageModelsLoading, setImageModelsLoading] = useState(true);
  const web = mode === "web";
  const image = mode === "image";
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
  useEffect(() => {
    if (!image) return;
    const controller = new AbortController();
    setImageModelsError("");
    setImageModelsLoading(true);
    api<{ id: string; name: string; provider: string }[]>("/api/ai/image-models", { signal: controller.signal }).then((items) => {
      setImageModels(items.map((item) => ({ ...item, icon: iconFor(item.provider) })));
      setImageModel((current) => items.some((item) => item.id === current) ? current : items[0]?.id ?? "");
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setImageModelsError(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setImageModelsLoading(false);
    });
    return () => controller.abort();
  }, [image]);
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

  const chat = async (message: string, effort: PromptEffort, conversation: string | null = convId) => {
    const uid = ++seq.current, id = ++seq.current;
    setTurns((v) => [...v, { role: "user", id: uid, text: message }, { role: "ai", id, status: "thinking", steps: [], text: "", started: Date.now() }]);
    setBusy(true);
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const res = await fetch("/api/ai/stream", {
        method: "POST", signal: ctl.signal, credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, model, effort: effort.id, conversation_id: conversation ?? undefined }),
      });
      if (!res.ok || !res.body) throw new Error((await res.text()) || res.statusText);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let terminal = false;
      let newBlock = true;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) { if (!terminal) throw new Error("The reply stream closed early. Try again."); break; }
        buf += dec.decode(value, { stream: true });
        let cut;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, cut); buf = buf.slice(cut + 2);
          const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
          if (!data) continue;
          const ev = JSON.parse(data);
          if (ev.type === "conversation") {
            setConvId(ev.id);
            setConvs((v) => [{ id: ev.id, title: ev.title, updated: Date.now(), model, count: 0 }, ...v.filter((c) => c.id !== ev.id)]);
          } else if (ev.type === "step") {
            const st: Step = ev.step;
            if (st.kind === "status") {
              if (st.text === "writing") newBlock = true;
              patch<AiTurn>(id, (t) => ({ ...t, status: st.text ?? "thinking", detail: detailFor(st) }));
            } else if ((st.kind === "text" || st.kind === "delta") && st.text) {
              const { text } = st;
              const separate = newBlock || st.kind === "text";
              newBlock = false;
              patch<AiTurn>(id, (t) => ({ ...t, text: t.text + (t.text && separate ? "\n\n" : "") + text }));
            }
            else if (st.kind === "tool") patch<AiTurn>(id, (t) => ({ ...t, steps: [...t.steps, st] }));
          } else if (ev.type === "done") {
            terminal = true;
            patch<AiTurn>(id, (t) => ({ ...t, status: "done", detail: undefined, text: ev.reply, elapsed: Math.round((Date.now() - t.started) / 1000) }));
          } else if (ev.type === "error") {
            terminal = true;
            patch<AiTurn>(id, (t) => ({ ...t, status: "error", detail: undefined, error: ev.message, elapsed: Math.round((Date.now() - t.started) / 1000) }));
          }
        }
      }
    } catch (e) {
      const stopped = (e as Error).name === "AbortError";
      patch<AiTurn>(id, (t) => ({ ...t, status: stopped ? "done" : "error", error: stopped ? undefined : (e as Error).message, text: t.text || (stopped ? "Stopped waiting. The reply may still finish on the server." : ""), elapsed: Math.round((Date.now() - t.started) / 1000) }));
    } finally { setBusy(false); abort.current = null; loadConvs(); }
  };

  const generate = async (prompt: string) => {
    if (!imageModel || busy || imageModelsLoading || imageModelsError) return;
    const id = ++seq.current;
    const userId = ++seq.current;
    const started = Date.now();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setTurns((turns) => [...turns,
      { role: "user", id: userId, text: prompt },
      { role: "ai", id, status: "generating", text: "", steps: [], started },
    ]);
    try {
      const result = await api<{ id: string; conversation: string; model: string }>("/api/ai/images", {
        method: "POST", signal: controller.signal,
        body: JSON.stringify({ prompt, model: imageModel, conversation: convId }),
      });
      setConvId(result.conversation);
      patch<AiTurn>(id, (turn) => ({ ...turn, status: "done", image: result.id, image_model: result.model }));
    } catch (error) {
      const stopped = (error as Error).name === "AbortError";
      patch<AiTurn>(id, (turn) => ({ ...turn, status: stopped ? "done" : "error",
        error: stopped ? undefined : (error as Error).message, text: stopped ? "Stopped waiting for the image." : "" }));
    } finally {
      abort.current = null;
      setBusy(false);
      loadConvs();
    }
  };

  // Talking: a Gemini Live call that writes into this chat as it goes.
  const [canTalk, setCanTalk] = useState(false);
  useEffect(() => { api<{ configured: boolean; live_model?: string }>("/api/ai/voice").then((v) => setCanTalk(v.configured && !!v.live_model)).catch(() => {}); }, []);
  const spoken = useRef<{ user?: number; ai?: number }>({});
  const reply = (change: (turn: AiTurn) => AiTurn) => {
    if (spoken.current.ai) { patch<AiTurn>(spoken.current.ai, change); return; }
    const id = spoken.current.ai = ++seq.current;
    setTurns((all) => [...all, change({ role: "ai", id, status: "thinking", steps: [], text: "", started: Date.now() })]);
  };
  const finishSpoken = () => {
    if (spoken.current.ai) patch<AiTurn>(spoken.current.ai, (t) => ({ ...t, status: "done", detail: undefined, elapsed: Math.round((Date.now() - t.started) / 1000) }));
    spoken.current = {};
  };
  const live = useLive("assistant", (event: LiveEvent) => {
    if (event.type === "heard") {
      const { user, ai } = spoken.current;
      if (user) { setTurns((all) => all.map((t) => t.role === "user" && t.id === user ? { ...t, text: t.text + event.text } : t)); return; }
      const turn: Turn = { role: "user", id: ++seq.current, text: event.text };
      spoken.current.user = turn.id;
      setTurns((all) => { const at = ai ? all.findIndex((t) => t.id === ai) : -1; return at < 0 ? [...all, turn] : [...all.slice(0, at), turn, ...all.slice(at)]; });
    } else if (event.type === "said") reply((t) => ({ ...t, status: "speaking", detail: undefined, text: t.text + event.text }));
    else if (event.type === "working") reply((t) => ({ ...t, status: event.name === "web_search" ? "researching" : "working", detail: detailFor({ kind: "tool", name: event.name, args: event.args }) }));
    else if (event.type === "step") reply((t) => ({ ...t, status: "thinking", detail: undefined, steps: [...t.steps, event.step] }));
    else if (event.type === "turn") finishSpoken();
    else if (event.type === "conversation") { setConvId(event.id); loadConvs(); }
  });
  const calling = live.phase !== "off";
  useEffect(() => { if (!calling) { finishSpoken(); loadConvs(); } }, [calling]); // eslint-disable-line react-hooks/exhaustive-deps
  const talk = () => {
    const reason = liveBlocked();
    if (reason) { toast.info("Can’t start a call here", { description: reason }); return; }
    setMode("chat");
    void live.start(convId);
  };

  // A question asked anywhere else in the app starts its own chat here.
  useEffect(() => {
    if (!question || asked.current === question.id) return;
    asked.current = question.id;
    onAsked?.();
    if (busy || calling) { toast.info("Still working on the last reply", { description: "Ask again when it finishes." }); return; }
    setMode("chat"); setConvId(null); setTurns([]);
    void chat(question.text, EFFORTS[0], null);
  }, [question]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (prompt: string, effort: PromptEffort) => {
    if (image) return generate(prompt);
    if (web) return search(prompt);
    return chat(prompt, effort);
  };
  const pickerModels = useMemo(() => (models.length ? models : model ? [{ id: model, name: model, icon: iconFor(model) }] : []), [models, model]);

  const ago = (t: number) => {
    const s = (Date.now() - t) / 1000;
    return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
  };

  return (
    <div className="chat-wrap" data-list={showList || undefined}>
      {/* Chats rail: open shows titles; collapsed keeps a slim rail with new chat and the toggle */}
      <motion.aside className="convs" data-open={showList || undefined} initial={false}
        animate={{ width: showList ? 252 : 56 }} transition={{ duration: PANEL_CLOSE, ease: ARRIVE }}>
        <div className="convs-head">
          <Tooltip label={showList ? "Collapse chats" : "Expand chats"} side="bottom">
            <button className="btn ghost icon" aria-label={showList ? "Collapse chats" : "Expand chats"} aria-expanded={showList} onClick={() => setShowList((v) => !v)}>
              <PanelLeft size={16} />
            </button>
          </Tooltip>
          <AnimatePresence initial={false}>
            {showList && <motion.span className="convs-title" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -6 }} transition={{ duration: QUICK }}>Chats</motion.span>}
          </AnimatePresence>
          <Tooltip label="New chat" side="bottom">
            <button className="btn ghost icon convs-newbtn" aria-label="New chat" disabled={busy || calling} onClick={newChat}><MessageSquarePlus size={16} /></button>
          </Tooltip>
        </div>
        <AnimatePresence initial={false}>
          {showList && (
            <motion.div key="list" className="convs-list" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: FAST } }} exit={{ opacity: 0, transition: { duration: QUICK } }}>
              {convs.length === 0 && <div className="faint" style={{ fontSize: 12.5, padding: "6px 10px" }}>Your chats are saved here, on the server.</div>}
              <AnimatePresence initial={false}>
                {convs.map((c) => (
                  <motion.div key={c.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                    className="conv" data-active={c.id === convId || undefined}>
                    {c.id === convId && <motion.span layoutId="conv-pill" className="conv-pill" transition={{ duration: FAST, ease: ARRIVE }} />}
                    <button type="button" className="conv-open" aria-current={c.id === convId ? "true" : undefined} disabled={busy || calling} onClick={() => openConv(c.id)}>
                      <span className="conv-title">{c.title}</span>
                      <span className="conv-time">{ago(c.updated)}</span>
                    </button>
                    <button className="conv-del" aria-label={`Delete chat: ${c.title}`} disabled={busy || calling} onClick={() => removeConv(c)}><Trash2 size={13} /></button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.aside>
    <div className="chat">
      <div className="thread">
        <div className="thread-inner">
          {turns.length === 0 && (
            <motion.div className="welcome" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: PANEL_CLOSE, ease: ARRIVE }}>
              {health === "trouble" || health === "attention"
                ? <><h1>{headline}</h1><p>{issues.filter((i) => i.tone !== "info").length > 1 ? `${issues.filter((i) => i.tone !== "info").map((i) => i.title).join(", and ")}. ` : ""}I can look into it, or help with anything else.</p></>
                : <><HeroText /><p>I can inspect, install, fix and automate things on this server. Hold send to think harder.</p></>}
              <div className="ideas">
                {suggestions.map((s) => <button key={s} className="row row-link" onClick={() => { setMode("chat"); void chat(s, EFFORTS[0]); }}>{s}<ArrowRight size={15} className="row-go" /></button>)}
              </div>
            </motion.div>
          )}
          <AnimatePresence initial={false}>
            {turns.map((t) => {
              if (t.role === "user") return (
                <motion.div key={t.id} className="msg-user" initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: FAST, ease: ARRIVE }} style={{ transformOrigin: "bottom right" }}>
                  {t.web && <Globe size={13} style={{ display: "inline", marginRight: 6, verticalAlign: -2, opacity: 0.85 }} />}{t.text}
                </motion.div>
              );
              if (t.role === "search") return (
                <motion.div key={t.id} className="msg-ai" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: FAST, ease: ARRIVE }}>
                  <WebSearch sources={t.sources} status={t.status} query={t.query} label={t.error ? "Search failed" : undefined} />
                  {t.error && <div className="err" style={{ marginTop: 10 }}>{t.error}</div>}
                  {t.answer && <div style={{ marginTop: 14 }}><Answer text={t.answer} sources={t.sources} /></div>}
                </motion.div>
              );
              return (
                <motion.div key={t.id} className="msg-ai" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: FAST, ease: ARRIVE }}>
                  <AiStatus state={t.status} detail={t.detail} elapsed={t.elapsed}
                    icon={["done", "error", "speaking"].includes(t.status) ? undefined : <Orb state={orbFor(t.status)} />} states={{ working: { label: "Running", active: true }, generating: { label: "Generating image", active: true }, speaking: { label: "Speaking", active: true } }} />
                  <div style={{ marginTop: 6 }}>
                    {t.steps.map((s, j) => s.name === "web_search" && s.result && !("error" in (s.result as object))
                      ? <div key={j} style={{ margin: "8px 0" }}><WebSearch sources={((s.result as { sources?: WebSource[] }).sources) ?? []} status="done" defaultOpen={false} /></div>
                      : s.name === "generate_image" && s.result && "image" in (s.result as object)
                        ? <div key={j}><ToolStep s={s} /><figure className="generated-image">
                            <img src={`/api/ai/images/${(s.result as { image: string }).image}`} alt="Generated image" />
                            <figcaption><span className="muted">{(s.result as { model?: string }).model}</span>
                              <a className="btn" href={`/api/ai/images/${(s.result as { image: string }).image}`} download><Download size={14} /> Download</a></figcaption>
                          </figure></div>
                        : <ToolStep key={j} s={s} />)}
                  </div>
                  {t.steps.some((s) => s.name === "spawn_agent") && (
                    <button className="btn" style={{ margin: "6px 0 10px", display: "inline-flex" }} onClick={onAgents}><Workflow size={14} /> Open agents</button>
                  )}
                  {t.error && <div className="err" style={{ marginTop: 6 }}>{t.error}</div>}
                  {(t.status === "generating" || (t.image && t.started > 0 && !t.revealFinished)) && (
                    <GridReveal className="assistant-reveal" src={t.image ? `/api/ai/images/${t.image}` : null}
                      alt={t.image ? "Generated image" : undefined} onError={() => patch<AiTurn>(t.id, (turn) => ({ ...turn, revealFinished: true }))} onRevealComplete={() => patch<AiTurn>(t.id, (turn) => ({ ...turn, revealFinished: true }))} caption={t.image ? "Revealing image" : "Generating image"} />
                  )}
                  {t.image && <figure className="generated-image">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {(!t.started || t.revealFinished) && <img src={`/api/ai/images/${t.image}`} alt={`Image generated with ${t.image_model ?? "the assistant"}`} />}
                    <figcaption className="row-gap">
                      <span className="muted">{t.image_model}</span>
                      <a className="btn" href={`/api/ai/images/${t.image}`} download><Download size={14} /> Download</a>
                    </figcaption>
                  </figure>}
                  {t.text && <motion.div className="md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}><Markdown text={t.text} /></motion.div>}
                </motion.div>
              );
            })}
          </AnimatePresence>
          <div ref={end} />
        </div>
      </div>
      <div className="composer">
        {image && (imageModelsError || imageModelsLoading || !imageModels.length) && <p className="muted image-mode-status" role="status">
          {imageModelsError || (imageModelsLoading ? "Loading image models…" : "Image mode needs a Gemini, OpenAI, or xAI API key.")}
        </p>}
        {live.error && !calling && <p className="err call-error" role="alert">{live.error}</p>}
        {calling && <VoiceBeam className="call-beam" level={live.level} active={!reduced} paused={!!reduced} theme={dark ? "dark" : "light"} colorVariant="colorful" strength={0.6}>
          <div className="call" role="group" aria-label="Live call">
            <span className="call-state" role="status">
              {live.phase === "connecting" || live.phase === "working" ? <Orb state={live.phase === "working" ? "working" : "connecting"} /> : <AudioLines size={18} aria-hidden />}
              {live.muted && live.phase === "listening" ? "Microphone muted" : liveLabels[live.phase]}
            </span>
            <button className="btn" aria-pressed={live.muted} disabled={live.phase === "connecting"} onClick={() => live.mute(!live.muted)}>{live.muted ? <MicOff size={15} /> : <Mic size={15} />}{live.muted ? "Unmute" : "Mute"}</button>
            <button className="btn primary" onClick={() => live.stop()}><Square size={13} />End</button>
          </div>
        </VoiceBeam>}
        <div className="prompt-wrap" hidden={calling}>
        {busy && !reduced && <div className="prompt-beam" aria-hidden><BorderBeam size="md" colorVariant="mono" theme={dark ? "dark" : "light"} borderRadius={24}><div className="prompt-beam-edge" /></BorderBeam></div>}
        <PromptBox
          className="prompt"
          onSubmit={submit}
          status={busy ? "streaming" : "idle"}
          disabled={image && (!imageModel || imageModelsLoading || !!imageModelsError) && !busy}
          onStop={() => { if (abort.current) abort.current.abort(); else toast.info(resuming ? "This reply is running on the server." : "A web search can't be stopped midway"); }}
          efforts={mode === "chat" ? EFFORTS : [EFFORTS[0]]}
          placeholder={image ? "Describe the image you want" : web ? SEARCH_PLACEHOLDERS : PLACEHOLDERS}
          hint={mode === "chat" ? "Hold to think harder" : null}
          actions={
            <>
              {image
                ? imageModels.length > 0 && <ModelPicker models={imageModels} value={imageModel} onChange={setImageModel} />
                : pickerModels.length > 0 && <ModelPicker models={pickerModels} value={model} onChange={setModel} />}
              <button type="button" className="chip-toggle" data-on={web || undefined} onClick={() => setMode(web ? "chat" : "web")} disabled={busy} aria-pressed={web}>
                <Globe size={14} /> <span className="chip-label">Search the web</span>
              </button>
              <button type="button" className="chip-toggle" data-on={image || undefined} onClick={() => setMode(image ? "chat" : "image")} disabled={busy} aria-pressed={image}>
                <ImageIcon size={14} /> <span className="chip-label">Create image</span>
              </button>
              {canTalk && <button type="button" className="chip-toggle" onClick={talk} disabled={busy}>
                <AudioLines size={14} /> <span className="chip-label">Talk</span>
              </button>}
            </>
          }
        />
        </div>
      </div>
    </div>
    </div>
  );
}
