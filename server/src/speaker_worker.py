"""Headless Home Server audio. Only wake-activated text is sent to the core."""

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


def speak(text, sink, playback_timeout=85):
    text = re.sub(r"https?://\S+|\[\[[\d,]+\]\]", "", text)
    text = re.sub(r"[*#`]", "", text).strip()[:1400]
    if not text:
        return
    with tempfile.TemporaryFile() as audio:
        subprocess.run(
            ["espeak-ng", "-v", "en-us", "-s", "165", "--stdout", "--stdin"],
            input=text.encode(), stdout=audio, check=True, timeout=6,
        )
        audio.seek(0)
        subprocess.run(["paplay", f"--device={sink}"], stdin=audio, check=True, timeout=playback_timeout)


def take_request(model, source):
    from vosk import KaldiRecognizer

    recognizer = KaldiRecognizer(model, RATE)
    waiting_until = None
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
                if not ready.select(timeout=4):
                    raise RuntimeError("The microphone stopped delivering audio.")
                audio = os.read(capture.stdout.fileno(), 3200)
                if not audio:
                    raise RuntimeError("The microphone disconnected.")
                if not announced:
                    report("Waiting for Hello")
                    announced = True
                if waiting_until is not None and time.monotonic() > waiting_until:
                    waiting_until = None
                    recognizer.Reset()
                    report("Waiting for Hello")
                if not recognizer.AcceptWaveform(audio):
                    continue
                text = json.loads(recognizer.Result()).get("text", "").strip()
                if not text:
                    continue
                if waiting_until is not None:
                    return text
                wake = WAKE.match(text)
                if wake:
                    request = text[wake.end():].strip()
                    if request:
                        return request
                    waiting_until = time.monotonic() + 12
                    report("Listening for your request")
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
        speak("Hello. Your Home Server speaker is working.", sink, playback_timeout=5)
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
        report("Speaking")
        speak(reply, sink)
        time.sleep(0.35)


if __name__ == "__main__":
    main()
