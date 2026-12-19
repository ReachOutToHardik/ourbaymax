// What Baymax remembers about the user, kept in this browser between sessions.

export type Memory = { id: string; text: string; at: number };

const KEY = "baymax.memory.v1";

export function loadMemories(): Memory[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((m) => m && typeof m.text === "string") : [];
  } catch {
    return [];
  }
}

export function saveMemories(list: Memory[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function addMemory(list: Memory[], text: string): Memory[] {
  const t = text.trim().replace(/\s+/g, " ").slice(0, 300);
  if (!t) return list;
  const lower = t.toLowerCase();
  if (list.some((m) => m.text.toLowerCase() === lower)) return list;
  return [...list, { id: Math.random().toString(36).slice(2, 10), text: t, at: Date.now() }].slice(-60);
}

/** Removes memories that contain the words given, or all of them for "everything". */
export function forgetMemory(list: Memory[], what: string): { list: Memory[]; removed: number } {
  const w = what.trim().toLowerCase();
  if (!w) return { list, removed: 0 };
  if (["everything", "all", "all memories"].includes(w)) return { list: [], removed: list.length };
  const keep = list.filter((m) => !m.text.toLowerCase().includes(w));
  return { list: keep, removed: list.length - keep.length };
}

export const REMEMBER_TOOL = {
  name: "remember",
  description:
    "Saves one short fact about the user so you still know it in future conversations. Use it whenever you learn something worth keeping: " +
    "their name (and how to spell or say it), age, family, health problems, injuries, pain levels with the date, medicines and when they take them, allergies, " +
    "how they have been feeling, goals and likes or dislikes. Write it as a plain sentence about the user, for example \"The user's name is Ateia.\" " +
    "Do not save things you already remember. Do not say out loud that you are saving it unless they ask.",
  parameters: {
    type: "object",
    properties: { fact: { type: "string", description: "One short sentence about the user." } },
    required: ["fact"],
  },
};

export const FORGET_TOOL = {
  name: "forget",
  description: 'Deletes saved memories when the user asks you to forget something, or a saved fact is wrong. Give words that appear in the memory, or "everything".',
  parameters: {
    type: "object",
    properties: { what: { type: "string", description: 'Words from the memory to delete, or "everything".' } },
    required: ["what"],
  },
};
