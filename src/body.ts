// The "move" tool: lets Baymax look where it is asked and move its body.
import { ACCENT_NAMES, type AccentName } from "visi-react";

/** Places on the screen Baymax can look at. App.tsx maps each to an element. */
export const SCREEN_SPOTS = ["chat", "mic", "text-box"] as const;
export type ScreenSpot = (typeof SCREEN_SPOTS)[number];
export type Vec = { x: number; y: number };
/** null means follow the mouse pointer. */
export type Gaze = Vec | ScreenSpot | null;

/** Directions, as visi turns: x to the viewer's right, y up, each from -1 to 1. */
const DIRECTIONS: Record<string, Vec> = {
  user: { x: 0, y: 0 },
  left: { x: -0.85, y: 0 },
  right: { x: 0.85, y: 0 },
  up: { x: 0, y: 0.8 },
  down: { x: 0, y: -0.8 },
  "up-left": { x: -0.7, y: 0.6 },
  "up-right": { x: 0.7, y: 0.6 },
  "down-left": { x: -0.7, y: -0.6 },
  "down-right": { x: 0.7, y: -0.6 },
};

export const LOOKS = [...Object.keys(DIRECTIONS), "away", ...SCREEN_SPOTS, "pointer"];

/** Gestures visi plays while listening. While speaking, all of them play. */
export const LISTENING_GESTURES: string[] = ["soft-nod", "shake", "tilt", "glance"];

export const MOVE_TOOL = {
  name: "move",
  description:
    "Moves your head, eyes and body on the user's screen. The user sees it at once. " +
    "Call it whenever the user asks you to look somewhere or do something with your body, and do exactly what they ask: " +
    '"look into my eyes" or "look at me" is look "user"; "look left" is look "left" (the user\'s left as they face you); "look at the chat" is look "chat"; ' +
    '"nod" or "say yes with your head" is gesture "hard-nod"; "shake your head" is gesture "shake"; "tilt your head" is gesture "tilt"; ' +
    '"curl up", "roll into a ball" or "go to sleep" is form "ball"; "wake up" or "stand up" is form "figure". ' +
    "You may also use it on your own when it feels natural, such as looking at the user when you say something caring. " +
    "Call it before you speak, then reply out loud as usual. You can combine it with express.",
  parameters: {
    type: "object",
    properties: {
      look: {
        type: "string",
        enum: LOOKS,
        description:
          '"user" looks straight into the user\'s eyes. The directions are from the user\'s point of view. ' +
          '"away" looks off to one side, as if shy or thinking. "chat" is the conversation on the screen, "mic" the microphone button, "text-box" the typing box. ' +
          '"pointer" goes back to following the user\'s mouse.',
      },
      seconds: {
        type: "number",
        description: "How long to keep looking there before going back to following the mouse, from 1 to 60. Default 8. Use 0 to keep looking until told otherwise.",
      },
      gesture: {
        type: "string",
        enum: [...ACCENT_NAMES],
        description: "One movement of the head or body, made as you start speaking.",
      },
      form: {
        type: "string",
        enum: ["figure", "ball"],
        description: '"ball" curls you up into a ball. "figure" brings you back to your usual shape.',
      },
    },
  },
};

export type MoveInput = { look?: string; seconds?: number; gesture?: string; form?: string };

export function gazeFor(look: string): Gaze | undefined {
  if (look === "pointer") return null;
  if ((SCREEN_SPOTS as readonly string[]).includes(look)) return look as ScreenSpot;
  if (look === "away") return { x: Math.random() < 0.5 ? -0.8 : 0.8, y: -0.25 };
  return DIRECTIONS[look];
}

export function isGesture(name: unknown): name is AccentName {
  return typeof name === "string" && (ACCENT_NAMES as readonly string[]).includes(name);
}
