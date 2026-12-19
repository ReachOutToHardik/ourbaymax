// The "open_on_computer" tool: opens apps, websites, folders and searches. Desktop app only.

export const OPEN_TOOL = {
  name: "open_on_computer",
  description:
    "Opens something on the user's Windows computer. Use it when the user asks you to open, launch, start or show an app, website, folder, or a search. " +
    'kind "app" opens an installed app by name (for example "Chrome", "Spotify", "Notepad", "Calculator", "WhatsApp", "VS Code", "Settings"). ' +
    'kind "website" opens a web address; always give a real address, for example "youtube.com" or "mail.google.com". ' +
    'kind "folder" opens Downloads, Documents, Desktop, Pictures, Music, Videos or Home. ' +
    'kind "web_search" opens Google results, and "youtube_search" opens YouTube results, for the words given ("play lo-fi music" is a youtube_search). ' +
    "Call it before you speak, then say in a few words what you opened. You cannot type, click, close apps or change files.",
  parameters: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["app", "website", "folder", "web_search", "youtube_search"] },
      target: { type: "string", description: "The app name, web address, folder name, or search words." },
    },
    required: ["kind", "target"],
  },
};

/** True only inside the Baymax desktop app. The web version never gets this tool. */
export const CAN_OPEN = typeof window !== "undefined" && typeof window.baymaxDesktop?.open === "function";

export async function openOnComputer(kind: string, target: string): Promise<string> {
  if (!window.baymaxDesktop?.open) return "Opening things only works in the Baymax desktop app.";
  return window.baymaxDesktop.open(kind, target);
}
