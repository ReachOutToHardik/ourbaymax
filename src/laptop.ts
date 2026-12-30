// Tools for the laptop itself: volume, brightness and the media buttons. Desktop app only.

export const LEVEL_TOOL = {
  name: "set_level",
  description:
    "Changes the volume or the screen brightness of the user's laptop. Use it only when the user themself asks, for example \"volume thoda kam karo\", \"awaaz badhao\", \"mute\", \"screen is too bright\", \"brightness 50\". " +
    '"a little" (thoda) is up or down by 10, "a lot" (bahut) by 30. For full volume, set 100. Use "check" to find out the level without changing it. Then say the new level in a few words.',
  parameters: {
    type: "object",
    properties: {
      what: { type: "string", enum: ["volume", "brightness"] },
      how: { type: "string", enum: ["set", "up", "down", "mute", "unmute", "check"], description: "mute and unmute are for the volume only." },
      percent: { type: "number", description: "For set: the new level, 0 to 100. For up and down: how much to change it by. Default 10." },
    },
    required: ["what", "how"],
  },
};

export const MEDIA_TOOL = {
  name: "media",
  description:
    "Presses play, pause, next or previous for the video or music that is open on the user's laptop, in the browser or in an app such as Spotify. Use it only when the user themself asks, for example \"pause the lecture\", \"video roko\", \"play it again\", \"next song\", \"agla gaana\". " +
    "To put on something new, open it with open_on_computer instead. Then say in a few words what happened.",
  parameters: {
    type: "object",
    properties: { action: { type: "string", enum: ["play", "pause", "next", "previous"] } },
    required: ["action"],
  },
};

const desktop = () => (typeof window === "undefined" ? undefined : window.baymaxDesktop);

/** True only inside a desktop app new enough to have these. */
export const CAN_CONTROL = typeof desktop()?.level === "function";

export const setLevel = async (what: string, how: string, percent?: number) => (await desktop()?.level?.(what, how, percent)) ?? "This only works in the Baymax desktop app.";
export const pressMedia = async (action: string) => (await desktop()?.media?.(action)) ?? "This only works in the Baymax desktop app.";
