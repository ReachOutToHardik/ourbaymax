import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type PointerEvent } from "react";
import { Visi, FIGURE_NAMES, type FigureName } from "visi-react";
import { Baymax, type DueTimer } from "./baymax";
import { Bow } from "./Bow";
import { Captions } from "./Captions";
import { useEmotions } from "./emotion";
import { SHAPE } from "./look";
import type { ScreenSpot } from "./body";
import { clock, countdown, type Timer } from "./timers";

const baymax = new Baymax();
/** The desktop widget: Baymax floats on the desktop with a see-through background. */
const WIDGET = new URLSearchParams(location.search).has("widget");
if (WIDGET) document.documentElement.classList.add("widget-mode");

/** Inside the Android app. The home-screen widget calls window.baymaxTalk to start talking. */
const ANDROID = (window as unknown as { Capacitor?: { getPlatform?(): string } }).Capacitor?.getPlatform?.() === "android";
if (ANDROID) {
  (window as unknown as { baymaxTalk: () => void }).baymaxTalk = () => baymax.talk();
  // On the phone, Baymax stops listening as soon as you leave the app.
  document.addEventListener("visibilitychange", () => document.hidden && baymax.stop());
  document.documentElement.classList.add("android");
}

const ACTIVITY_LABEL: Record<string, string> = {
  idle: "Here for you",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  working: "Looking it up",
};

/** Widget sizes the size button steps through. */
const SIZES = [
  { name: "S", label: "Small", width: 260, height: 420 },
  { name: "M", label: "Medium", width: 340, height: 540 },
  { name: "L", label: "Large", width: 460, height: 720 },
];

const PHASE_WORD = { in: "Breathe in", hold: "Hold", out: "Breathe out", rest: "Rest" } as const;

declare global {
  interface Window {
    baymaxDesktop?: {
      setAlwaysOnTop(on: boolean): Promise<boolean>;
      isAlwaysOnTop(): Promise<boolean>;
      setMode(mode: "widget" | "window"): Promise<void>;
      minimize(): Promise<void>;
      resize(width: number, height: number): Promise<{ width: number; height: number }>;
      getSize(): Promise<{ width: number; height: number }>;
      open(kind: string, target: string, dryRun?: boolean): Promise<string>;
      level?(what: string, how: string, percent?: number): Promise<string>;
      media?(action: string): Promise<string>;
      surface?(): Promise<void>;
      close(): Promise<void>;
    };
  }
}

export function App() {
  const s = useSyncExternalStore(baymax.subscribe, baymax.getState);
  const [draft, setDraft] = useState("");
  const [figure, setFigure] = useState<FigureName>(SHAPE);
  const [showMemory, setShowMemory] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [winW, setWinW] = useState(window.innerWidth);
  const log = useRef<HTMLDivElement>(null);
  const micRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const spots: Record<ScreenSpot, { current: Element | null }> = { chat: log, mic: micRef, "text-box": inputRef };
  const target = s.gaze === null ? null : typeof s.gaze === "string" ? spots[s.gaze] : s.gaze;
  const desktop = window.baymaxDesktop;
  useEmotions(bodyRef, target !== null || s.breathing !== null);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [s.lines, s.painScale]);

  useEffect(() => {
    desktop?.isAlwaysOnTop().then(setPinned);
    const onResize = () => setWinW(window.innerWidth);
    window.addEventListener("resize", onResize);
    const stopTimers = baymax.watchTimers();
    return () => {
      stopTimers();
      window.removeEventListener("resize", onResize);
      baymax.stop();
    };
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    baymax.sendText(draft);
    setDraft("");
  }

  function pickFigure(f: FigureName) {
    setFigure(f);
    baymax.visi.character({ figure: f });
  }

  function tap(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    baymax.touch((e.clientY - box.top) / box.height);
  }

  /** Drag the corner grip to resize the widget. */
  function startResize(e: PointerEvent<HTMLDivElement>) {
    if (!desktop) return;
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const from = { x: e.screenX, y: e.screenY, w: window.innerWidth, h: window.innerHeight };
    let frame = 0;
    const move = (ev: globalThis.PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => desktop.resize(from.w + ev.screenX - from.x, from.h + ev.screenY - from.y));
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
  }

  /** Steps through Small, Medium and Large. */
  function nextSize() {
    if (!desktop) return;
    const w = window.innerWidth;
    const i = SIZES.findIndex((z) => z.width >= w - 10);
    const next = SIZES[(i < 0 ? 0 : i + 1) % SIZES.length];
    desktop.resize(next.width, next.height);
  }

  async function togglePin() {
    if (desktop) setPinned(await desktop.setAlwaysOnTop(!pinned));
  }

  const on = s.status === "on";
  const status = s.status === "connecting" ? "Waking up…" : on ? ACTIVITY_LABEL[s.activity] ?? "Here for you" : "Asleep";
  const b = s.breathing;
  const grow = b && (b.phase === "in" || (b.phase === "hold" && b.breath > 0)) ? (b.phase === "in" ? "grow" : "big") : "";
  const stageClass = ["stage", b ? "breathing" : "", grow, s.touch ? `touch-${s.touch.kind}` : ""].join(" ");

  return (
    <div className={`app ${WIDGET ? "widget" : ""} ${on ? "awake" : ""}`}>
      <header>
        <div className="brand">
          <span className={`dot ${s.status} ${s.activity}`} />
          <h1>Baymax</h1>
          <span className="status">{status}</span>
        </div>
        <div className="tools">
          <button
            className={`chip ${WIDGET ? "icon" : ""} ${b ? "on" : ""}`}
            onClick={() => (b ? baymax.stopBreathing(false) : baymax.startBreathing("calm", 5, true))}
            aria-label={b ? "Stop breathing" : "Breathe"}
            title="A guided breathing exercise"
          >
            {WIDGET ? <BreatheIcon /> : b ? "Stop breathing" : "Breathe"}
          </button>
          <div className="pop">
            <button className={`chip ${WIDGET ? "icon" : ""}`} onClick={() => setShowMemory(!showMemory)} aria-expanded={showMemory} aria-label="Memory" title="What Baymax remembers">
              {WIDGET ? <MemoryIcon /> : <>Memory{s.memories.length ? ` · ${s.memories.length}` : ""}</>}
              {WIDGET && s.memories.length > 0 && <i className="badge">{s.memories.length}</i>}
            </button>
            {showMemory && (
              <div className="panel" role="dialog" aria-label="What Baymax remembers">
                <h2>What Baymax remembers</h2>
                {s.memories.length ? (
                  <>
                    <ul>
                      {s.memories.map((m) => (
                        <li key={m.id}>
                          <span>{m.text}</span>
                          <button onClick={() => baymax.deleteMemory(m.id)} aria-label={`Forget: ${m.text}`} title="Forget this">
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                    <button className="forget-all" onClick={() => confirm("Make Baymax forget everything?") && baymax.clearMemories()}>
                      Forget everything
                    </button>
                  </>
                ) : (
                  <p>Nothing yet. Tell Baymax your name, how you feel or what medicines you take, and it will remember next time.</p>
                )}
                <p className="note">Saved only on this computer. Changes take effect next time you press Start.</p>
              </div>
            )}
          </div>
          {desktop && !WIDGET && (
            <button className={`chip ${pinned ? "on" : ""}`} onClick={togglePin} title="Keep Baymax above other windows">
              {pinned ? "Pinned" : "Pin"}
            </button>
          )}
          {desktop && !WIDGET && (
            <button className="chip" onClick={() => desktop.setMode("widget")} title="Float Baymax on your desktop with no background">
              Widget
            </button>
          )}
          {WIDGET && desktop && (
            <>
              <button className="chip icon" onClick={() => desktop.setMode("window")} aria-label="Open as a window" title="Open Baymax in a normal window with the full chat">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" />
                </svg>
              </button>
              <button className="chip icon size" onClick={nextSize} aria-label="Change size" title="Change size: small, medium, large. You can also drag the bottom-right corner.">
                {(SIZES.find((z) => z.width >= winW - 10) ?? SIZES[2]).name}
              </button>
              <button className="chip icon" onClick={() => desktop.minimize()} aria-label="Minimize" title="Minimize">
                –
              </button>
              <button className="chip icon" onClick={() => desktop.close()} aria-label="Close Baymax" title="Close">
                ×
              </button>
            </>
          )}
          <label className="figure">
            <span>Body</span>
            <select value={figure} onChange={(e) => pickFigure(e.target.value as FigureName)}>
              {FIGURE_NAMES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <main>
        <div className={stageClass} style={b ? { ["--breath" as string]: `${b.seconds}s` } : undefined}>
          <div className="body" ref={bodyRef} onPointerDown={tap} title="Tap, pat or tickle Baymax">
            <div className={`puff ${s.activity === "speaking" ? "chatty" : ""}`}>
              <Visi visi={baymax.visi} target={target} label="Baymax, a soft white robot with shiny dark eyes and a pink pixel bow" />
              <Bow stage={bodyRef} activity={s.activity} touch={s.touch} />
            </div>
          </div>
          <Timers timers={s.timers} due={s.due} now={s.timerNow} />
          {WIDGET && !b && on && <Captions id={s.caption.id} words={s.caption.words} clock={baymax.captionClock} speaking={s.activity === "speaking"} />}
          {WIDGET && !on && s.error && <div className="bubble err">{s.error}</div>}
          {b && (
            <div className="breath" aria-live="polite">
              <strong>{b.breath === 0 ? "Get comfortable" : PHASE_WORD[b.phase]}</strong>
              <span>
                {b.label}
                {b.breath > 0 && ` · breath ${b.breath} of ${b.breaths}`}
              </span>
            </div>
          )}
        </div>

        <div className="side">
          <div className="log" ref={log} aria-live="polite">
            {s.lines
              .filter((l) => l.text.trim())
              .map((l, i) => (
                <p key={i} className={l.who}>
                  <b>{l.who === "you" ? "You" : "Baymax"}</b>
                  {l.text}
                </p>
              ))}
            {!s.lines.some((l) => l.text.trim()) && !on && <p className="hint">Press Start and say hello. Baymax listens through your microphone. You can tap, pat or tickle it too.</p>}
          </div>
          {s.painScale && <PainScale question={s.painScale.question} />}
        </div>
      </main>

      {WIDGET && desktop && <div className="grip" onPointerDown={startResize} title="Drag to resize" aria-hidden="true" />}
      <footer>
        {s.error && <p className="error">{s.error}</p>}
        {s.queued.length > 0 && (
          <p className="queued" aria-live="polite">
            Sends when Baymax finishes talking: <span>{s.queued.join(" · ")}</span>
          </p>
        )}
        {!on ? (
          <button className="start" onClick={() => baymax.start()} disabled={s.status === "connecting"}>
            {s.status === "connecting" ? "Waking up…" : "Start talking"}
          </button>
        ) : (
          <div className="bar">
            <button ref={micRef} className={`mic ${s.micOn ? "live" : ""}`} onClick={() => baymax.toggleMic()} aria-pressed={s.micOn} title={s.micOn ? "Mute microphone" : "Unmute microphone"}>
              {s.micOn ? <MicIcon /> : <MicOffIcon />}
            </button>
            <form onSubmit={submit}>
              <input ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Or type to Baymax…" aria-label="Message to Baymax" />
              <button type="submit" disabled={!draft.trim()}>
                Send
              </button>
            </form>
            <button className="end" onClick={() => baymax.stop()}>
              End
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}

/** Running timers as small countdowns, and the reminders that have come due. */
function Timers({ timers, due, now }: { timers: Timer[]; due: DueTimer[]; now: number }) {
  if (!timers.length && !due.length) return null;
  return (
    <div className="timers">
      {due.map((t) => (
        <div key={t.id} className="due" role="alert">
          <span>
            <strong>{t.note || "Time's up!"}</strong>
            <small>{t.missed ? `Missed at ${clock(t.at)}` : clock(t.at)}</small>
          </span>
          <button onClick={() => baymax.dismissDue(t.id)}>OK</button>
        </div>
      ))}
      {timers.map((t) => (
        <div key={t.id} className="timer" title={`Goes off at ${clock(t.at)}`}>
          <b>{countdown(t.at - now)}</b>
          {t.note && <span>{t.note}</span>}
          <button onClick={() => baymax.cancelTimer(t.id)} aria-label={`Cancel ${t.note || "timer"}`} title="Cancel">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

const PAIN_WORDS = ["No pain", "", "Mild", "", "Moderate", "", "Severe", "", "Very severe", "", "Worst possible"];

function PainScale({ question }: { question: string }) {
  return (
    <div className="pain" role="group" aria-label={question}>
      <div className="pain-head">
        <strong>{question}</strong>
        <button onClick={() => baymax.closePain()} aria-label="Close the pain scale">
          ×
        </button>
      </div>
      <div className="pain-row">
        {Array.from({ length: 11 }, (_, n) => (
          <button key={n} onClick={() => baymax.answerPain(n)} style={{ ["--hue" as string]: `${130 - n * 13}` }} aria-label={`${n}${PAIN_WORDS[n] ? `, ${PAIN_WORDS[n]}` : ""}`}>
            <Face n={n} />
            <span>{n}</span>
          </button>
        ))}
      </div>
      <div className="pain-ends">
        <span>No pain</span>
        <span>Worst possible</span>
      </div>
    </div>
  );
}

/** A simple face whose smile turns into a frown as the number rises. */
function Face({ n }: { n: number }) {
  const curve = 6 - n * 1.2; // + smile, - frown
  const brow = n >= 6 ? (n - 5) * 0.8 : 0;
  return (
    <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
      <circle cx="16" cy="16" r="14" fill="hsl(var(--hue) 55% 55%)" />
      <circle cx="11" cy="13" r="1.8" fill="#16181d" />
      <circle cx="21" cy="13" r="1.8" fill="#16181d" />
      {brow > 0 && <path d={`M8 ${9 - brow * 0.3} L13 ${9 + brow * 0.5} M24 ${9 - brow * 0.3} L19 ${9 + brow * 0.5}`} stroke="#16181d" strokeWidth="1.5" strokeLinecap="round" />}
      <path d={`M10 21 Q16 ${21 + curve} 22 21`} stroke="#16181d" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      {n >= 9 && <path d="M23 16 q1 3 0 4" stroke="#9fd0ff" strokeWidth="1.5" fill="none" />}
    </svg>
  );
}

function BreatheIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M2 6h7.5a2 2 0 1 0-2-2M2 10h10a2 2 0 1 1-2 2M2 8h5" />
    </svg>
  );
}

function MemoryIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 2.5h8v11l-4-3-4 3z" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function MicOffIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16" />
    </svg>
  );
}

