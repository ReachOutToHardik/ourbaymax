// A small client for the Gemini Live API (bidirectional voice over a WebSocket).

export type FunctionCall = { id: string; name: string; args: Record<string, unknown> };

export type LiveSetup = {
  apiKey: string;
  model: string;
  voice: string;
  systemPrompt: string;
  tools: { name: string; description: string; parameters: unknown }[];
};

export type LiveEvents = {
  onReady(): void;
  onAudio(pcmBase64: string): void;
  onInterrupted(): void;
  onTurnComplete(): void;
  onToolCall(calls: FunctionCall[]): Promise<{ id: string; name: string; result: string }[]>;
  onUserText(text: string): void;
  onModelText(text: string): void;
  onClose(reason: string): void;
};

export class LiveSession {
  private ws: WebSocket;
  private closedByUs = false;

  constructor(setup: LiveSetup, private events: LiveEvents) {
    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(setup.apiKey)}`;
    this.ws = new WebSocket(url);
    this.ws.onopen = () =>
      this.send({
        setup: {
          model: `models/${setup.model}`,
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: setup.voice } } },
          },
          systemInstruction: { parts: [{ text: setup.systemPrompt }] },
          tools: [{ functionDeclarations: setup.tools }],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          contextWindowCompression: { slidingWindow: {} },
        },
      });
    this.ws.onmessage = async (e) => {
      const raw = typeof e.data === "string" ? e.data : await (e.data as Blob).text();
      this.handle(JSON.parse(raw));
    };
    this.ws.onclose = (e) => {
      if (!this.closedByUs) this.events.onClose(e.reason || (e.code === 1000 ? "The session ended." : `Connection lost (code ${e.code}).`));
    };
  }

  private send(msg: unknown) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private handle(m: any) {
    if (m.setupComplete) this.events.onReady();
    if (m.toolCall?.functionCalls) {
      this.events.onToolCall(m.toolCall.functionCalls).then((out) =>
        this.send({ toolResponse: { functionResponses: out.map((r) => ({ id: r.id, name: r.name, response: { result: r.result } })) } }),
      );
    }
    const sc = m.serverContent;
    if (sc) {
      if (sc.interrupted) this.events.onInterrupted();
      for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data) this.events.onAudio(p.inlineData.data);
      if (sc.inputTranscription?.text) this.events.onUserText(sc.inputTranscription.text);
      if (sc.outputTranscription?.text) this.events.onModelText(sc.outputTranscription.text);
      if (sc.turnComplete) this.events.onTurnComplete();
    }
    if (m.goAway) this.events.onClose("The session reached its time limit.");
  }

  sendAudio(pcmBase64: string) {
    this.send({ realtimeInput: { audio: { data: pcmBase64, mimeType: "audio/pcm;rate=16000" } } });
  }

  sendText(text: string) {
    this.send({ realtimeInput: { text } });
  }

  close() {
    this.closedByUs = true;
    this.ws.close();
  }
}
