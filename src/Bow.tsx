// The pink pixel bow on Baymax's head. It is drawn by hand on a tiny canvas,
// scaled up without smoothing, and pinned to the head's place in 3D, so it
// turns, tilts and leans with the head. The loops flutter, the ribbons sway,
// and it hops when Baymax talks or is touched.
import { useEffect, useRef, type RefObject } from "react";
import type { Touch } from "./baymax";

/** One frame's numbers from visi, by shader name (see visi-patch.ts). */
type Pose = Record<string, number[]>;
type FaceCanvas = HTMLCanvasElement & { onVisiFrame?: (pose: Pose, dt: number) => void };

const COLOURS: Record<string, string> = { o: "#8a2a52", p: "#ff86b3", l: "#ffb9d3", w: "#fff4f8", d: "#e55a90" };

/** The left loop, widest side first. The right one is its mirror. */
const LOOP = [
  ".oooo.....",
  "olllpoo...",
  "olwlpppoo.",
  "olwpppppdo",
  "ollppppddo",
  "olppppdddo",
  "olpppppddo",
  "olppppppdo",
  "opppppdoo.",
  "oppddoo...",
  ".oooo.....",
];
const KNOT = [".ooooo.", "ollppdo", "olwppdo", "olpppdo", "olpppdo", "oppdddo", ".ooooo."];
/** The left ribbon, top row first. */
const RIBBON = ["...oppo", "..oppdo", "..oppdo", ".oppdo.", ".oppdo.", "opoodo.", ".o..o.."];

/** The tiny canvas, with room round the bow for the flutter and the sparkles. */
const W = 37;
const H = 29;
const MID = { x: 18, y: 12 };
/** Drawn at this many frames a second, for a pixel-art feel. Its place on the head still moves smoothly. */
const FPS = 14;
/** How wide the bow is, as a share of the head's size. */
const SIZE = 0.6;
/** Where it sits: how far to the side, how far up, and how far it leans, on a head 1 unit in half-size. */
const SPOT = { x: 0.47, y: 0.9, z: 0.2, lean: 0.36 };

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** `flap` lifts the loops' outer ends, in pixels. `sway` swings the ribbons' ends sideways. */
function drawBow(ctx: CanvasRenderingContext2D, flap: number, sway: number, sparkle: number) {
  ctx.clearRect(0, 0, W, H);
  const dot = (x: number, y: number, key: string) => {
    if (key === ".") return;
    ctx.fillStyle = COLOURS[key];
    ctx.fillRect(x, y, 1, 1);
  };
  for (const side of [-1, 1]) {
    RIBBON.forEach((row, r) =>
      [...row].forEach((key, c) => {
        const swing = Math.round(sway * (r / (RIBBON.length - 1)) ** 1.4);
        dot(MID.x + side * (7 - c) + swing, MID.y + 2 + r, key);
      }),
    );
  }
  for (const side of [-1, 1]) {
    LOOP.forEach((row, r) =>
      [...row].forEach((key, c) => {
        const out = 9 - c; // pixels away from the knot
        dot(MID.x + side * (out + 3), MID.y - 5 + r - Math.round(flap * (out / 9)), key);
      }),
    );
  }
  KNOT.forEach((row, r) => [...row].forEach((key, c) => dot(MID.x - 3 + c, MID.y - 3 + r, key)));

  // Sparkles: little plus signs that pop out and fade.
  if (sparkle > 0) {
    const age = 1 - sparkle;
    for (const [x, y, late] of [[3, 3, 0], [33, 5, 0.2], [29, 24, 0.35], [6, 22, 0.1]]) {
      const t = (age - late) / 0.6;
      if (t < 0 || t > 1) continue;
      const arm = t < 0.25 || t > 0.75 ? 0 : 1;
      ctx.fillStyle = "#fff4f8";
      ctx.fillRect(x, y, 1, 1);
      ctx.fillStyle = "#ffb9d3";
      if (arm) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  }
}

/** Where a point fixed to the head is on screen. The same sums as visi's shader, the other way round. */
function placeOnHead(pose: Pose, width: number, height: number) {
  const [wide, half, pivotY, depth] = pose.uHead;
  const [yaw, pitch, roll] = pose.uTurn;
  const ball = pose.uBall[0];
  const round = smoothstep(0.48, 0.9, ball);
  const moved = smoothstep(0, 0.9, ball);
  const radius = pose.uBallR[0];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;

  const pivot = pivotY * (1 - round);
  const x0 = mix(SPOT.x * wide * pose.uWide[0], SPOT.x * radius, round);
  const y0 = mix(pivotY + (SPOT.y * half - pivotY) * pose.uTall[0], SPOT.y * radius, round) - pivot;
  const z0 = SPOT.z * mix(wide * depth, radius, round);

  // Undo roll, then yaw, then pitch.
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cy = Math.cos(yaw), sy = -Math.sin(yaw);
  const cp = Math.cos(pitch), sp = -Math.sin(pitch);
  const x1 = cr * x0 + sr * y0;
  const y1 = -sr * x0 + cr * y0;
  const x2 = cy * x1 - sy * z0;
  const z2 = sy * x1 + cy * z0;
  const y2 = cp * y1 - sp * z2;

  const sway = pose.uSway[0];
  const px = x2 + mix(sway + pose.uReach[0], 0, moved);
  const py = pivot + y2 + mix(pose.uReach[1], 0, moved) + 0.022 * pose.uWobble[0] * round;

  const dpr = pose.uRes[0] / width || 1;
  const unit = pose.uUnit[0] / dpr;
  const zoom = pose.uZoom[0];
  const root = pose.uBody[0] - 0.13;
  return {
    x: width / 2 + px * zoom * unit,
    y: height / 2 - ((py - root) * zoom + root + pose.uLift[0]) * unit,
    lean: roll,
    turn: cy,
    size: 2 * SIZE * mix(Math.sqrt(wide * half), 0.85 * radius, round) * zoom * unit,
  };
}

export function Bow({ stage, activity, touch }: { stage: RefObject<HTMLDivElement | null>; activity: string; touch: Touch | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const speaking = useRef(false);
  const poke = useRef(0);
  speaking.current = activity === "speaking";

  useEffect(() => {
    if (touch) poke.current = touch.kind === "tickle" ? 1.5 : 1;
  }, [touch]);

  useEffect(() => {
    const el = canvas.current;
    const face = stage.current?.querySelector<FaceCanvas>("canvas:not(.bow)");
    const ctx = el?.getContext("2d");
    if (!el || !face || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");

    let clock = 0;
    let nextDraw = 0;
    let nextFlutter = 2.5;
    let flutter = 0; // 1 as a flutter starts, down to 0
    let sparkle = 0;
    // A spring for the hop, and one for the tilt that trails the head.
    let hop = 0, hopSpeed = 0;
    let tilt = 0, tiltSpeed = 0;
    let lastX = NaN;

    face.onVisiFrame = (pose, dt) => {
      const at = placeOnHead(pose, face.clientWidth, face.clientHeight);
      clock += dt;

      if (poke.current) {
        hopSpeed += 9 * poke.current;
        flutter = 1;
        sparkle = 1;
        poke.current = 0;
      }
      if (clock > nextFlutter) {
        flutter = Math.max(flutter, 0.8);
        if (Math.random() < 0.4) sparkle = 1;
        nextFlutter = clock + (speaking.current ? 1.6 : 3.5) + Math.random() * 3;
        if (speaking.current) hopSpeed += 3;
      }
      flutter = Math.max(0, flutter - dt / 0.9);
      sparkle = Math.max(0, sparkle - dt / 1.1);

      // Small equal steps, so a slow frame cannot throw the springs.
      const speed = dt > 0 && Number.isFinite(lastX) ? (at.x - lastX) / dt / Math.max(at.size, 1) : 0;
      lastX = at.x;
      const steps = Math.max(1, Math.ceil(dt * 120));
      for (let i = 0; i < steps; i++) {
        const h = dt / steps;
        hopSpeed += (-260 * hop - 11 * hopSpeed) * h;
        hop += hopSpeed * h;
        tiltSpeed += (-150 * (tilt + 0.12 * Math.max(-3, Math.min(3, speed))) - 9 * tiltSpeed) * h;
        tilt += tiltSpeed * h;
      }
      if (still.matches) hop = tilt = flutter = sparkle = 0;

      if (clock >= nextDraw) {
        nextDraw = clock + 1 / FPS;
        const rest = still.matches ? 0 : 1;
        const flap = rest * (0.9 * Math.sin(clock * 2.1) + 2.6 * flutter * Math.sin(clock * 24)) + 3 * hop;
        const sway = rest * 1.3 * Math.sin(clock * 1.6 + 0.8) - 7 * tilt;
        drawBow(ctx, Math.max(-3, Math.min(3, flap)), Math.max(-3, Math.min(3, sway)), sparkle);
      }

      // The loops span 25 of the canvas's pixels.
      const scale = at.size / 25;
      const squash = 1 + Math.max(-0.2, Math.min(0.25, hop));
      el.style.opacity = "1";
      el.style.transform =
        `translate(${at.x}px, ${at.y}px) rotate(${at.lean + SPOT.lean + tilt}rad) ` +
        `scale(${scale * (0.8 + 0.2 * at.turn) * (2 - squash)}, ${scale * squash}) translate(${-(MID.x + 0.5)}px, ${-(MID.y + 0.5)}px)`;
    };
    return () => {
      face.onVisiFrame = undefined;
    };
  }, [stage]);

  return <canvas ref={canvas} className="bow" width={W} height={H} aria-hidden="true" />;
}
