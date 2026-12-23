// How Baymax looks: a soft white body with a blush of pink. Each feeling keeps
// a pastel hint of its own, so a change of mood still shows.
import type { Colours, FeelingName, FigureName } from "visi-react";

/** From the crown of the head down to the base of the body. */
const FEELINGS: Record<FeelingName, string[]> = {
  warm: ["#ffffff", "#fff8f9", "#ffd9e4", "#fff3f6", "#ffd3e0"],
  calm: ["#ffffff", "#fbf9ff", "#eedcf2", "#fbf5fb", "#ecd6ea"],
  curious: ["#ffffff", "#fff9f6", "#ffdfd9", "#fff6f3", "#ffd6dc"],
  unsure: ["#fffdfd", "#f9f4fb", "#e8d9ee", "#f8f1f9", "#e5d1e6"],
  delighted: ["#ffffff", "#fff3f7", "#ffc4d8", "#ffeaf1", "#ffb9d2"],
  startled: ["#ffffff", "#fffaf0", "#ffe2d6", "#fff5ee", "#ffd2d8"],
  angry: ["#fff8f8", "#ffe4e4", "#ffb0b4", "#ffdcde", "#ff9fab"],
  deflated: ["#f8f8fd", "#eeedf8", "#d5d3ea", "#ebe8f5", "#d6cbe2"],
  docile: ["#ffffff", "#fef9fc", "#f8dcea", "#fdf4f9", "#f5d2e4"],
  disdainful: ["#fdfbfc", "#f6eef4", "#e6cedd", "#f3e8ef", "#dfc3d5"],
  neutral: ["#ffffff", "#fcf9fa", "#f3dfe6", "#fbf5f7", "#f0d5df"],
};

export const LOOK: Colours = { feelings: FEELINGS };

/** Baymax's own shape, added to visi by visi-patch.ts, so visi's types do not know it. */
export const SHAPE = "marshmallow" as FigureName;
