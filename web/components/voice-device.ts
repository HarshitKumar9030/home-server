export type VoiceEvent = { type: "ready" | "result" | "end" | "error" | "speech-error" | "spoken" | "paused" | "level" | "setup"; text?: string };

interface Recognition {
  lang: string;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

function device() {
  return window as Window & {
    hsVoicePort?: MessagePort;
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
}

export function voiceCapabilities() {
  const env = device();
  return {
    native: !!env.hsVoicePort,
    microphone: !!(env.hsVoicePort || env.SpeechRecognition || env.webkitSpeechRecognition),
    speaker: !!(env.hsVoicePort || env.speechSynthesis),
  };
}

export function openVoiceDevice(receive: (event: VoiceEvent) => void) {
  const env = device();
  const port = env.hsVoicePort;
  let recognition: Recognition | undefined;
  let speech: SpeechSynthesisUtterance | undefined;
  const handle = (event: MessageEvent<string>) => {
    try { receive(JSON.parse(event.data)); } catch { /* malformed device event */ }
  };
  port?.addEventListener("message", handle);
  port?.start();

  function stop() {
    if (port) port.postMessage(JSON.stringify({ type: "stop" }));
    const current = recognition;
    recognition = undefined;
    current?.abort();
    if (speech) env.speechSynthesis.cancel();
    speech = undefined;
  }

  return {
    download() { port?.postMessage(JSON.stringify({ type: "download" })); },
    listen() {
      if (port) { port.postMessage(JSON.stringify({ type: "listen" })); return; }
      const Recognizer = env.SpeechRecognition ?? env.webkitSpeechRecognition;
      if (!Recognizer) { receive({ type: "error", text: "Speech recognition is unavailable here. Try the updated Android app or a supported browser." }); return; }
      const instance = new Recognizer();
      recognition = instance;
      instance.lang = "en-US";
      instance.onstart = () => { if (recognition === instance) receive({ type: "ready" }); };
      instance.onspeechstart = () => { if (recognition === instance) receive({ type: "level", text: "0.6" }); };
      instance.onspeechend = () => { if (recognition === instance) receive({ type: "level", text: "0" }); };
      instance.onresult = (event) => {
        if (recognition === instance) receive({ type: "result", text: event.results[0]?.[0]?.transcript });
      };
      instance.onerror = ({ error }) => {
        if (recognition !== instance || error === "no-speech") return;
        recognition = undefined;
        receive({ type: "error", text: error === "not-allowed"
          ? "Allow microphone access in your browser and try again."
          : `Speech recognition stopped (${error}). Try the microphone again.` });
      };
      instance.onend = () => {
        if (recognition !== instance) return;
        recognition = undefined;
        receive({ type: "end" });
      };
      try { instance.start(); } catch {
        recognition = undefined;
        receive({ type: "error", text: "Couldn’t start the browser microphone." });
      }
    },
    speak(text: string) {
      if (port) { port.postMessage(JSON.stringify({ type: "speak", text })); return; }
      if (!env.speechSynthesis) { receive({ type: "speech-error", text: "Speech playback is unavailable here." }); return; }
      const sample = new SpeechSynthesisUtterance(text.slice(0, 3500));
      sample.lang = "en-US";
      speech = sample;
      const finish = (failed: boolean) => {
        if (speech !== sample) return;
        speech = undefined;
        receive(failed ? { type: "speech-error", text: "The browser couldn’t play this reply." } : { type: "spoken" });
      };
      sample.onend = () => finish(false);
      sample.onerror = () => finish(true);
      env.speechSynthesis.speak(sample);
    },
    stop,
    close() {
      stop();
      port?.removeEventListener("message", handle);
    },
  };
}

export function afterHello(text: string): string | undefined {
  const match = /^hello(?=$|[\s\p{P}])[\s\p{P}]*(.*)$/iu.exec(text.trim());
  return match?.[1].trim();
}
