// Slows speech down without making the voice deeper. Gemini talks quickly and
// takes little notice of being asked to slow down, so the sound itself is
// stretched: short slices are laid down a little further apart, each placed
// where its wave lines up best with the one before (known as WSOLA).

const HOP = 360; // 15 ms at 24 kHz: how much sound each slice adds
const SEEK = 150; // how far either way a slice may move to line up

export class Slow {
  private input = new Float32Array(0);
  /** Where the last slice was taken from, or -1 before the first. */
  private last = -1;
  private at = 0;

  /** `speed` 1 is as spoken, 0.85 is slower. */
  constructor(private speed: number) {}

  /** Takes sound as it arrives and gives back what is ready to play. */
  push(more: Float32Array): Float32Array {
    const joined = new Float32Array(this.input.length + more.length);
    joined.set(this.input);
    joined.set(more, this.input.length);
    this.input = joined;
    const out: number[] = [];
    if (this.last < 0) {
      if (joined.length < 2 * HOP) return new Float32Array(0);
      for (let i = 0; i < HOP; i++) out.push(joined[i]);
      this.last = 0;
      this.at = 0;
    }
    for (;;) {
      const next = this.at + HOP * this.speed;
      if (Math.round(next) + SEEK + 2 * HOP > joined.length) break;
      this.at = next;
      // What would have come next, and the place near the new slice that is most like it.
      const from = this.last + HOP;
      const middle = Math.round(next);
      let best = middle;
      let score = -Infinity;
      for (let place = Math.max(0, middle - SEEK); place <= middle + SEEK; place += 2) {
        let same = 0;
        let power = 1e-6;
        for (let i = 0; i < HOP; i += 3) {
          same += joined[from + i] * joined[place + i];
          power += joined[place + i] ** 2;
        }
        const s = same / Math.sqrt(power);
        if (s > score) {
          score = s;
          best = place;
        }
      }
      for (let i = 0; i < HOP; i++) {
        const t = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / HOP);
        out.push(joined[from + i] * (1 - t) + joined[best + i] * t);
      }
      this.last = best;
    }
    // Forget sound that is no longer needed.
    const drop = Math.max(0, Math.min(this.last, Math.floor(this.at) - SEEK));
    if (drop > 24000) {
      this.input = joined.slice(drop);
      this.last -= drop;
      this.at -= drop;
    }
    return Float32Array.from(out);
  }

  /** The speech has ended: gives back the last few milliseconds and starts afresh. */
  end(): Float32Array {
    const rest = this.last < 0 ? this.input : this.input.slice(this.last + HOP);
    this.reset();
    return rest;
  }

  reset() {
    this.input = new Float32Array(0);
    this.last = -1;
    this.at = 0;
  }
}
