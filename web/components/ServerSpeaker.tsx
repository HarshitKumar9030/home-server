"use client";

import { useEffect, useState } from "react";
import { AudioLines, Mic, Volume2 } from "lucide-react";
import { api } from "./api";
import { Chip, Select } from "./ui/kit";

type Device = { name: string; label: string };
type Settings = { enabled: boolean; source: string; sink: string };
type SpeakerStatus = {
  settings: Settings;
  phase: string;
  installed: boolean;
  gemini: boolean;
  audio_available: boolean;
  sources: Device[];
  sinks: Device[];
};

const route = "/api/ai/speaker";
const options = (devices: Device[]) => devices.map(({ name, label }) => ({ value: name, label }));

export default function ServerSpeaker() {
  const [status, setStatus] = useState<SpeakerStatus>();
  const [source, setSource] = useState<string>();
  const [sink, setSink] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    const refresh = async () => {
      if (busy) return;
      busy = true;
      try {
        const result = await api<SpeakerStatus>(route, { signal: controller.signal });
        if (!result?.settings) throw new Error("Update the Home Server backend to use server speaker mode.");
        setStatus(result);
      } catch (reason) {
        if (!controller.signal.aborted) setError((reason as Error).message);
      } finally { busy = false; }
    };
    void refresh();
    const interval = window.setInterval(refresh, 3500);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, []);

  const enabled = status?.settings.enabled ?? false;
  const input = source ?? (status?.settings.source || status?.sources[0]?.name || "");
  const output = sink ?? (status?.settings.sink || status?.sinks[0]?.name || "");
  const validInput = status?.sources.some((device) => device.name === input);
  const validOutput = status?.sinks.some((device) => device.name === output);

  async function submit(test: boolean) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const settings = { enabled: test ? false : !enabled, source: input, sink: output };
      const result = await api<{ offline?: boolean }>(test ? `${route}/test` : route, { method: test ? "POST" : "PUT", body: JSON.stringify(settings) });
      if (test) setMessage(result.offline
        ? "The sample played with the offline voice. Gemini speech was unavailable."
        : "Gemini voice sample played on the server speaker.");
      const latest = await api<SpeakerStatus>(route);
      if (latest?.settings) setStatus(latest);
    } catch (reason) {
      setError((reason as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <section className="card voice-host" aria-labelledby="voice-host-title">
      <div className="row-gap voice-host-header">
        <AudioLines size={19} />
        <h2 id="voice-host-title">Server speaker</h2>
        <Chip tone={enabled ? "accent" : undefined} role="status">{status?.phase ?? "Checking server"}</Chip>
      </div>
      <p className="muted">Use the microphone and speaker connected to the Ubuntu server. It keeps listening for “Hello” after you close the dashboard.</p>
      {status && !status.installed && <p>Run <code>./deploy/speaker.sh</code> on the server to install local speech support.</p>}
      {status && !status.audio_available && <p className="muted">Ubuntu’s audio session is unavailable. Check PipeWire or PulseAudio on the server.</p>}
      {status && !status.gemini && <p className="muted">Configure the server’s Gemini API key before starting.</p>}
      <div className="voice-host-devices">
        <div>
          <label htmlFor="host-voice-mic"><Mic size={15} /> Microphone</label>
          {enabled ? <p>{status?.sources.find((device) => device.name === input)?.label ?? input}</p>
            : <Select id="host-voice-mic" options={options(status?.sources ?? [])} value={input} onChange={setSource} placeholder="Choose microphone" />}
        </div>
        <div>
          <label htmlFor="host-voice-output"><Volume2 size={15} /> Speaker</label>
          {enabled ? <p>{status?.sinks.find((device) => device.name === output)?.label ?? output}</p>
            : <Select id="host-voice-output" options={options(status?.sinks ?? [])} value={output} onChange={setSink} placeholder="Choose speaker" />}
        </div>
      </div>
      {status?.audio_available && !status.sources.length && <p className="muted">No microphone found. For Bluetooth, select a headset or hands-free profile in Ubuntu.</p>}
      {error && <p className="err" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <div className="row-gap">
        <button className={enabled ? "btn" : "btn primary"} onClick={() => void submit(false)}
          disabled={busy || (!enabled && (!status?.installed || !status.gemini || !validInput || !validOutput))}>
          {enabled ? "Stop server listening" : "Start server listening"}
        </button>
        <button className="btn" onClick={() => void submit(true)}
          disabled={busy || enabled || !status?.installed || !validOutput}>Test server speaker</button>
      </div>
    </section>
  );
}
