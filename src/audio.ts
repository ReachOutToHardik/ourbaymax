// Microphone in (16 kHz PCM for Gemini) and speaker out (24 kHz PCM from Gemini).

import { Slow } from "./slow";

/** How fast Baymax talks, as a share of Gemini's own pace. */
const PACE = 0.85;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export class Mic {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  /** Loudness of the last chunk, 0 to about 1. */
  level = 0;
  muted = false;

  async start(onChunk: (pcmBase64: string) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    this.ctx = new AudioContext();
    await this.ctx.audioWorklet.addModule("/mic-worklet.js");
    const source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "mic-capture");
    this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const f = e.data;
      let sum = 0;
      const pcm = new Int16Array(f.length);
      for (let i = 0; i < f.length; i++) {
        const v = Math.max(-1, Math.min(1, f[i]));
        sum += v * v;
        pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
      }
      this.level = this.muted ? 0 : Math.sqrt(sum / f.length);
      if (!this.muted) onChunk(toBase64(new Uint8Array(pcm.buffer)));
    };
    source.connect(this.node);
  }

  stop() {
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.ctx = this.stream = this.node = undefined;
    this.level = 0;
  }
}

export class Speaker {
  private ctx = new AudioContext({ sampleRate: 24000 });
  private analyser = this.ctx.createAnalyser();
  private sources = new Set<AudioBufferSourceNode>();
  private next = 0;
  private buf = new Float32Array(1024);
  private slow = new Slow(PACE);
  private endTimer = 0;

  constructor() {
    this.analyser.fftSize = 1024;
    this.analyser.connect(this.ctx.destination);
  }

  resume() {
    return this.ctx.resume();
  }

  play(pcmBase64: string) {
    const bytes = fromBase64(pcmBase64);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
    this.schedule(this.slow.push(Float32Array.from(pcm, (v) => v / 0x8000)));
    // The last few milliseconds wait for more sound. If none comes, they are played as they are.
    clearTimeout(this.endTimer);
    this.endTimer = window.setTimeout(() => this.schedule(this.slow.end()), 120);
  }

  private schedule(sound: Float32Array) {
    if (!sound.length) return;
    const audio = this.ctx.createBuffer(1, sound.length, 24000);
    audio.getChannelData(0).set(sound);
    const src = this.ctx.createBufferSource();
    src.buffer = audio;
    src.connect(this.analyser);
    const at = Math.max(this.ctx.currentTime + 0.03, this.next);
    src.start(at);
    this.next = at + audio.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  /** Cuts off everything queued, for when the user interrupts. */
  stop() {
    clearTimeout(this.endTimer);
    this.slow.reset();
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {}
    }
    this.sources.clear();
    this.next = 0;
  }

  /** The audio clock now, and when everything queued so far will have played. */
  get now() {
    return this.ctx.currentTime;
  }
  get queuedUntil() {
    return Math.max(this.next, this.ctx.currentTime);
  }

  get playing() {
    return this.sources.size > 0;
  }

  /** Current output loudness, 0 to about 1. */
  level() {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    return Math.sqrt(sum / this.buf.length);
  }

  close() {
    this.stop();
    this.ctx.close();
  }
}
