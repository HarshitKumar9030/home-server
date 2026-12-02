"use client";

import { VoiceBeam, useMicrophone } from "voice-glow";
import { useIsPresent, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Check, Globe, Mic, Server, Square, Volume2 } from "lucide-react";
import { api } from "./api";
import { Chip } from "./ui/kit";
import ServerSpeaker from "./ServerSpeaker";
import { Markdown } from "./Markdown";
import { afterHello, openVoiceDevice, voiceCapabilities, type VoiceEvent } from "./voice-device";

type Phase = "off" | "starting" | "armed" | "request" | "thinking" | "speaking" | "test-mic" | "test-speaker";
type Turn = { user: string; reply: string };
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
  const readLevel = useRef(() => meter.current);
  const meterStop = useRef(stopMeter);
  const meterGeneration = useRef(0);
  useEffect(() => { meterStop.current = stopMeter; }, [stopMeter]);
  const [capabilities, setCapabilities] = useState({ native: false, microphone: false, speaker: false });
  const [gemini, setGemini] = useState<{ configured: boolean; model: string }>();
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
    api<{ configured: boolean; model: string }>("/api/ai/voice", { signal })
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
    if (!present) stop();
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

  const active = phase !== "off";
  const listening = phase === "armed" || phase === "request" || phase === "test-mic";
  useEffect(() => {
    stream?.getAudioTracks().forEach((track) => { track.enabled = listening || phase === "starting"; });
  }, [stream, listening, phase]);
  return (
    <div className="voice">
      <VoiceBeam className="voice-beam" level={readLevel.current}
        stream={listening ? stream : null} data-thinking={phase === "thinking"} active={!reduced && listening}
        paused={!!reduced} colorVariant="colorful" strength={0.72}>
        <section className="card voice-console" aria-labelledby="voice-wake">
          <div className="voice-signal" data-live={phase === "armed" || phase === "request" || phase === "speaking"}>
            <AudioLines size={30} strokeWidth={1.6} aria-hidden />
          </div>
          <Chip tone={active ? "accent" : undefined} role="status">{labels[phase]}</Chip>
          <h2 id="voice-wake">Say “Hello”</h2>
          <p className="muted">Then ask about your server or the web.</p>
          <button className={active ? "btn" : "btn primary"} disabled={!active && (!capabilities.microphone || !capabilities.speaker || !gemini?.configured)}
            onClick={() => active ? stop() : start()}>
            {active ? <Square size={14} /> : <Mic size={15} />}
            {active ? "Stop" : "Start listening"}
          </button>
          <p className="faint">Voice listens while this screen is open. Only requests after “Hello” go to Gemini.</p>
          {error && <p className="err" role="alert">{error}</p>}
        </section>
      </VoiceBeam>
      <section className="card voice-setup" aria-labelledby="voice-setup">
        <h2 id="voice-setup">Voice setup</h2>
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
          <Server size={17} /><div><strong>Gemini</strong><p>{geminiError || (gemini?.configured ? gemini.model : gemini ? "Set GEMINI_API_KEY on Home Server." : "Checking server configuration…")}</p></div>
          <button className="btn" disabled={active} onClick={() => checkGemini()}>Check again</button>
        </div>
        <div className="voice-check">
          <Globe size={17} /><div><strong>Available tools</strong><p>Live server health and Google Search</p></div>
        </div>
      </section>
      <ServerSpeaker />
      {transcript && <section className="card voice-answer" aria-labelledby="voice-answer">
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
