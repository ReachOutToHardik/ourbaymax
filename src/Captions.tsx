// Live captions for the desktop widget, paced like professional subtitles.
// - Words appear one at a time at a steady pace, in step with Baymax's voice.
// - Each word fades in gently from a slight blur; nothing bounces.
// - The whole line is laid out in advance (unspoken words are invisible), so text never shifts as it appears.
// - A finished sentence crossfades into the next one.
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { CaptionWord } from "./baymax";

const MAX_WORDS = 14; // a long sentence is shown in pieces of this many words
const LINGER_MS = 3200; // how long the last line stays after Baymax goes quiet
const STEP_MS = 150; // the steady gap between words
const CATCH_UP_MS = 70; // a shorter gap when the voice has run ahead

const EASE = [0.25, 0.1, 0.25, 1] as const; // soft ease, as in film subtitles
const hidden = { opacity: 0, y: 3, filter: "blur(3px)" };
const shownStyle = { opacity: 1, y: 0, filter: "blur(0px)" };

type Props = { id: number; words: CaptionWord[]; clock: () => number; speaking: boolean };

export function Captions({ id, words, clock, speaking }: Props) {
  const [shown, setShown] = useState(0);
  const [visible, setVisible] = useState(false);
  const last = useRef({ id, at: 0, shown: 0 });

  // A new reply starts from its first word.
  if (last.current.id !== id) last.current = { id, at: 0, shown: 0 };

  // Reveal one word at a time: a word is due once the voice reaches it,
  // and due words come out at a steady pace rather than in bursts.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = clock();
      let due = 0;
      while (due < words.length && words[due].at <= now) due++;
      const s = last.current;
      if (s.shown >= due) return;
      const gap = due - s.shown > 3 ? CATCH_UP_MS : STEP_MS;
      const t = performance.now();
      if (t - s.at < gap) return;
      s.at = t;
      s.shown += 1;
      setShown(s.shown);
    }, 30);
    return () => window.clearInterval(timer);
  }, [words, clock, id]);

  useEffect(() => setShown(last.current.shown), [id]);
  // The ref is the truth; state only asks React to draw again. This keeps a new reply from
  // briefly showing the last reply's word count.
  const n = last.current.shown;

  // Show while talking; fade out a little after the voice stops.
  useEffect(() => {
    if (speaking && shown > 0) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(false), LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [speaking, shown, id]);

  // Which piece of which sentence holds the word being spoken.
  const cur = Math.max(0, n - 1);
  let start = 0;
  let end = words.length;
  for (let i = 0; i < words.length - 1; i++) {
    if (!/[.!?…]["')\]]*$/.test(words[i].word)) continue;
    if (i < cur) start = i + 1;
    else {
      end = i + 1;
      break;
    }
  }
  const piece = Math.floor((cur - start) / MAX_WORDS);
  const from = start + piece * MAX_WORDS;
  const line = words.slice(from, Math.min(end, from + MAX_WORDS));
  const key = `${id}-${from}`;

  return (
    <div className="captions" aria-live="polite">
      <AnimatePresence mode="popLayout" initial={false}>
        {visible && n > 0 && line.length > 0 && (
          <motion.p
            key={key}
            className="caption-line"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, y: -6, filter: "blur(2px)", transition: { duration: 0.5, ease: EASE } }}
            transition={{ duration: 0.35, ease: EASE }}
          >
            {line.map((w, i) => (
              <motion.span
                key={i}
                className="caption-word"
                initial={hidden}
                animate={from + i < n ? shownStyle : hidden}
                transition={{ duration: 0.55, ease: EASE }}
              >
                {w.word}
              </motion.span>
            ))}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
