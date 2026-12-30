"use client";

import { useMicrophone } from "voice-glow";
import { VoiceRing } from "voice-ring";
import { useIsPresent, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Check, Globe, Mic, MicOff, Server, Square, Volume2 } from "lucide-react";
import { api } from "./api";
import { useDark } from "./ui/kit";
import ServerSpeaker from "./ServerSpeaker";
import { Markdown } from "./Markdown";
import { ToolStep, type Step } from "./Steps";
import { liveBlocked, liveLabels, useLive, type LiveEvent } from "./live";
import { afterHello, openVoiceDevice, voiceCapabilities, type VoiceEvent } from "./voice-device";

type Phase = "off" | "starting" | "armed" | "request" | "thinking" | "speaking" | "test-mic" | "test-speaker";
type Turn = { user: string; reply: string };
type Line = { id: number; who: "you" | "server"; text: string } | { id: number; who: "tool"; step: Step };
type Gemini = { configured: boolean; model: string; live_model?: string };
type Source = { url: string; title: string };

const labels: Record<Phase, string> = {
  off: "Microphone off", starting: "Opening microphone", armed: "Waiting for Hello",
  request: "Listening for your request", thinking: "Gemini is thinking", speaking: "Speaking",
  "test-mic": "Say a few words", "test-speaker": "Playing a sample",
};

export default function Voice() {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const { stream, start: startMeter, stop: stopMeter } = useMicrophone({ constraints: {} });
  const meter = useRef(0);
  // Speech synthesis has no audio to measure, so the ring breathes while it talks.
  const helloLevel = useRef(() => current.current === "speaking" || current.current === "test-speaker"
    ? 0.35 + 0.2 * Math.sin(performance.now() / 170) : meter.current);
  const dark = useDark();
  const [ringSize, setRingSize] = useState(300);
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 760px)");
    const fit = () => setRingSize(narrow.matches ? 230 : 300);
    fit();
    narrow.addEventListener("change", fit);
    return () => narrow.removeEventListener("change", fit);
  }, []);
  const meterStop = useRef(stopMeter);
  const meterGeneration = useRef(0);
  useEffect(() => { meterStop.current = stopMeter; }, [stopMeter]);
  const [capabilities, setCapabilities] = useState({ native: false, microphone: false, speaker: false });
  const [gemini, setGemini] = useState<Gemini>();
  const [geminiError, setGeminiError] = useState("");
  const [phase, setPhase] = useState<Phase>("off");
  const [mic, setMic] = useState("");
  const [speechSetup, setSpeechSetup] = useState("");
  const [speaker, setSpeaker] = useState(false);
  const [error, setError] = useState("");
  const [transcript, setTranscript] = useState("");
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<Source[]>([]);
  const current = useRef<Phase>("off");
  const device = useRef<ReturnType<typeof openVoiceDevice> | null>(null);
  const restart = useRef<number>(0);
  const deadline = useRef<number>(0);
  const playback = useRef<number>(0);
  const session = useRef<AbortController | null>(null);
  const history = useRef<Turn[]>([]);

  // A live conversation is the main way in; "Hello" stays for hands-free use and for devices without it.
  const [noLive, setNoLive] = useState<string>();
  const [hello, setHello] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const lineId = useRef(0);
  const open = useRef<{ you?: number; server?: number }>({});
  const live = useLive("voice", onLive);

  function onLive(event: LiveEvent) {
    if (event.type === "turn") { open.current = {}; return; }
    if (event.type === "step") {
      const line: Line = { id: ++lineId.current, who: "tool", step: event.step };
      setLines((all) => [...all, line].slice(-40));
      open.current.server = undefined;
      return;
    }
    if (event.type !== "heard" && event.type !== "said") return;
    const who = event.type === "heard" ? "you" : "server";
    const at = open.current[who];
    if (at) { setLines((all) => all.map((line) => line.id === at && line.who !== "tool" ? { ...line, text: line.text + event.text } : line)); return; }
    const line: Line = { id: ++lineId.current, who, text: event.text };
    const before = who === "you" ? open.current.server : undefined;
    open.current[who] = line.id;
    setLines((all) => {
      const index = before ? all.findIndex((other) => other.id === before) : -1;
      return (index < 0 ? [...all, line] : [...all.slice(0, index), line, ...all.slice(index)]).slice(-40);
    });
  }

  function move(next: Phase) {
    current.current = next;
    setPhase(next);
  }

  function stop(nextError = "") {
    meter.current = 0;
    meterGeneration.current++;
    meterStop.current();
    window.clearTimeout(restart.current);
    window.clearTimeout(deadline.current);
    window.clearTimeout(playback.current);
    session.current?.abort();
    session.current = null;
    move("off");
    device.current?.stop();
    setError(nextError);
  }

  function checkGemini(signal?: AbortSignal) {
    setGeminiError("");
    setGemini(undefined);
    api<Gemini>("/api/ai/voice", { signal })
      .then(setGemini)
      .catch((reason) => { if (!signal?.aborted) setGeminiError(reason.message); });
  }

  function resumeListening() {
    const next = current.current;
    if (next !== "armed" && next !== "request" && next !== "test-mic") return;
    window.clearTimeout(restart.current);
    restart.current = window.setTimeout(() => {
      if (current.current === next) device.current?.listen();
    }, 220);
  }

  function speak(text: string) {
    window.clearTimeout(playback.current);
    playback.current = window.setTimeout(() => stop("Speech playback timed out. Try the speaker again."), 90_000);
    device.current?.speak(text);
  }

  async function ask(message: string) {
    window.clearTimeout(deadline.current);
    meter.current = 0;
    move("thinking");
    device.current?.stop();
    setTranscript(message);
    setAnswer("");
    setSources([]);
    const controller = new AbortController();
    session.current = controller;
    try {
      const response = await api<{ reply: string; sources: Source[] }>("/api/ai/voice", {
        method: "POST", signal: controller.signal, body: JSON.stringify({ message, history: history.current }),
      });
      if (controller.signal.aborted) return;
      history.current = [...history.current, { user: message, reply: response.reply.slice(0, 1900) }].slice(-6);
      setAnswer(response.reply);
      setSources(response.sources);
      move("speaking");
      speak(response.reply.replace(/\[\[\d+(?:,\d+)*\]\]/g, "").replace(/https?:\/\/\S+/g, "").replace(/[*#`]/g, ""));
    } catch (reason) {
      if (!controller.signal.aborted) stop((reason as Error).message);
    } finally {
      if (session.current === controller) session.current = null;
    }
  }

  function onVoice(event: VoiceEvent) {
    if (event.type === "setup") { setSpeechSetup(event.text ?? ""); return; }
    const state = current.current;
    if (state === "off") return;
    if (event.type === "paused") { stop(); return; }
    if (event.type === "error" || event.type === "speech-error") { stop(event.text); return; }
    if (event.type === "ready" && state === "starting") {
      window.clearTimeout(deadline.current);
      move("armed");
    }
    if (event.type === "level") {
      meter.current = Number(event.text) || 0;
      return;
    }
    if (event.type === "end") { meter.current = 0; resumeListening(); return; }
    if (event.type === "spoken") {
      window.clearTimeout(playback.current);
      setSpeaker(true);
      if (state === "test-speaker") stop();
      if (state === "speaking") { move("armed"); resumeListening(); }
      return;
    }
    if (event.type !== "result" || !event.text?.trim()) return;
    const text = event.text.trim();
    if (state === "test-mic") { setMic(text); stop(); return; }
    if (state === "request") { void ask(text); return; }
    if (state !== "armed" && state !== "starting") return;
    const request = afterHello(text);
    if (request === undefined) return;
    if (request) { void ask(request); return; }
    move("request");
    deadline.current = window.setTimeout(() => {
      if (current.current === "request") {
        device.current?.stop();
        move("armed");
        resumeListening();
      }
    }, 12_000);
  }

  useEffect(() => {
    const controller = new AbortController();
    const connect = () => {
      stop();
      device.current?.close();
      device.current = openVoiceDevice(onVoice);
      setCapabilities(voiceCapabilities());
    };
    const hide = () => {
      if (document.hidden && !voiceCapabilities().native) stop();
    };
    const leave = () => stop();
    connect();
    setNoLive(liveBlocked());
    checkGemini(controller.signal);
    window.addEventListener("hs-voice-ready", connect);
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hide);
    return () => {
      controller.abort();
      meterGeneration.current++;
      meterStop.current();
      session.current?.abort();
      window.clearTimeout(restart.current);
      window.clearTimeout(deadline.current);
      window.clearTimeout(playback.current);
      current.current = "off";
      device.current?.close();
      window.removeEventListener("hs-voice-ready", connect);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hide);
    };
    // Device callbacks read refs so an in-flight turn survives React renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!present) { stop(); live.stop(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present]);

  function start(test = false) {
    setError("");
    move(test ? "test-mic" : "starting");
    if (test) setMic("");
    deadline.current = window.setTimeout(() => stop(test
      ? "No speech detected. Try the microphone again."
      : "The microphone didn’t start. Check permission and try again."), test ? 15_000 : 25_000);
    device.current?.listen();
    if (!reduced && !capabilities.native && window.isSecureContext &&
        (current.current === "starting" || current.current === "test-mic")) {
      const generation = ++meterGeneration.current;
      void startMeter().then((capture) => {
        if (generation !== meterGeneration.current) capture?.getTracks().forEach((track) => track.stop());
      });
    }
  }

  const calling = live.phase !== "off";
  const useHello = hello || !!noLive;
  const active = phase !== "off" || calling;
  const geminiBlocked = geminiError ? geminiError : gemini && !gemini.configured ? "Add a Gemini API key on the server to use Voice." : "";
  const blocked = !capabilities.microphone ? "This browser can’t recognise speech. Use Chrome, or the Android app."
    : !capabilities.speaker ? "This browser can’t speak replies aloud."
    : geminiBlocked;
  const listening = phase === "armed" || phase === "request" || phase === "test-mic";
  useEffect(() => {
    stream?.getAudioTracks().forEach((track) => { track.enabled = listening || phase === "starting"; });
  }, [stream, listening, phase]);
  const ring = useHello || phase !== "off"
    ? phase === "off" ? "idle" : listening ? "listening" : phase === "speaking" || phase === "test-speaker" ? "speaking" : "processing"
    : live.phase === "off" ? "idle" : live.phase === "connecting" || live.phase === "working" ? "processing" : live.phase;
  const label = calling ? (live.muted && live.phase === "listening" ? "Microphone muted" : liveLabels[live.phase])
    : phase === "off" && !useHello ? "Ready" : labels[phase];
  const title = useHello ? "Say “Hello”" : calling ? "Just talk" : "Talk to your server";
  // During a call the headline is what was said last.
  const latest = calling ? lines.filter((line) => line.who !== "tool").at(-1) : undefined;
  return (
    <div className="voice">
      <section className="voice-stage" aria-labelledby="voice-title" data-calling={active || undefined}>
        <div className="voice-ring" aria-hidden><VoiceRing size={ringSize} state={ring} theme={dark ? "dark" : "light"} paused={!!reduced || !present}
          {...(useHello && listening && stream ? { stream } : { level: useHello ? helloLevel.current : live.level })} /></div>
        <span className="state" role="status">{label}</span>
        <h2 id="voice-title" data-who={latest?.who}>{latest ? <span key={latest.id}>{latest.text}</span> : title}</h2>
        {!latest && <p className="muted">{useHello ? "Then ask about your server or the web." : calling ? "Interrupt whenever you like." : "Ask how it’s doing, or about anything on the web."}</p>}
        <div className="voice-actions">
          {calling
            ? <>
                <button className="btn" aria-pressed={live.muted} disabled={live.phase === "connecting"} onClick={() => live.mute(!live.muted)}>{live.muted ? <MicOff size={15} /> : <Mic size={15} />}{live.muted ? "Unmute" : "Mute"}</button>
                <button className="btn primary" onClick={() => live.stop()}><Square size={13} />End</button>
              </>
            : active ? <button className="btn" onClick={() => stop()}><Square size={14} />Stop</button>
            : useHello ? <button className="btn primary" disabled={!!blocked || !gemini} onClick={() => start()}><Mic size={15} />Start listening</button>
            : <button className="btn primary" disabled={!gemini?.configured || noLive === undefined} onClick={() => { setLines([]); open.current = {}; void live.start(); }}><Mic size={15} />Start talking</button>}
        </div>
        {!active && (useHello ? blocked : geminiBlocked) && <p className="voice-blocked" role="status">{useHello ? blocked : geminiBlocked}</p>}
        {!active && useHello && !blocked && noLive && <p className="voice-blocked" role="status">Live conversation is off. {noLive}</p>}
        {(useHello ? error : live.error || error) && <p className="err" role="alert">{useHello ? error : live.error || error}</p>}
        <p className="faint">{useHello ? "Voice listens while this screen is open. Only requests after “Hello” go to Gemini." : "During a call your microphone goes to Gemini. It ends when you leave this screen."}</p>
        {!active && noLive === "" && (useHello
          ? <button className="btn ghost" onClick={() => { setError(""); setHello(false); }}>Talk live instead</button>
          : capabilities.microphone && <button className="btn ghost" onClick={() => { live.stop(); setHello(true); }}>Wait for “Hello” instead</button>)}
      </section>
      {!useHello && !calling && lines.length > 0 && <section className="voice-lines" aria-label="Last conversation">
        {lines.map((line) => line.who === "tool" ? <ToolStep key={line.id} s={line.step} /> : <p key={line.id} data-who={line.who}><span className="sr-only">{line.who === "you" ? "You: " : "Server: "}</span>{line.text}</p>)}
      </section>}
      <section className="card voice-setup" aria-labelledby="voice-setup">
        <h2 id="voice-setup">Setup</h2>
        <div className="voice-check">
          <Mic size={17} /><div><strong>Microphone</strong><p>{mic ? `Heard “${mic}”` : capabilities.native ? "On-device English recognition" : capabilities.microphone ? "Browser recognition may process audio online." : "Speech recognition is unavailable here."}</p></div>
          <button className="btn" disabled={active || !capabilities.microphone} onClick={() => start(true)}>{mic && <Check size={14} />}Test mic</button>
          {capabilities.native && <div className="voice-mic-setup">
            <button className="btn ghost" disabled={active} onClick={() => {
              setSpeechSetup("Checking Android speech setup…");
              device.current?.download();
            }}>Download offline English</button>
            {speechSetup && <p role="status">{speechSetup}</p>}
          </div>}
        </div>
        <div className="voice-check">
          <Volume2 size={17} /><div><strong>Speaker</strong><p>{capabilities.native ? "Android offline English voice" : "Browser text-to-speech"}</p></div>
          <button className="btn" disabled={active || !capabilities.speaker} onClick={() => {
            setError(""); move("test-speaker"); speak("Hello. Your Home Server speaker is working.");
          }}>{speaker && <Check size={14} />}Play sample</button>
        </div>
        <div className="voice-check">
          <Server size={17} /><div><strong>Gemini</strong><p>{geminiError || (gemini?.configured ? (useHello ? gemini.model : gemini.live_model ?? gemini.model) : gemini ? "Set GEMINI_API_KEY on Home Server." : "Checking server configuration…")}</p></div>
          <button className="btn" disabled={active} onClick={() => checkGemini()}>Check again</button>
        </div>
        <div className="voice-check">
          <Globe size={17} /><div><strong>Available tools</strong><p>Live server health and Google Search</p></div>
        </div>
      </section>
      <ServerSpeaker />
      {useHello && transcript && <section className="card voice-answer" aria-labelledby="voice-answer">
        <h2 id="voice-answer">Latest reply</h2>
        <p className="muted">{transcript}</p>
        {answer && <div className="md"><Markdown text={answer} hideImages /></div>}
        {sources.length > 0 && <ul>{sources.filter((source) => /^https?:\/\//i.test(source.url)).map((source, i) =>
          <li key={`${i}-${source.url}`}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></li>)}</ul>}
        {answer && <button className="btn" disabled={active} onClick={() => { setError(""); move("test-speaker"); speak(answer); }}><Volume2 size={15} /> Replay</button>}
      </section>}
    </div>
  );
}
