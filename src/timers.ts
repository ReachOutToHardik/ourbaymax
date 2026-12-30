// Timers and reminders. They are kept on this computer, so they survive closing the
// window: one that came due meanwhile is shown the next time Baymax opens.

export type Timer = { id: string; note: string; at: number };

const KEY = "baymax.timers.v1";
const DAY = 24 * 60 * 60 * 1000;
const MOST = 10;

export const TIMER_TOOL = {
  name: "set_timer",
  description:
    "Sets a timer or reminder, for example \"remind me in 20 minutes\", \"5 minute ka timer\", \"5 baje yaad dilana to call mom\". Give either how long from now (hours, minutes, seconds) or the clock time in at, never both. " +
    "Do not work out times yourself: pass on what the user said. It can be at most 24 hours away. If they did not say when, ask. Then confirm the time in a few words.",
  parameters: {
    type: "object",
    properties: {
      hours: { type: "number" },
      minutes: { type: "number" },
      seconds: { type: "number" },
      at: { type: "string", description: 'A clock time as 24-hour "HH:MM", for example "17:00" for 5 pm. The next time the clock shows it is used.' },
      note: { type: "string", description: 'What to remind the user about, in a few words, for example "call mom". Leave out for a plain timer.' },
    },
  },
};

export const CANCEL_TIMER_TOOL = {
  name: "cancel_timer",
  description: 'Cancels timers and reminders. Give words from the reminder, or "all". Leave which out to hear which ones are set, without cancelling any.',
  parameters: {
    type: "object",
    properties: { which: { type: "string", description: 'Words from the reminder, its clock time as "HH:MM", or "all".' } },
  },
};

export function loadTimers(): Timer[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((t) => t && typeof t.id === "string" && typeof t.note === "string" && Number.isFinite(t.at)) : [];
  } catch {
    return [];
  }
}

export function saveTimers(list: Timer[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** "20 minutes", "1 hour 5 minutes", "45 seconds". */
export function howLong(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const parts = [
    [Math.floor(s / 3600), "hour"],
    [Math.floor((s % 3600) / 60), "minute"],
    [s % 60, "second"],
  ] as const;
  // Seconds only matter for short timers.
  const said = parts.filter(([n], i) => n > 0 && (i < 2 || s < 600)).map(([n, word]) => `${n} ${word}${n === 1 ? "" : "s"}`);
  return said.join(" ") || "0 seconds";
}

/** A countdown such as 4:05 or 1:20:00. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

export type TimerInput = { hours?: unknown; minutes?: unknown; seconds?: unknown; at?: unknown; note?: unknown };

/** Works out when a timer is due, or says what is wrong. */
export function makeTimer(input: TimerInput, now: number, already: number): Timer | string {
  if (already >= MOST) return `There are already ${MOST} timers. Ask the user which one to cancel first.`;
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
  const wait = num(input.hours) * 3600000 + num(input.minutes) * 60000 + num(input.seconds) * 1000;
  let at = now + wait;
  if (!wait) {
    const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(input.at ?? ""));
    if (!m || +m[1] > 23 || +m[2] > 59) return "No time was given. Ask the user when.";
    const due = new Date(now);
    due.setHours(+m[1], +m[2], 0, 0);
    if (due.getTime() <= now) due.setDate(due.getDate() + 1);
    at = due.getTime();
  } else if (wait > DAY) return "That is more than 24 hours away, which is the longest you can do. Tell the user.";
  const note = String(input.note ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  return { id: Math.random().toString(36).slice(2, 10), note, at };
}

/** The timers that match the words given. */
export function findTimers(list: Timer[], which: string): Timer[] {
  const w = which.trim().toLowerCase();
  if (["all", "everything", "sab"].includes(w)) return list;
  const hhmm = (at: number) => new Date(at).toTimeString().slice(0, 5);
  const hits = list.filter((t) => hhmm(t.at) === w.padStart(5, "0") || (t.note && (t.note.toLowerCase().includes(w) || w.includes(t.note.toLowerCase()))));
  if (hits.length || !/timer|reminder|alarm/.test(w)) return hits;
  // "the timer" can only mean the one there is, or the one without a note.
  const plain = list.filter((t) => !t.note);
  return list.length === 1 ? list : plain.length === 1 && w.includes("timer") ? plain : [];
}

export const describe = (t: Timer, now: number) => `${t.note ? `"${t.note}"` : "a timer"} at ${clock(t.at)} (in ${howLong(t.at - now)})`;

/** Calls back every second, even while the window is hidden or minimized, when page timers run late. */
export function everySecond(fn: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob(["setInterval(() => postMessage(0), 1000)"], { type: "text/javascript" }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = fn;
    return () => worker.terminate();
  } catch {
    const id = setInterval(fn, 1000);
    return () => clearInterval(id);
  }
}

/** Two soft notes, played `times` times. */
export function chime(times: number) {
  const ctx = new AudioContext();
  void ctx.resume();
  for (let n = 0; n < times; n++) {
    [659.25, 880].forEach((hz, i) => {
      const at = ctx.currentTime + 0.05 + n * 1.5 + i * 0.22;
      const tone = ctx.createOscillator();
      const loud = ctx.createGain();
      tone.frequency.value = hz;
      loud.gain.setValueAtTime(0, at);
      loud.gain.linearRampToValueAtTime(0.22, at + 0.02);
      loud.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
      tone.connect(loud).connect(ctx.destination);
      tone.start(at);
      tone.stop(at + 1);
    });
  }
  setTimeout(() => ctx.close(), times * 1500 + 1500);
}
