"use client";
// The assistant: a streaming Gemini chat that acts on the server, plus a web search agent.
// Hold send to think harder (Quick, Think, Think deeply map to Gemini thinking levels).
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Download, Globe, Image as ImageIcon, MessageSquarePlus, PanelLeft, Trash2, Workflow } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { dialog, Tooltip } from "./ui/kit";
import { api, copyText } from "./api";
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
import GridReveal from "./ui/grid-reveal";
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
const SUGGESTIONS = ["Why is my server slow right now?", "Install Docker and run Jellyfin", "Set up nightly backups of /srv/nas", "Check disk health and clean up old logs"];

const iconFor = (hint: string) => {
  const b = providerBrand(hint);
  return b ? <BrandIcon name={b} size={14} /> : <Cpu size={14} weight="duotone" />;
};

function detailFor(step: Step) {
  const a = (step.args ?? {}) as Record<string, unknown>;
  return String(a.query ?? a.command ?? a.path ?? a.label ?? a.name ?? "").slice(0, 80) || undefined;
}

/** Markdown with GitHub flavour: tables, task lists, links, headings, and code blocks with a copy button. */
function CodeBlock({ children, lang }: { children: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="md-codeblock">
      <div className="md-codebar">
        <span>{lang || "text"}</span>
        <button type="button" onClick={async () => { if (await copyText(children)) { setCopied(true); setTimeout(() => setCopied(false), 1200); } else toast.error("Couldn’t copy code"); }}>
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="md-pre"><code>{children}</code></pre>
    </div>
  );
}
function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
        pre: ({ children }) => <>{children}</>,
        code: ({ className, children }) => {
          const lang = /language-(\w+)/.exec(className ?? "")?.[1];
          const raw = String(children ?? "");
          if (lang || raw.includes("\n")) return <CodeBlock lang={lang}>{raw.replace(/\n$/, "")}</CodeBlock>;
          return <code className="md-code">{children}</code>;
        },
        table: ({ children }) => <div className="md-table"><table>{children}</table></div>,
      }}
    >
      {text}
    </ReactMarkdown>
  );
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
    try { const last = localStorage.getItem("hs-chat"); if (last) openConv(last); } catch {}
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
  const newChat = () => { if (!busy) { setConvId(null); setTurns([]); setMobileList(false); } };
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
        body: JSON.stringify({ message, model, effort: effort.id, conversation_id: convId ?? undefined }),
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
        animate={{ width: showList ? 256 : 56 }} transition={{ type: "spring", duration: 0.42, bounce: 0 }}>
        <div className="convs-head">
          <Tooltip label={showList ? "Collapse chats" : "Expand chats"} side="bottom">
            <button className="btn ghost icon" aria-label={showList ? "Collapse chats" : "Expand chats"} aria-expanded={showList} onClick={() => setShowList((v) => !v)}>
              <PanelLeft size={16} />
            </button>
          </Tooltip>
          <AnimatePresence initial={false}>
            {showList && <motion.span className="convs-title" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -6 }} transition={{ duration: 0.18 }}>Chats</motion.span>}
          </AnimatePresence>
          <Tooltip label="New chat" side="bottom">
            <button className="btn ghost icon convs-newbtn" aria-label="New chat" onClick={newChat}><MessageSquarePlus size={16} /></button>
          </Tooltip>
        </div>
        <AnimatePresence initial={false}>
          {showList && (
            <motion.div key="list" className="convs-list" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.08, duration: 0.2 } }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
              {convs.length === 0 && <div className="faint" style={{ fontSize: 12.5, padding: "6px 10px" }}>Your chats are saved here, on the server.</div>}
              <AnimatePresence initial={false}>
                {convs.map((c) => (
                  <motion.div key={c.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                    className="conv" data-active={c.id === convId || undefined}>
                    {c.id === convId && <motion.span layoutId="conv-pill" className="conv-pill" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
                    <button type="button" className="conv-open" aria-current={c.id === convId ? "true" : undefined} disabled={busy} onClick={() => openConv(c.id)}>
                      <span className="conv-title">{c.title}</span>
                      <span className="conv-time">{ago(c.updated)}</span>
                    </button>
                    <button className="conv-del" aria-label={`Delete chat: ${c.title}`} disabled={busy} onClick={() => removeConv(c)}><Trash2 size={13} /></button>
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
            <motion.div className="empty" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: ARRIVE }}>
              <div style={{ display: "grid", placeItems: "center", marginBottom: 12 }}><ChatIllo /></div>
              <HeroText />
              <div className="muted">It can inspect, install, fix, search the web and automate. Hold send to think harder; long jobs run as background agents.</div>
              <div className="suggest">
                {SUGGESTIONS.map((s) => <button key={s} className="btn" onClick={() => { setMode("chat"); chat(s, EFFORTS[0]); }}>{s}</button>)}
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
                  <AiStatus state={t.status} detail={t.detail} elapsed={t.elapsed} states={{ working: { label: "Running", active: true }, generating: { label: "Generating image", active: true } }} />
                  <div style={{ marginTop: 6 }}>
                    {t.steps.map((s, j) => s.name === "web_search" && s.result && !("error" in (s.result as object))
                      ? <div key={j} style={{ margin: "8px 0" }}><WebSearch sources={((s.result as { sources?: WebSource[] }).sources) ?? []} status="done" defaultOpen={false} /></div>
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
                <Globe size={14} /> Search the web
              </button>
              <button type="button" className="chip-toggle" data-on={image || undefined} onClick={() => setMode(image ? "chat" : "image")} disabled={busy} aria-pressed={image}>
                <ImageIcon size={14} /> Create image
              </button>
            </>
          }
        />
      </div>
    </div>
    </div>
  );
}
