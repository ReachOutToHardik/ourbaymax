// Care tools: the on-screen pain scale and the breathing exercise.

export const PAIN_SCALE_TOOL = {
  name: "show_pain_scale",
  description:
    "Shows a 0 to 10 pain scale with faces on the user's screen so they can tap how much it hurts. Use it whenever the user mentions pain, an injury or feeling unwell. " +
    "Ask the question out loud too. Their choice comes back to you as a message.",
  parameters: {
    type: "object",
    properties: { question: { type: "string", description: 'The question shown above the scale, such as "How much does your knee hurt?"' } },
  },
};

export type BreathStep = { phase: "in" | "hold" | "out" | "rest"; seconds: number };

export const BREATH_PATTERNS: Record<string, { label: string; steps: BreathStep[] }> = {
  calm: { label: "Calm breathing", steps: [{ phase: "in", seconds: 4 }, { phase: "out", seconds: 6 }] },
  box: { label: "Box breathing", steps: [{ phase: "in", seconds: 4 }, { phase: "hold", seconds: 4 }, { phase: "out", seconds: 4 }, { phase: "rest", seconds: 4 }] },
  "4-7-8": { label: "4-7-8 breathing", steps: [{ phase: "in", seconds: 4 }, { phase: "hold", seconds: 7 }, { phase: "out", seconds: 8 }] },
};

export const BREATHING_TOOL = {
  name: "breathing_exercise",
  description:
    "Starts a guided breathing exercise on the user's screen: your body slowly grows as they breathe in and shrinks as they breathe out, with the words shown. " +
    "Use it when the user is stressed, anxious, panicking, can't sleep, in pain, or asks for it. " +
    'Patterns: "calm" (in 4, out 6, the gentlest), "box" (in 4, hold 4, out 4, hold 4, for focus and stress), "4-7-8" (in 4, hold 7, out 8, for sleep). ' +
    "After calling it, say one short sentence inviting them to breathe with your body, then stay quiet. You will get a message when it ends.",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string", enum: Object.keys(BREATH_PATTERNS), description: 'Default "calm".' },
      cycles: { type: "number", description: "How many breaths, from 2 to 10. Default 5." },
    },
  },
};
