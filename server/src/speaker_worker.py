"""Headless Home Server audio. Only wake-activated text is sent to the core."""

import base64
import json
import os
import queue
import re
import selectors
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

RATE = 16_000
WAKE = re.compile(r"^hello(?:\s+|$)", re.IGNORECASE)


def report(status):
    print(json.dumps({"status": status}), flush=True)


def stop():
    raise SystemExit(0)


def read_replies(replies):
    pending = b""
    while data := os.read(0, 8192):
        pending += data
        while b"\n" in pending:
            line, pending = pending.split(b"\n", 1)
            replies.put(json.loads(line)["reply"])
    # The parent closed the pipe. This also interrupts capture or playback.
    os.kill(os.getpid(), signal.SIGTERM)


class RequestCapture:
    def __init__(self):
        self.started = None
        self.activity = None
        self.partial = ""
        self.parts = []

    def update(self, now, final, partial):
        if self.started is None:
            wake = WAKE.match(final or "")
            if not wake:
                return None
            self.started = now
            request = final[wake.end():].strip()
            if request:
                self.parts.append(request)
                self.activity = now
            report("Listening for your request")
            return None

        if final:
            self.parts.append(final)
            self.partial = ""
            self.activity = now
        elif partial and partial != self.partial:
            self.partial = partial
            self.activity = now

        if self.activity is None:
            if now - self.started >= 25:
                self.__init__()
                report("Waiting for Hello")
            return None

        # Keep listening across brief pauses. A changing partial indicates
        # speech is still arriving even if Vosk hasn't finalized a segment.
        if now - self.activity < (4 if self.partial else 2.5) and now - self.started < 90:
            return None
        return " ".join(self.parts + ([self.partial] if self.partial else [])).strip()


def gemini_audio(text, key):
    body = {
        "model": "gemini-3.8-flash-lite-tts",
        "input": [{"type": "user_input", "content": [{
            "type": "text", "text": text,
            "annotations": [{"type": "speech_metadata", "style": "Warm, conversational, and clear, with natural pauses."}],
        }]}],
        "response_format": {"type": "audio", "mime_type": "audio/wav"},
        "generation_config": {"speech_config": [{"voice": "Achird"}]},
    }
    request = urllib.request.Request(
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        json.dumps(body).encode(),
        {"Content-Type": "application/json", "x-goog-api-key": key},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        data = json.loads(response.read(8_000_000))
    for step in reversed(data["steps"]):
        if step.get("type") != "model_output":
            continue
        for content in step.get("content", []):
            if content.get("type") == "audio":
                wav = base64.b64decode(content["data"], validate=True)
                if wav[:4] == b"RIFF" and wav[8:12] == b"WAVE":
                    return wav
    raise ValueError("Gemini returned no WAV audio")


def speak(text, sink, playback_timeout=85):
    text = re.sub(r"https?://\S+|\[\[[\d,]+\]\]", "", text)
    text = re.sub(r"[*#`]", "", text).strip()[:1400]
    if not text:
        return
    wav = None
    if key := os.environ.get("GEMINI_API_KEY"):
        report("Preparing voice reply")
        try:
            wav = gemini_audio(text, key)
        except urllib.error.HTTPError as error:
            print(f"Gemini speech returned HTTP {error.code}; using the offline voice.", file=sys.stderr, flush=True)
        except (OSError, ValueError, KeyError, TypeError):
            print("Gemini speech was unavailable; using the offline voice.", file=sys.stderr, flush=True)
    with tempfile.TemporaryFile() as audio:
        if wav:
            audio.write(wav)
        else:
            subprocess.run(
                ["espeak-ng", "-v", "en-us", "-s", "165", "--stdout", "--stdin"],
                input=text.encode(), stdout=audio, check=True, timeout=6,
            )
        audio.seek(0)
        report("Speaking" if wav else "Speaking with offline voice")
        subprocess.run(["paplay", f"--device={sink}"], stdin=audio, check=True, timeout=playback_timeout)


def take_request(model, source):
    from vosk import KaldiRecognizer

    recognizer = KaldiRecognizer(model, RATE)
    request = RequestCapture()
    announced = False
    capture = subprocess.Popen(
        ["parec", "--raw", "--format=s16le", f"--rate={RATE}", "--channels=1",
         "--latency-msec=100", f"--device={source}"],
        stdout=subprocess.PIPE,
    )
    try:
        with selectors.DefaultSelector() as ready:
            ready.register(capture.stdout, selectors.EVENT_READ)
            while True:
                if not ready.select(timeout=15):
                    raise RuntimeError("The microphone stopped delivering audio.")
                audio = os.read(capture.stdout.fileno(), 3200)
                if not audio:
                    raise RuntimeError("The microphone disconnected.")
                if not announced:
                    report("Waiting for Hello")
                    announced = True
                final = None
                partial = ""
                if recognizer.AcceptWaveform(audio):
                    final = json.loads(recognizer.Result()).get("text", "").strip()
                elif request.started is not None:
                    partial = json.loads(recognizer.PartialResult()).get("partial", "").strip()
                was_armed = request.started is not None
                transcript = request.update(time.monotonic(), final, partial)
                if transcript:
                    return transcript
                if was_armed and request.started is None:
                    recognizer.Reset()
    finally:
        capture.terminate()
        try:
            capture.wait(timeout=1)
        except subprocess.TimeoutExpired:
            capture.kill()
            capture.wait()
        capture.stdout.close()


def main():
    model_path, source, sink = sys.argv[1:4]
    if sys.argv[4:] == ["--test"]:
        speak("Hello. Your Home Server speaker is working.", sink, playback_timeout=8)
        return

    signal.signal(signal.SIGTERM, lambda *_: stop())
    replies = queue.Queue()
    threading.Thread(target=read_replies, args=(replies,), daemon=True).start()
    from vosk import Model, SetLogLevel

    SetLogLevel(-1)
    model = Model(model_path)
    while True:
        request = take_request(model, source)
        report("Gemini is thinking")
        print(json.dumps({"request": request}), flush=True)
        reply = replies.get(timeout=55)
        try:
            speak(reply, sink)
        except (OSError, subprocess.SubprocessError):
            print("Speaker playback failed; reopening the microphone.", file=sys.stderr, flush=True)
        time.sleep(0.35)


if __name__ == "__main__":
    main()
