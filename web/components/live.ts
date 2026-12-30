"use client";
// One spoken conversation with Gemini Live, through the server's /ws/live.
import { useCallback, useEffect, useRef, useState } from "react";
import { wsUrl } from "./api";
import type { Step } from "./Steps";

export type LivePhase = "off" | "connecting" | "listening" | "working" | "speaking";
export type LiveEvent =
  | { type: "ready"; model: string }
  | { type: "heard" | "said"; text: string }
  | { type: "working"; name: string; args?: Record<string, unknown> }
  | { type: "step"; step: Step }
  | { type: "interrupted" | "turn" }
  | { type: "conversation"; id: string; title: string }
  | { type: "error"; message: string };

export const liveLabels: Record<LivePhase, string> = {
  off: "Not in a call", connecting: "Connecting", listening: "Listening", working: "Working on it", speaking: "Speaking",
};

/** Why this browser can't hold a live conversation, or "" when it can. */
export function liveBlocked() {
  if (!window.isSecureContext) return "Browsers only share the microphone over HTTPS. Open your secure address from Network.";
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") return "This browser can’t hold a live conversation. Try a current Chrome, Edge, Safari or Firefox.";
  return "";
}

const micError = (error: unknown) => {
  const name = (error as Error)?.name;
  return name === "NotAllowedError" ? "Allow the microphone for this site, then try again."
    : name === "NotFoundError" ? "No microphone was found."
    : name === "NotReadableError" ? "Another app is using the microphone." : "The microphone didn’t start. Try again.";
};

type Call = { close: () => void; mute: (on: boolean) => void };

function meter(node: AnalyserNode, buffer: Float32Array<ArrayBuffer>) {
  node.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (const v of buffer) sum += v * v;
  return Math.min(1, Math.sqrt(sum / buffer.length) * 5);
}

export function useLive(mode: "voice" | "assistant", onEvent: (event: LiveEvent) => void) {
  const [phase, setPhase] = useState<LivePhase>("off");
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const call = useRef<Call | null>(null);
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const read = useRef<() => number>(() => 0);
  /** 0 to 1, for a level meter sampled every frame: the reply while it plays, otherwise the microphone. */
  const level = useRef(() => read.current()).current;

  const stop = useCallback((reason = "") => {
    call.current?.close();
    call.current = null;
    read.current = () => 0;
    setPhase("off");
    setMuted(false);
    setError(reason);
  }, []);

  const start = useCallback(async (conversation?: string | null) => {
    if (call.current) return;
    const blocked = liveBlocked();
    if (blocked) { setError(blocked); return; }
    setError("");
    setPhase("connecting");

    let closed = false;
    let stream: MediaStream | undefined;
    let socket: WebSocket | undefined;
    // Made during the click, so browsers let them play.
    const input = new AudioContext();
    const output = new AudioContext({ sampleRate: 24000 });
    const speaker = output.createAnalyser();
    speaker.connect(output.destination);
    const queue = new Set<AudioBufferSourceNode>();
    let playAt = 0;
    let ready = false;
    let quiet = false;
    let tools = 0;
    const self: Call = {
      close() {
        closed = true;
        stream?.getTracks().forEach((track) => track.stop());
        if (socket) { socket.onmessage = socket.onclose = null; socket.close(); }
        void input.close().catch(() => {});
        void output.close().catch(() => {});
      },
      mute(on) {
        quiet = on;
        stream?.getAudioTracks().forEach((track) => { track.enabled = !on; });
        if (on && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "mute" }));
      },
    };
    call.current = self;
    const fail = (reason: string) => { if (call.current === self) stop(reason); };
    const settle = () => { if (!closed && ready) setPhase(queue.size ? "speaking" : tools ? "working" : "listening"); };

    const play = (data: ArrayBuffer) => {
      const pcm = new Int16Array(data, 0, data.byteLength >> 1);
      if (!pcm.length) return;
      const buffer = output.createBuffer(1, pcm.length, 24000);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
      const source = output.createBufferSource();
      source.buffer = buffer;
      source.connect(speaker);
      source.onended = () => { queue.delete(source); settle(); };
      // A small cushion at the start of a reply hides uneven network delivery.
      playAt = Math.max(playAt, output.currentTime + (queue.size ? 0 : 0.08));
      source.start(playAt);
      playAt += buffer.duration;
      queue.add(source);
      settle();
    };
    const hush = () => {
      for (const source of queue) { source.onended = null; source.stop(); }
      queue.clear();
      playAt = 0;
    };

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (closed) { stream.getTracks().forEach((track) => track.stop()); return; }
      stream.getAudioTracks()[0].onended = () => fail("The microphone was disconnected.");
      await input.audioWorklet.addModule("/live-capture.js");
      if (closed) return;
    } catch (reason) { fail(micError(reason)); return; }

    const source = input.createMediaStreamSource(stream);
    const mic = input.createAnalyser();
    const capture = new AudioWorkletNode(input, "live-capture", { numberOfOutputs: 0 });
    source.connect(mic);
    source.connect(capture);
    const buffer = new Float32Array(mic.fftSize);
    read.current = () => queue.size ? meter(speaker, buffer) : quiet ? 0 : meter(mic, buffer);

    const query = new URLSearchParams({ mode });
    if (conversation) query.set("conversation", conversation);
    socket = new WebSocket(wsUrl(`/ws/live?${query}`));
    socket.binaryType = "arraybuffer";
    capture.port.onmessage = ({ data }) => {
      // Skip audio rather than fall behind when the connection is slow.
      if (ready && !quiet && socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 64_000) socket.send(data);
    };
    socket.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) { play(data); return; }
      const event = JSON.parse(data) as LiveEvent;
      if (event.type === "error") { handler.current(event); fail(event.message); return; }
      if (event.type === "ready") ready = true;
      if (event.type === "working") tools++;
      if (event.type === "step") tools = Math.max(0, tools - 1);
      if (event.type === "interrupted") hush();
      settle();
      handler.current(event);
    };
    socket.onclose = () => fail(ready ? "The call ended. Start again to continue." : "Couldn’t reach the server. Check your connection and try again.");
  }, [mode, stop]);

  const mute = useCallback((on: boolean) => { call.current?.mute(on); setMuted(on); }, []);

  // Never leave a microphone open behind the owner's back.
  useEffect(() => {
    const hide = () => { if (document.hidden && call.current) stop("The call ended when you left this screen."); };
    const leave = () => stop();
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", leave);
      call.current?.close();
      call.current = null;
    };
  }, [stop]);

  return { phase, muted, error, level, start, stop, mute };
}
