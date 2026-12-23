// Now and then Gemini writes a tool call into the words of its reply, such as
// "express{arousal:0.2}". This takes it out before it reaches the chat and the
// captions. The words arrive in small pieces, so a piece that may be the start
// of one waits for the next.
const CALL = /(?:\w+:\s*)?\b(?:express|move|remember|forget)\s*\{[^}]*\}\s*/g;
const NAMES = ["express", "move", "remember", "forget"];
/** The start of any tool's name: e, ex, exp and so on. */
const STARTS = NAMES.flatMap((name) => [...name].map((_, i) => name.slice(0, i + 1))).join("|");
const MAYBE = new RegExp(`(?:\\w+:\\s*)?(?:\\b(?:${NAMES.join("|")})\\s*\\{[^}]*|\\b(?:${STARTS})\\s*|\\w+:\\s*|<\\/?\\w*\\s*\\/?)$`);
/** They mostly come first in a reply, after a stray word, so a reply's first word waits until it is whole. */
const FIRST = /^\s*\w+\s*(?:<\/?\w*\s*\/?)?$/;
/** A label some replies start with. */
const LABEL = /^\s*(?:response|reply|answer|baymax)\s*:\s*(?=\S)/i;
/** A web page tag, with the stray word before it when it opens a reply: "text</h1>". */
const TAG = /<\/?[a-z]\w*\s*\/?>/gi;
const FIRST_TAG = /^\s*\w*\s*<\/[a-z]\w*\s*\/?>\s*/i;

export class Tidy {
  private held = "";
  private fresh = true;

  /** Gives back the words that are safe to show. */
  add(piece: string): string {
    let text = (this.held + piece).replace(CALL, "");
    if (this.fresh) text = text.replace(FIRST_TAG, "").replace(LABEL, "");
    text = text.replace(TAG, "");
    const at = this.fresh && FIRST.test(text) ? 0 : text.search(MAYBE);
    this.held = at < 0 ? "" : text.slice(at);
    if (at !== 0 && text.trim()) this.fresh = false;
    return at < 0 ? text : text.slice(0, at);
  }

  /** The reply is over: gives back what was still waiting, unless it was half a tool call. */
  end(): string {
    const rest = this.held.includes("{") ? "" : this.held;
    this.held = "";
    this.fresh = true;
    return rest;
  }
}
