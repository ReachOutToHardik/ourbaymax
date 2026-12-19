// Web search for Baymax. Google's free tier only allows search on the Gemini 2.5 voice model,
// so each question goes to a short side session on that model and its spoken answer comes back as text.

const SEARCH_MODEL = "gemini-2.5-flash-native-audio-latest";

export const SEARCH_TOOL = {
  name: "web_search",
  description:
    "Searches Google for current information that changes over time: weather, news, sports scores, prices, opening times and recent events. Do not use it for general knowledge or advice you already know. " +
    "Call it straight away, without speaking first. You will then say \"Okay, let me search that up for you\", and the result arrives a few seconds later as a message.",
  parameters: {
    type: "object",
    properties: { query: { type: "string", description: "The question to look up, with any place and date it needs." } },
    required: ["query"],
  },
};

export function webSearch(apiKey: string, query: string): Promise<string> {
  const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
  const today = new Date().toString();
  return new Promise((resolve) => {
    let text = "";
    let settled = false;
    const ws = new WebSocket(url);
    const finish = (out: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      resolve(out);
    };
    const timer = setTimeout(() => finish(text.trim() || "The search took too long. Say you could not find it right now."), 30000);
    ws.onopen = () =>
      ws.send(
        JSON.stringify({
          setup: {
            model: `models/${SEARCH_MODEL}`,
            generationConfig: { responseModalities: ["AUDIO"] },
            systemInstruction: {
              parts: [{ text: `You are a search helper. Always use Google Search. Then answer in at most three short, factual sentences with the key numbers, dates and places. Now is ${today}.` }],
            },
            tools: [{ googleSearch: {} }],
            outputAudioTranscription: {},
          },
        }),
      );
    ws.onmessage = async (e) => {
      const m = JSON.parse(typeof e.data === "string" ? e.data : await (e.data as Blob).text());
      if (m.setupComplete) ws.send(JSON.stringify({ realtimeInput: { text: query } }));
      const sc = m.serverContent;
      if (sc?.outputTranscription?.text) text += sc.outputTranscription.text;
      if (sc?.turnComplete) finish(text.trim() || "The search found nothing useful.");
    };
    ws.onclose = (e) => {
      if (/quota/i.test(e.reason)) finish("Search is not available right now because the free Google search limit has been used up. Tell the user, and offer what you know instead.");
      else finish(text.trim() || "The search could not be completed. Tell the user you could not look it up right now.");
    };
  });
}
