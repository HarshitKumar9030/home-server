"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize, Minimize, Music2, Pause, Play, RotateCw, RotateCcw, Volume2, VolumeX, ZoomIn, ZoomOut } from "lucide-react";

import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import VoiceNote from "./ui/voice-note";

type Props = { source: string; name: string; onError: () => void };

function timestamp(time: number) {
  const seconds = Math.floor(time);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const tail = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${tail}` : `${minutes}:${tail}`;
}

export function FileAudioPlayer({ source, name, onError }: Props) {
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState(false);
  return <div className="file-player audio-player">
    <div className="audio-cover" aria-hidden="true"><span><Music2 size={30} strokeWidth={1.35} /></span></div>
    <div className="audio-deck">
      <VoiceNote src={source} duration={0} accent="var(--ss-accent)" size="lg" bars={42}
        volume={volume} muted={muted} onMediaError={onError} onPlaybackError={() => setError(true)} onPlayingChange={(playing) => { if (playing) setError(false); }} aria-label={name} className="audio-waveform" />
      {error && <p role="alert" className="err">Playback couldn’t start. Try again or download the file.</p>}
      <div className="audio-settings">
        <button className="btn ghost icon" type="button" aria-label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)}>
          {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
        <input className="file-player-volume" type="range" aria-label="Volume" min={0} max={1} step={0.05}
          value={muted ? 0 : volume} onChange={(event) => { setVolume(event.currentTarget.valueAsNumber); setMuted(false); }} />
      </div>
    </div>
  </div>;
}

export function FilePlayer({ source, name, onError }: Props) {
  const media = useRef<HTMLMediaElement | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pending, setPending] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [playError, setPlayError] = useState("");
  const reduced = useReducedMotion();
  const seek = (position: number) => {
    if (!media.current || !duration) return;
    const value = Math.min(duration, Math.max(0, position));
    media.current.currentTime = value;
    setTime(value);
  };

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", sync);
    sync();
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  const toggle = async () => {
    const player = media.current;
    if (!player) return;
    setPlayError("");
    if (!player.paused) { player.pause(); return; }
    try { await player.play(); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setPlayError("Playback couldn’t start. Try again or download the file.");
        setPending(false);
      }
    }
  };

  const screen = async () => {
    try {
      if (document.fullscreenElement === frame.current) await document.exitFullscreen();
      else await frame.current?.requestFullscreen?.();
    } catch { setPlayError("Fullscreen couldn’t open."); }
  };

  const events = {
    onPlay: () => setPlaying(true),
    onPlaying: () => { setPending(false); setPlayError(""); },
    onPause: () => { setPlaying(false); setPending(false); },
    onEnded: () => { setPlaying(false); setPending(false); },
    onWaiting: () => setPending(true),
    onCanPlay: () => setPending(false),
    onSeeked: () => setPending(false),
    onTimeUpdate: () => setTime(media.current?.currentTime ?? 0),
    onDurationChange: () => {
      const length = media.current?.duration ?? 0;
      setDuration(Number.isFinite(length) ? length : 0);
    },
    onVolumeChange: () => {
      setVolume(media.current?.volume ?? 1);
      setMuted(media.current?.muted ?? false);
    },
    onError: () => { setPending(false); setPlaying(false); onError(); },
  };

  return <div className="file-player video-player" ref={frame}>
    <div className="video-stage">
      <video ref={(element) => { media.current = element; }} {...events} src={source} aria-label={name} playsInline preload="metadata" />
      {pending && <span className="video-buffering" role="status">Buffering…</span>}
    </div>
    <div className="file-player-controls">
      <div className="file-player-timeline">
        <span>{timestamp(time)}</span>
        <div className="video-scrubber">
          <div className="video-scrubber-track" aria-hidden="true">
            <div style={{ width: `${duration ? Math.min(1, time / duration) * 100 : 0}%` }} />
          </div>
          <input type="range" aria-label="Playback position" aria-valuetext={timestamp(time)} min={0} max={duration || 1}
            step="any" value={Math.min(time, duration)} disabled={!duration}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)} />
        </div>
        <span>{timestamp(duration)}</span>
      </div>
      <div className="video-dock">
        <div className="video-transport">
          <button className="btn ghost icon" type="button" disabled={!duration} onClick={() => seek(time - 10)} aria-label="Back 10 seconds"><RotateCcw size={16} /></button>
          <motion.button className="btn primary icon video-play" type="button" onClick={toggle} aria-label={playing ? "Pause" : "Play"}
            whileTap={reduced ? undefined : { scale: 0.91 }}>
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span key={playing ? "pause" : "play"} initial={{ opacity: 0, scale: reduced ? 1 : 0.76 }} animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>{playing ? <Pause size={18} /> : <Play size={18} />}</motion.span>
            </AnimatePresence>
          </motion.button>
          <button className="btn ghost icon" type="button" disabled={!duration} onClick={() => seek(time + 10)} aria-label="Forward 10 seconds"><RotateCw size={16} /></button>
        </div>
        <div className="video-settings">
        <button className="btn ghost icon" type="button" aria-label={muted ? "Unmute" : "Mute"} onClick={() => {
          if (media.current) media.current.muted = !media.current.muted;
        }}>{muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
        <input className="file-player-volume" type="range" aria-label="Volume" min={0} max={1} step={0.05} value={muted ? 0 : volume}
          onChange={(event) => {
            if (!media.current) return;
            media.current.volume = event.currentTarget.valueAsNumber;
            media.current.muted = false;
          }} />
        {typeof document !== "undefined" && document.fullscreenEnabled && (
          <button className="btn ghost icon end" type="button" onClick={screen} aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}>
            {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        )}
      </div>
      </div>
      {playError && <p className="err" role="alert">{playError}</p>}
    </div>
  </div>;
}

export function FileImageViewer({ source, name, onError }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    if (!stage.current) return;
    const observer = new ResizeObserver(([entry]) => {
      setBounds({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  const sideways = rotation % 180 !== 0;
  const baseWidth = sideways ? natural.height : natural.width;
  const baseHeight = sideways ? natural.width : natural.height;
  const fit = Math.min(1, bounds.width / baseWidth, bounds.height / baseHeight);
  const ready = natural.width > 0 && bounds.width > 0;
  const width = ready ? baseWidth * fit * zoom : 0;
  const height = ready ? baseHeight * fit * zoom : 0;

  return <div className="file-player image-player">
    <div className="file-image-stage" ref={stage} tabIndex={0} aria-label={`Image canvas for ${name}`}>
      {!ready && <p className="muted file-image-loading" role="status">Loading image…</p>}
      <div className="file-image-sheet" style={{ width: Math.max(bounds.width, width), height: Math.max(bounds.height, height) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={source} alt={name} onError={onError}
          onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          style={{ width: sideways ? height : width, height: sideways ? width : height, transform: `translate(-50%, -50%) rotate(${rotation}deg)`, visibility: ready ? "visible" : "hidden" }} />
      </div>
    </div>
    <div className="row-gap file-player-controls image-dock">
      <button className="btn ghost icon" type="button" aria-label="Zoom out" disabled={!ready || zoom <= 1} onClick={() => setZoom((current) => current - 0.5)}><ZoomOut size={16} /></button>
      <span className="muted" role="status">{Math.round(zoom * 100)}%</span>
      <button className="btn ghost icon" type="button" aria-label="Zoom in" disabled={!ready || zoom >= 4} onClick={() => setZoom((current) => current + 0.5)}><ZoomIn size={16} /></button>
      <button className="btn ghost icon" type="button" aria-label="Rotate clockwise" disabled={!ready} onClick={() => setRotation((current) => (current + 90) % 360)}><RotateCw size={16} /></button>
      {ready && <span className="image-dimensions mono muted">{natural.width} × {natural.height}</span>}
      <button className="btn ghost end" type="button" disabled={!ready || (zoom === 1 && rotation === 0)} onClick={() => { setZoom(1); setRotation(0); }}>Reset view</button>
    </div>
  </div>;
}
