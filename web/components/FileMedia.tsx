"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize, Minimize, Music2, Pause, Play, RotateCw, Volume2, VolumeX, ZoomIn, ZoomOut } from "lucide-react";

type Props = { source: string; name: string; onError: () => void };

function timestamp(time: number) {
  const seconds = Math.floor(time);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const tail = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${tail}` : `${minutes}:${tail}`;
}

export function FilePlayer({ source, name, onError, video }: Props & { video: boolean }) {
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

  return <div className="file-player" ref={frame}>
    {video
      ? <video ref={(element) => { media.current = element; }} {...events} src={source} aria-label={name} playsInline preload="metadata" />
      : <>
        <audio ref={(element) => { media.current = element; }} {...events} src={source} preload="metadata" />
        <div className="file-player-track"><Music2 size={22} aria-hidden="true" /><span>{name}</span></div>
      </>}
    <div className="file-player-controls">
      <div className="file-player-timeline">
        <span>{timestamp(time)}</span>
        <input type="range" aria-label="Playback position" aria-valuetext={timestamp(time)} min={0} max={duration || 1}
          step="any" value={Math.min(time, duration)} disabled={!duration}
          onChange={(event) => {
            if (media.current) media.current.currentTime = event.currentTarget.valueAsNumber;
            setTime(event.currentTarget.valueAsNumber);
          }} />
        <span>{timestamp(duration)}</span>
      </div>
      <div className="row-gap">
        <button className="btn primary icon" type="button" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button className="btn ghost icon" type="button" aria-label={muted ? "Unmute" : "Mute"} onClick={() => {
          if (media.current) media.current.muted = !media.current.muted;
        }}>{muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
        <input className="file-player-volume" type="range" aria-label="Volume" min={0} max={1} step={0.05} value={muted ? 0 : volume}
          onChange={(event) => {
            if (!media.current) return;
            media.current.volume = event.currentTarget.valueAsNumber;
            media.current.muted = false;
          }} />
        <span className="muted" role="status">{pending ? "Buffering…" : ""}</span>
        {video && typeof document !== "undefined" && document.fullscreenEnabled && (
          <button className="btn ghost icon end" type="button" onClick={screen} aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}>
            {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        )}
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

  return <div className="file-player">
    <div className="file-image-stage" ref={stage} tabIndex={0} aria-label={`Image canvas for ${name}`}>
      {!ready && <p className="muted file-image-loading" role="status">Loading image…</p>}
      <div className="file-image-sheet" style={{ width: Math.max(bounds.width, width), height: Math.max(bounds.height, height) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={source} alt={name} onError={onError}
          onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          style={{ width: sideways ? height : width, height: sideways ? width : height, transform: `translate(-50%, -50%) rotate(${rotation}deg)`, visibility: ready ? "visible" : "hidden" }} />
      </div>
    </div>
    <div className="row-gap file-player-controls">
      <button className="btn ghost icon" type="button" aria-label="Zoom out" disabled={!ready || zoom <= 1} onClick={() => setZoom((current) => current - 0.5)}><ZoomOut size={16} /></button>
      <span className="muted" role="status">{Math.round(zoom * 100)}%</span>
      <button className="btn ghost icon" type="button" aria-label="Zoom in" disabled={!ready || zoom >= 4} onClick={() => setZoom((current) => current + 0.5)}><ZoomIn size={16} /></button>
      <button className="btn ghost icon" type="button" aria-label="Rotate clockwise" disabled={!ready} onClick={() => setRotation((current) => (current + 90) % 360)}><RotateCw size={16} /></button>
      <button className="btn ghost end" type="button" disabled={!ready || (zoom === 1 && rotation === 0)} onClick={() => { setZoom(1); setRotation(0); }}>Reset view</button>
    </div>
  </div>;
}
