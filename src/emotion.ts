// Makes the face act out what Baymax feels: where the eyes look and how fast
// they move, and how the head stretches and squashes. It reads the real feeling
// (the pleasure, arousal and dominance Baymax sets as it talks), so a small
// feeling moves the face a little and a big one a lot.
import { useEffect, useRef, type RefObject } from "react";
import type { VisiState } from "visi-react";

type Numbers = number[];
/** The hooks visi-patch.ts adds to visi's canvas. */
type FaceCanvas = HTMLCanvasElement & {
  /** Before each frame. Returns the glints in the eyes: shift across, shift up, size. */
  beforeVisiFrame?: (state: VisiState, dt: number, voice: number | null) => Numbers;
  /** Changes a number on its way to the shader. */
  adjustVisi?: (name: string, values: Numbers) => Numbers;
};

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const between = (a: number, b: number) => a + Math.random() * (b - a);
const side = () => (Math.random() < 0.5 ? -1 : 1);

const NONE = { joy: 0, fear: 0, anger: 0, sad: 0, curious: 0, calm: 0 };
type Mix = typeof NONE;

/** How much of each emotion is in a feeling, 0 to 1. */
function emotionsIn({ pleasure: p, arousal: a, dominance: d }: { pleasure: number; arousal: number; dominance: number }): Mix {
  // Baymax's feelings are mostly mild, so the low end is lifted.
  const lift = (v: number) => clamp(1.5 * v ** 0.7);
  return {
    joy: lift(clamp(p) * clamp(0.35 + 0.65 * a) * clamp(0.5 + 0.5 * d)),
    fear: lift(clamp(-p) * clamp(a) * clamp(0.5 - 0.5 * d)),
    anger: lift(clamp(-p) * clamp(a) * clamp(0.5 + 0.5 * d)),
    sad: lift(clamp(-p) * clamp(0.3 - a) * clamp(0.6 - 0.4 * d)),
    curious: lift(clamp(p) * clamp(a) * clamp(-d)),
    calm: lift(clamp(p) * clamp(-a)),
  };
}

type Look = { x: number; y: number; hold: number; speed: number };

/** Where the eyes go next: shares of the furthest they travel, right and up positive. */
function nextLook(mix: Mix, activity: string, last: Look): Look {
  if (activity === "thinking" || activity === "working") return { x: (last.x > 0 ? -1 : 1) * between(0.5, 0.9), y: between(0.6, 1), hold: between(0.8, 1.5), speed: 12 };
  // Listening and calm eyes stay with the user most of the time.
  const base = 0.3 + (activity === "listening" ? 0.8 : 0) + 0.4 * mix.calm;
  const choices: [number, () => Look][] = [
    [base, () => (Math.random() < 0.6 ? { x: 0, y: 0, hold: between(1.4, 3), speed: 16 } : { x: between(-0.7, 0.7), y: between(-0.3, 0.5), hold: between(0.5, 1), speed: 16 })],
    [mix.joy, () => ({ x: between(-0.6, 0.6), y: between(0.1, 0.7), hold: between(0.45, 1), speed: 18 })],
    [mix.fear * 1.5, () => ({ x: (last.x > 0 ? -1 : 1) * between(0.6, 1), y: between(-0.3, 0.5), hold: between(0.16, 0.45), speed: 32 })],
    [mix.anger * 1.5, () => ({ x: between(-0.25, 0.25), y: -0.15, hold: between(1.2, 2.4), speed: 22 })],
    [mix.sad * 1.5, () => ({ x: between(-0.6, 0.6), y: between(-0.8, -0.3), hold: between(1.6, 3), speed: 4.5 })],
    [mix.curious * 1.5, () => ({ x: (last.x > 0 ? -1 : 1) * between(0.5, 1), y: between(0.2, 0.9), hold: between(0.6, 1.3), speed: 20 })],
  ];
  let pick = Math.random() * choices.reduce((sum, [share]) => sum + share, 0);
  for (const [share, look] of choices) if ((pick -= share) <= 0) return look();
  return choices[0][1]();
}

/** `steady` keeps the eyes where they were told to look, for "look into my eyes" and breathing. */
export function useEmotions(stage: RefObject<HTMLElement | null>, steady: boolean) {
  const hold = useRef(steady);
  hold.current = steady;

  useEffect(() => {
    const face = stage.current?.querySelector<FaceCanvas>("canvas:not(.bow)");
    if (!face) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");

    let clock = 0;
    const mix: Mix = { ...NONE };
    let feeling = "";
    let look: Look = { x: 0, y: 0, hold: 0, speed: 16 };
    let until = 1;
    const eyes = { x: 0, y: 0 };
    const trail = { x: 0, y: 0 }; // follows the eyes late, for the glints
    let blink = 1; // 0 as a blink starts, 1 once it is over
    let surprise = 0; // the eyes pop wider as a new feeling lands
    let loud = 0;
    let tilt = 0;
    let tiltTo = 1;
    // The head's height and width ride on loose springs, so each change overshoots and wobbles.
    const tall = { at: 1, speed: 0 };
    const wide = { at: 1, speed: 0 };
    const HZ = 2.3 * 2 * Math.PI;
    const LOOSE = 0.28;

    face.beforeVisiFrame = (state, dt, voice) => {
      if (still.matches) return [0, 0, 1];
      clock += dt;
      const now = state.feeling ?? state.restingMood;
      const name = `${now.pleasure},${now.arousal},${now.dominance}`;
      if (name !== feeling) {
        if (feeling) {
          surprise = 1;
          until = Math.min(until, clock + 0.25);
        }
        feeling = name;
      }
      const ease = (rate: number) => 1 - Math.exp(-rate * dt);
      const goal = emotionsIn(now);
      for (const key of Object.keys(mix) as (keyof Mix)[]) mix[key] += (goal[key] - mix[key]) * ease(6);
      surprise *= Math.exp(-4 * dt);
      loud += ((state.activity === "speaking" ? voice ?? 0 : 0) - loud) * ease(18);

      // The eyes jump to a place, rest there, then jump again. A long jump often brings a blink.
      if (hold.current) look = { x: 0, y: 0, hold: 0.3, speed: 16 };
      else if (clock >= until) {
        const next = nextLook(mix, state.activity, look);
        if (Math.hypot(next.x - look.x, next.y - look.y) > 0.8 && mix.fear < 0.4 && Math.random() < 0.45) blink = 0;
        if (Math.random() < 0.5) tiltTo = side();
        look = next;
        until = clock + next.hold;
      }
      eyes.x += (look.x - eyes.x) * ease(look.speed);
      eyes.y += (look.y - eyes.y) * ease(look.speed);
      trail.x += (eyes.x - trail.x) * ease(5);
      trail.y += (eyes.y - trail.y) * ease(5);
      blink = Math.min(1, blink + dt / 0.2);
      tilt += (tiltTo * mix.curious * 0.13 - tilt) * ease(4);

      // Startled stretches tall and thin, happy puffs wide and bounces, sad sinks, cross squashes down.
      const bob = Math.abs(Math.sin(clock * 5.2));
      const wantTall = 1 + 0.14 * mix.fear + 0.05 * mix.curious + mix.joy * (0.07 * bob - 0.02) - 0.1 * mix.sad - 0.09 * mix.anger + 0.07 * loud;
      const wantWide = 1 - 0.08 * mix.fear - 0.02 * mix.curious + mix.joy * (0.08 - 0.05 * bob) + 0.03 * mix.sad + 0.07 * mix.anger - 0.03 * loud;
      const steps = Math.max(1, Math.ceil(dt * 120));
      for (let i = 0; i < steps; i++) {
        const h = dt / steps;
        for (const [spring, want] of [[tall, wantTall], [wide, wantWide]] as const) {
          spring.speed += (HZ * HZ * (want - spring.at) - 2 * LOOSE * HZ * spring.speed) * h;
          spring.at += spring.speed * h;
        }
      }
      // Glints slide late behind the eyes. They swell when happy, and swim when sad, like wet eyes.
      const wet = mix.sad;
      return [
        0.22 * (trail.x - eyes.x) + 0.05 * wet * Math.sin(clock * 5),
        0.22 * (trail.y - eyes.y) + 0.05 * wet * Math.sin(clock * 6.3 + 1),
        1 + 0.25 * mix.joy + 0.2 * mix.curious + 0.4 * wet - 0.25 * mix.anger,
      ];
    };

    let head: Numbers = [0.18, 0.15];
    face.adjustVisi = (name, v) => {
      if (still.matches) return v;
      switch (name) {
        case "uHead":
          head = v;
          return v;
        case "uTurn": // the head goes a little way with the eyes, tips when curious, and hangs a little less than visi has it when sad
          return [v[0] + 0.13 * eyes.x, v[1] + 0.06 * eyes.y + 0.05 * mix.sad, v[2] + tilt];
        case "uGaze":
          return [clamp(v[0] + 0.17 * head[0] * eyes.x, -0.3 * head[0], 0.3 * head[0]), clamp(v[1] + 0.15 * head[1] * eyes.y, (0.12 * mix.sad - 0.13) * head[1], 0.28 * head[1])];
        case "uOpen": {
          const open = blink >= 1 ? 1 : Math.abs(2 * blink - 1);
          return [v[0] * open, v[1] * open];
        }
        case "uEyeForm":
          return [v[0] * (1 + 0.06 * surprise), v[1] * (1 + 0.12 * surprise - 0.2 * mix.fear), v[2], v[3]];
        case "uWide":
          return [clamp(v[0] * wide.at, 0.82, 1.24), v[1] * (1 + 0.4 * (wide.at - 1))];
        case "uTall":
          return [clamp(v[0] * tall.at, 0.8, 1.22)];
        case "uChin": // full cheeks when happy, and while the voice is loud
          return [clamp(v[0] + 0.45 * mix.joy + 0.25 * mix.sad + 0.3 * loud)];
        default:
          return v;
      }
    };
    return () => {
      face.beforeVisiFrame = undefined;
      face.adjustVisi = undefined;
    };
  }, [stage]);
}
