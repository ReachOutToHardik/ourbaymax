// Ties the voice session, the microphone, the speaker and the visi face together.
import { createVisi, expressTool, type AccentName, type VisiStore } from "visi-react";
import { LISTENING_GESTURES, MOVE_TOOL, gazeFor, isGesture, type Gaze, type MoveInput } from "./body";
import { Mic, Speaker } from "./audio";
import { CAN_OPEN, OPEN_TOOL, openOnComputer } from "./computer";
import { BREATHING_TOOL, BREATH_PATTERNS, PAIN_SCALE_TOOL, type BreathStep } from "./care";
import { LiveSession, type FunctionCall } from "./live";
import { FORGET_TOOL, REMEMBER_TOOL, addMemory, forgetMemory, loadMemories, saveMemories, type Memory } from "./memory";
import { LOOK, SHAPE } from "./look";
import { GREETING, buildPrompt } from "./persona";
import { SEARCH_TOOL, webSearch } from "./search";
import { CAN_CONTROL, LEVEL_TOOL, MEDIA_TOOL, pressMedia, setLevel } from "./laptop";
import { Tidy } from "./tidy";
import { CANCEL_TIMER_TOOL, TIMER_TOOL, chime, clock, describe, everySecond, findTimers, howLong, loadTimers, makeTimer, saveTimers, type Timer } from "./timers";

export type Line = { who: "you" | "baymax"; text: string };
export type Status = "off" | "connecting" | "on";
export type Breathing = { label: string; phase: BreathStep["phase"]; seconds: number; breath: number; breaths: number };
/** A reminder that has gone off and waits for the user to press OK. */
export type DueTimer = Timer & { missed: boolean };
export type Touch = { kind: "pat" | "poke" | "tickle"; n: number };
/** One spoken word, and when (on the speaker's clock) Baymax says it. */
export type CaptionWord = { word: string; at: number };

export type UiState = {
  status: Status;
  micOn: boolean;
  lines: Line[];
  error: string;
  activity: string;
  gaze: Gaze;
  memories: Memory[];
  painScale: { question: string } | null;
  breathing: Breathing | null;
  touch: Touch | null;
  /** Typed messages waiting for Baymax to finish talking. */
  queued: string[];
  /** Words of Baymax's current reply, for the captions. A new id means a new reply. */
  caption: { id: number; words: CaptionWord[] };
  /** Timers still running, soonest first. */
  timers: Timer[];
  due: DueTimer[];
  /** The time the countdowns are measured from. */
  timerNow: number;
};

const env = import.meta.env;
const API_KEY: string = env.VITE_GEMINI_API_KEY ?? "";
const MODEL: string = env.VITE_GEMINI_MODEL || "gemini-3.1-flash-live-preview";
const VOICE: string = env.VITE_GEMINI_VOICE || "Sulafat";

const TALK_LEVEL = 0.02; // mic loudness that counts as the user talking
const QUIET_MS = 700; // this long below it ends the user's turn
const TOUCH_NUDGE_MS = 12000; // tell Baymax about touches at most this often

/** The visi tool schema, trimmed to what Gemini's function declarations accept. */
function geminiSchema(schema: unknown): unknown {
  const copy = JSON.parse(JSON.stringify(schema));
  delete copy.additionalProperties;
  return copy;
}

export class Baymax {
  readonly visi: VisiStore = createVisi({
    figure: SHAPE,
    restingMood: "warm",
    colours: LOOK,
    spikiness: 0,
  });
  private express = expressTool(this.visi);
  private session?: LiveSession;
  private mic = new Mic();
  private speaker?: Speaker;
  private raf = 0;
  private lastLoud = 0;
  private userTalking = false;
  private awaitingReply = false;
  private searching = 0;
  private activity = "idle";
  private listeners = new Set<() => void>();
  private pendingGestures: AccentName[] = [];
  private gazeTimer = 0;
  private breathTimer = 0;
  private taps: number[] = [];
  private lastNudge = 0;
  private touchTimer = 0;
  /** Messages waiting for Baymax to finish talking, so they never cut it off. */
  private outbox: string[] = [];
  private lastSent = 0;
  /** True from Baymax's first word until Gemini says the turn is over, even through gaps in the audio. */
  private modelTalking = false;

  state: UiState = {
    status: "off",
    micOn: false,
    lines: [],
    error: "",
    activity: "idle",
    gaze: null,
    memories: loadMemories(),
    painScale: null,
    breathing: null,
    touch: null,
    queued: [],
    caption: { id: 0, words: [] },
    timers: loadTimers(),
    due: [],
    timerNow: Date.now(),
  };

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;
  private set(patch: Partial<UiState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  private add(who: Line["who"], text: string) {
    const lines = [...this.state.lines];
    const last = lines[lines.length - 1];
    if (who === "baymax" && !(last?.who === who && last.text.trim())) text = text.replace(/^[\s\[\]{}()<>|:,"']+/, "");
    if (!text) return;
    if (last && last.who === who) lines[lines.length - 1] = { who, text: last.text + text };
    else lines.push({ who, text: text.trimStart() });
    this.set({ lines: lines.slice(-40) });
  }

  /** Starts a fresh line so the next words don't run on from the last. */
  private breakLine(who: Line["who"]) {
    this.set({ lines: [...this.state.lines, { who, text: "" }] });
  }

  /** Puts Baymax's words in the chat and the captions. */
  private showWords(t: string) {
    if (!t) return;
    const last = this.state.lines[this.state.lines.length - 1];
    const fresh = !(last?.who === "baymax" && last.text.trim());
    this.add("baymax", t);
    this.addCaption(t, fresh);
  }

  /** True once Baymax has said something since the user's last message. */
  private answered = false;

  async start() {
    if (this.state.status !== "off") return;
    if (!API_KEY) {
      this.set({ error: "No Gemini key found. Put VITE_GEMINI_API_KEY in .env.local and restart." });
      return;
    }
    this.set({ status: "connecting", error: "" });
    this.speaker = new Speaker();
    await this.speaker.resume();
    this.visi.think();
    this.activity = "thinking";

    const tidy = new Tidy();
    this.session = new LiveSession(
      {
        apiKey: API_KEY,
        model: MODEL,
        voice: VOICE,
        systemPrompt: buildPrompt(this.state.memories.map((m) => m.text), CAN_OPEN),
        tools: [
          { name: this.express.name, description: this.express.description, parameters: geminiSchema(this.express.schema) },
          MOVE_TOOL,
          REMEMBER_TOOL,
          FORGET_TOOL,
          PAIN_SCALE_TOOL,
          BREATHING_TOOL,
          SEARCH_TOOL,
          TIMER_TOOL,
          CANCEL_TIMER_TOOL,
          ...(CAN_CONTROL ? [LEVEL_TOOL, MEDIA_TOOL] : []),
          ...(CAN_OPEN ? [OPEN_TOOL] : []),
        ],
      },
      {
        onReady: async () => {
          this.set({ status: "on" });
          this.awaitingReply = true;
          this.lastSent = performance.now();
          if (this.state.lines.length) this.breakLine("baymax");
          this.answered = false;
          this.session?.sendText(GREETING);
          try {
            await this.mic.start((pcm) => this.session?.sendAudio(pcm));
            this.set({ micOn: true });
          } catch {
            this.set({ error: "Microphone blocked. You can still type to Baymax, or allow the mic and restart." });
          }
        },
        onAudio: (pcm) => {
          this.awaitingReply = false;
          this.modelTalking = this.answered = true;
          this.speaker?.play(pcm);
        },
        onInterrupted: () => {
          // Words Baymax never got to say leave the captions.
          const now = this.captionClock();
          this.set({ caption: { ...this.state.caption, words: this.state.caption.words.filter((w) => w.at <= now) } });
          this.speaker?.stop();
          this.modelTalking = false;
        },
        onTurnComplete: () => {
          this.showWords(tidy.end());
          this.awaitingReply = false;
          this.modelTalking = false;
        },
        onToolCall: (calls: FunctionCall[]) => {
          // Gemini speaks again after a tool answers. Told nothing, it may say the same line twice.
          const note = this.modelTalking || this.answered
            ? " (You have already started this reply out loud. Do not say any of it again. If it was complete, say nothing more.)"
            : " (If your reply is still to come, say it out loud now, once.)";
          return Promise.all(calls.map(async (c) => ({ id: c.id, name: c.name, result: (await this.runTool(c)) + note })));
        },
        onUserText: (t) => {
          this.answered = false;
          this.add("you", t);
        },
        onModelText: (t) => this.showWords(tidy.add(t)),
        onClose: (reason) => {
          this.stop();
          this.set({ error: `${reason} Press Start to talk again.` });
        },
      },
    );
    this.loop();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.session?.close();
    this.session = undefined;
    this.mic.stop();
    this.speaker?.close();
    this.speaker = undefined;
    this.awaitingReply = this.userTalking = false;
    this.searching = 0;
    this.outbox = [];
    this.modelTalking = false;
    this.stopBreathing(false);
    this.visi.feel(null);
    this.visi.idle();
    this.visi.form("figure");
    this.pendingGestures = [];
    this.lookAt(null, 0);
    this.activity = "idle";
    this.set({ status: "off", micOn: false, activity: "idle", painScale: null, queued: [] });
  }

  /** From the phone widget: start talking, or make sure the mic is on if already talking. */
  talk() {
    if (this.state.status === "off") this.start();
    else if (this.mic.muted) this.toggleMic();
  }

  toggleMic() {
    this.mic.muted = !this.mic.muted;
    this.set({ micOn: !this.mic.muted });
  }

  sendText(text: string) {
    const t = text.trim();
    if (!t || !this.session) return;
    this.outbox.push(t);
    this.set({ queued: [...this.state.queued, t] });
    this.flush();
  }

  /** Sends now if Baymax is quiet, or once it has finished speaking. */
  private queue(text: string) {
    this.outbox.push(text);
    this.flush();
  }

  private flush() {
    if (!this.session || !this.outbox.length || this.searching) return;
    // Waits while Baymax talks or is about to, but never more than 20 seconds for a reply that does not come.
    if (this.speaker?.playing || ((this.awaitingReply || this.modelTalking) && performance.now() - this.lastSent < 20000)) return;
    this.lastSent = performance.now();
    const text = this.outbox.shift()!;
    if (this.state.queued[0] === text) {
      // A message the user typed: it joins the chat now that it is sent.
      this.set({ queued: this.state.queued.slice(1) });
      this.breakLine("you");
      this.add("you", text);
    }
    this.breakLine("baymax");
    this.awaitingReply = true;
    this.answered = false;
    this.session.sendText(text);
  }

  /** The speaker's clock, which caption times are measured on. */
  captionClock = () => this.speaker?.now ?? Number.POSITIVE_INFINITY;

  /**
   * Text arrives about when the audio holding it does, so each word is timed to just before the end
   * of the audio queued so far. The captions then show each word as Baymax says it.
   */
  private addCaption(text: string, fresh: boolean) {
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const at = this.speaker ? Math.max(this.speaker.now, this.speaker.queuedUntil - 0.45) : 0;
    const prev = fresh ? [] : this.state.caption.words;
    // Text that ran on from the last chunk without a space joins the last word.
    const joined = !fresh && prev.length && !/^\s/.test(text) ? [{ ...prev[prev.length - 1], word: prev[prev.length - 1].word + words.shift() }] : [];
    const base = joined.length ? prev.slice(0, -1) : prev;
    const next = [...base, ...joined, ...words.map((word, i) => ({ word, at: at + i * 0.12 }))];
    this.set({ caption: { id: fresh ? this.state.caption.id + 1 : this.state.caption.id, words: next } });
  }

  /** Tells Baymax about something that happened on screen, without showing it in the chat. */
  private nudge(note: string) {
    if (this.session) this.queue(note);
  }

  // ---- Tools ----

  private async runTool(c: FunctionCall): Promise<string> {
    const args = (c.args ?? {}) as Record<string, unknown>;
    console.info("[baymax tool]", c.name, JSON.stringify(args));
    switch (c.name) {
      case this.express.name: {
        // A gesture asked for before Baymax starts talking would be dropped by visi, so it waits for the voice.
        const { gesture, ...feeling } = args;
        if (this.state.breathing) return "Your face stays calm during the breathing exercise.";
        const shown = this.express.run(feeling);
        return gesture === undefined ? shown : `${shown} ${this.gesture(gesture)}`;
      }
      case MOVE_TOOL.name:
        return this.move(args as MoveInput);
      case REMEMBER_TOOL.name: {
        const fact = String(args.fact ?? "");
        this.setMemories(addMemory(this.state.memories, fact));
        return `Saved: ${fact}`;
      }
      case FORGET_TOOL.name: {
        const { list, removed } = forgetMemory(this.state.memories, String(args.what ?? ""));
        this.setMemories(list);
        return removed ? `Forgot ${removed} ${removed === 1 ? "memory" : "memories"}.` : "No saved memory matched those words.";
      }
      case PAIN_SCALE_TOOL.name: {
        const question = typeof args.question === "string" && args.question.trim() ? args.question.trim() : "How much does it hurt?";
        this.set({ painScale: { question } });
        return "The pain scale is on screen. Ask your question out loud now. Their answer will come as a message.";
      }
      case BREATHING_TOOL.name:
        return this.startBreathing(String(args.pattern ?? "calm"), Number(args.cycles ?? 5), false);
      case SEARCH_TOOL.name: {
        // Answer straight away so Baymax can say it is searching; the result follows as a message.
        const query = String(args.query ?? "");
        this.searching++;
        webSearch(API_KEY, query).then((found) => {
          this.searching--;
          // The answer goes ahead of anything the user typed meanwhile.
          this.outbox.unshift(`(Search result for "${query}": ${found} Now tell the user the answer in your own short words. Do not say you are searching again.)`);
          this.flush();
        });
        return 'Searching now. It takes a few seconds. Say only "Okay, let me search that up for you." and then stop talking. The result will come to you as a message.';
      }
      case TIMER_TOOL.name: {
        const now = Date.now();
        const made = makeTimer(args, now, this.state.timers.length);
        if (typeof made === "string") return made;
        this.setTimers([...this.state.timers, made]);
        return `Set: ${describe(made, now)}. It works while the Baymax app is open, even after End is pressed.`;
      }
      case CANCEL_TIMER_TOOL.name: {
        const { timers } = this.state;
        const which = String(args.which ?? "").trim();
        const now = Date.now();
        if (!timers.length) return "No timers or reminders are set.";
        const all = timers.map((t) => describe(t, now)).join(", ");
        if (!which) return `Set right now: ${all}.`;
        const hits = findTimers(timers, which);
        if (!hits.length) return `None matches "${which}". Set right now: ${all}. Ask the user which one.`;
        this.setTimers(timers.filter((t) => !hits.includes(t)));
        return `Cancelled ${hits.map((t) => describe(t, now)).join(", ")}.`;
      }
      case CAN_CONTROL && LEVEL_TOOL.name:
      case CAN_CONTROL && MEDIA_TOOL.name: {
        try {
          return c.name === MEDIA_TOOL.name ? await pressMedia(String(args.action ?? "")) : await setLevel(String(args.what ?? ""), String(args.how ?? ""), args.percent as number | undefined);
        } catch {
          return "It did not work. Tell the user something went wrong.";
        }
      }
      case CAN_OPEN && OPEN_TOOL.name: {
        try {
          return await openOnComputer(String(args.kind ?? ""), String(args.target ?? ""));
        } catch {
          return "Could not open it. Tell the user something went wrong.";
        }
      }
      default:
        return `Unknown tool ${c.name}.`;
    }
  }

  private move({ look, seconds, gesture, form }: MoveInput): string {
    const done: string[] = [];
    if (form === "ball" || form === "figure") {
      this.visi.form(form);
      done.push(form === "ball" ? "Curled up into a ball." : "Back in your usual shape.");
    }
    if (look) {
      const gaze = gazeFor(look);
      if (gaze === undefined) done.push(`Could not look "${look}".`);
      else {
        const secs = typeof seconds === "number" && Number.isFinite(seconds) ? Math.max(0, Math.min(60, seconds)) : 8;
        this.lookAt(gaze, gaze === null ? 0 : secs);
        done.push(gaze === null ? "Following the mouse again." : `Looking ${look === "user" ? "into the user's eyes" : look}${secs ? ` for ${secs} seconds` : " until told otherwise"}.`);
      }
    }
    if (gesture !== undefined) done.push(this.gesture(gesture));
    return done.join(" ") || "Nothing to do. Give look, gesture or form.";
  }

  private gesture(name: unknown): string {
    if (!isGesture(name)) return `No gesture made: "${String(name)}" is not a gesture.`;
    if (this.visi.state.form === "ball") this.visi.form("figure");
    if (this.canGesture(name)) this.visi.accent(name);
    else this.pendingGestures.push(name);
    return `Making the gesture ${name}.`;
  }

  private canGesture(name: AccentName) {
    return this.activity === "speaking" || (this.activity === "listening" && LISTENING_GESTURES.includes(name));
  }

  private lookAt(gaze: Gaze, seconds: number) {
    clearTimeout(this.gazeTimer);
    this.set({ gaze });
    if (gaze !== null && seconds > 0) this.gazeTimer = window.setTimeout(() => this.set({ gaze: null }), seconds * 1000);
  }

  // ---- Memory ----

  private setMemories(list: Memory[]) {
    saveMemories(list);
    this.set({ memories: list });
  }

  deleteMemory(id: string) {
    this.setMemories(this.state.memories.filter((m) => m.id !== id));
  }

  clearMemories() {
    this.setMemories([]);
  }

  // ---- Timers and reminders ----

  private setTimers(list: Timer[]) {
    const timers = [...list].sort((a, b) => a.at - b.at);
    saveTimers(timers);
    this.set({ timers, timerNow: Date.now() });
  }

  cancelTimer(id: string) {
    this.setTimers(this.state.timers.filter((t) => t.id !== id));
  }

  dismissDue(id: string) {
    this.set({ due: this.state.due.filter((t) => t.id !== id) });
  }

  /** Watches the clock for as long as the page is open, whether or not Baymax is awake. */
  watchTimers(): () => void {
    this.checkTimers();
    return everySecond(() => this.checkTimers());
  }

  private checkTimers() {
    const now = Date.now();
    if (!this.state.timers.length) return;
    const up = this.state.timers.filter((t) => t.at <= now).map((t) => ({ ...t, missed: now - t.at > 60000 }));
    if (!up.length) {
      this.set({ timerNow: now });
      return;
    }
    this.setTimers(this.state.timers.filter((t) => t.at > now));
    this.set({ due: [...this.state.due, ...up] });
    void window.baymaxDesktop?.surface?.();
    // Asleep, Baymax can't say it, so the chime rings for longer.
    chime(this.session ? 1 : 4);
    const what = up.map((t) => `${t.note ? `the reminder "${t.note}"` : "the timer"}${t.missed ? `, which was due ${howLong(now - t.at)} ago at ${clock(t.at)}` : ""}`).join(" and ");
    this.nudge(`(This is not the user speaking: ${what} has just gone off. Tell the user now, in one short, warm sentence.)`);
  }

  // ---- Pain scale ----

  answerPain(n: number) {
    this.set({ painScale: null });
    this.breakLine("you");
    this.add("you", `Pain: ${n} out of 10`);
    this.nudge(`(The user tapped ${n} out of 10 on the pain scale.)`);
  }

  closePain() {
    this.set({ painScale: null });
  }

  // ---- Breathing ----

  /** Runs the exercise. fromButton means the user started it, so Baymax is told. */
  startBreathing(pattern: string, cycles: number, fromButton: boolean): string {
    const p = BREATH_PATTERNS[pattern] ?? BREATH_PATTERNS.calm;
    const breaths = Number.isFinite(cycles) ? Math.round(Math.max(2, Math.min(10, cycles))) : 5;
    this.stopBreathing(false);
    this.set({ painScale: null });
    this.visi.form("figure");
    this.visi.feel("calm", { over: 1.5 });
    this.lookAt({ x: 0, y: 0 }, 0);
    let breath = 1;
    let i = 0;
    const step = () => {
      const s = p.steps[i];
      this.set({ breathing: { label: p.label, phase: s.phase, seconds: s.seconds, breath, breaths } });
      this.breathTimer = window.setTimeout(() => {
        i++;
        if (i === p.steps.length) {
          i = 0;
          breath++;
        }
        if (breath > breaths) this.stopBreathing(true);
        else step();
      }, s.seconds * 1000);
    };
    // A short pause so Baymax can say its one line first.
    this.set({ breathing: { label: p.label, phase: "rest", seconds: 3, breath: 0, breaths } });
    this.breathTimer = window.setTimeout(step, 3000);
    const total = 3 + breaths * p.steps.reduce((t, s) => t + s.seconds, 0);
    if (fromButton) this.nudge(`(The user started ${p.label.toLowerCase()} with you: ${breaths} breaths, about ${total} seconds. Say one short sentence inviting them to breathe with your body, then stay quiet.)`);
    return `Started ${p.label.toLowerCase()}: ${breaths} breaths, about ${total} seconds. Say one short sentence inviting them to breathe with your body, then stay quiet until you are told it has ended.`;
  }

  stopBreathing(finished: boolean) {
    clearTimeout(this.breathTimer);
    if (!this.state.breathing) return;
    this.set({ breathing: null });
    this.visi.feel(null);
    this.lookAt(null, 0);
    if (finished) this.nudge("(The breathing exercise has ended. Gently ask how they feel now.)");
    else if (this.session) this.nudge("(The user stopped the breathing exercise early.)");
  }

  // ---- Touch ----

  /** The user tapped Baymax. y is how far down the figure they tapped, 0 at the top to 1 at the bottom. */
  touch(y: number) {
    const now = performance.now();
    this.taps = [...this.taps.filter((t) => now - t < 1400), now];
    const kind: Touch["kind"] = this.taps.length >= 3 ? "tickle" : y < 0.4 ? "pat" : "poke";
    this.set({ touch: { kind, n: (this.state.touch?.n ?? 0) + 1 } });
    clearTimeout(this.touchTimer);
    this.touchTimer = window.setTimeout(() => this.set({ touch: null }), 700);

    if (this.state.breathing) return;
    if (this.visi.state.form === "ball") {
      this.visi.form("figure");
      this.visi.feel("startled", { over: 0.2, hold: 0.8 });
      return;
    }
    if (kind === "tickle") this.visi.feel({ pleasure: 0.9, arousal: 0.9, dominance: -0.1 }, { over: 0.2, hold: 2.5 });
    else if (kind === "pat") this.visi.feel("warm", { over: 0.3, hold: 2 });
    else {
      this.visi.feel("startled", { over: 0.2, hold: 0.5 });
      window.setTimeout(() => this.taps.length < 3 && this.visi.feel("delighted", { over: 0.4, hold: 1.5 }), 550);
    }

    const busy = this.speaker?.playing || this.awaitingReply || this.userTalking;
    if (this.session && !busy && now - this.lastNudge > TOUCH_NUDGE_MS && (kind !== "tickle" || this.taps.length === 3)) {
      this.lastNudge = now;
      const what = kind === "tickle" ? "tickled you" : kind === "pat" ? "patted you on the head" : "poked your tummy";
      window.setTimeout(() => this.nudge(`(The user just ${what} on the screen. React in a few playful words.)`), kind === "tickle" ? 600 : 200);
    }
  }

  // ---- Every frame: work out what Baymax is doing and show it on the face ----

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const speaking = this.speaker?.playing ?? false;

    if (!speaking && this.mic.level > TALK_LEVEL) {
      this.lastLoud = now;
      this.userTalking = true;
    } else if (this.userTalking && now - this.lastLoud > QUIET_MS) {
      this.userTalking = false;
      this.awaitingReply = true;
      if (this.activity === "listening" && !this.state.breathing) this.visi.accent("soft-nod");
    }

    let next = "idle";
    if (speaking) next = "speaking";
    else if (this.searching) next = "working";
    else if (this.state.breathing) next = "idle";
    else if (this.userTalking) next = "listening";
    else if (this.awaitingReply) next = "thinking";

    if (next !== this.activity) {
      this.activity = next;
      if (next === "speaking") this.visi.speak();
      else if (next === "working") this.visi.work();
      else if (next === "listening") this.visi.listen();
      else if (next === "thinking") this.visi.think();
      else this.visi.idle();
      this.set({ activity: next });
    }
    if (this.outbox.length) this.flush();
    if (this.pendingGestures.length && this.visi.state.form === "figure" && this.canGesture(this.pendingGestures[0])) {
      const g = this.pendingGestures.shift()!;
      setTimeout(() => this.visi.accent(g), 120);
    }
    if (speaking && this.speaker) this.visi.voice(Math.min(1, this.speaker.level() * 5));
  };
}
