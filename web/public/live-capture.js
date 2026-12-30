// Turns microphone audio into 16 kHz mono PCM16, posted every 40 ms, for Gemini Live.
class LiveCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.sum = 0; this.count = 0; this.next = this.step; this.at = 0;
    this.out = new Int16Array(640); this.filled = 0;
  }
  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    for (const sample of input) {
      this.sum += sample; this.count++; this.at++;
      if (this.at < this.next) continue;
      const value = Math.max(-1, Math.min(1, this.sum / this.count));
      this.out[this.filled++] = value * 32767;
      this.sum = 0; this.count = 0; this.next += this.step;
      if (this.next > 1e6) { this.next -= this.at; this.at = 0; }
      if (this.filled === this.out.length) {
        this.port.postMessage(this.out.buffer, [this.out.buffer]);
        this.out = new Int16Array(640); this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor("live-capture", LiveCapture);
