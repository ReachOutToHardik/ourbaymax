# Baymax

A voice AI companion with a live face. Built by Hardik Joshi.

- **Voice brain:** Gemini Live (`gemini-3.1-flash-live-preview`), talking straight to Google's Live WebSocket.
- **Face and behaviour:** [visi](https://github.com/joshkim456/visi) (`visi-react`). Baymax listens, thinks and speaks on screen, and the model picks its feelings and gestures through visi's `express` tool.

## What Baymax can do

- **A cute look of its own:** a soft white marshmallow with pink cheeks and shiny eyes, and a pink pixel bow that flutters, sways and hops. The eyes glance, dart and smile, and the face stretches and squashes, following what Baymax really feels.
- **Talk** by voice or typing. Baymax speaks Hinglish by default; ask for only English or only Hindi to switch. Typed messages wait until Baymax finishes speaking instead of cutting it off.
- **Move on command:** "look into my eyes", "look left", "look at the chat", "nod", "shake your head", "curl up into a ball", "wake up".
- **Remember you** between sessions: your name, health notes, medicines, likes. See and delete memories with the Memory button.
- **Pain scale:** mention pain and a 0–10 scale of faces appears to tap.
- **Breathing exercise:** the Breathe button (or ask). Baymax's body grows as you breathe in and shrinks as you breathe out.
- **Live info:** weather, news, scores and prices through Google Search. Baymax says "Okay, let me search that up for you" first.
- **Timers and reminders:** "remind me in 20 minutes", "5 baje yaad dilana to call mom". They count down on screen and go off even when Baymax is asleep, as long as the app is open. Any missed while it was closed show up next time.
- **Your laptop (desktop app only):** volume, screen brightness, and play, pause, next and previous for any video or music: "volume thoda kam karo", "pause the lecture".
- **Touch:** click its head to pat it, click its body to poke it, click fast to tickle it.

## Run it

Desktop app: double-click **Baymax** on your Desktop.

- Opens as a see-through **widget** that floats over other windows. Drag the top bar to move it. Drag the bottom-right corner, or press the S / M / L button, to resize it.
- The expand button switches to a normal window with the full chat; the **Widget** button switches back.

In a browser while developing:

```powershell
npm install
npm run dev
```

Then open http://localhost:5173 in Chrome or Edge.

Rebuild the desktop app after changes:

```powershell
npm run package
```

## Android app (ready, not built yet)

The `android/` folder is a Capacitor app with a home-screen widget: tap Baymax's face on your home screen and the app opens already listening. On the phone, Baymax stops listening when you leave the app.

To build it you need the Android SDK (Android Studio, or the command-line tools) and then:

```powershell
npm run build; npx cap sync android
cd android; .\gradlew assembleDebug
```

The APK lands in `android/app/build/outputs/apk/debug/`. Your Gemini key is built into it, so don't share the APK.

## Settings

`.env.local` holds the Gemini key, model and voice (see `.env.example`). The key is built into the app, so keep it on your own computer and don't share or publish it.

Search uses the older `gemini-2.5-flash-native-audio-latest` model because Google's free tier blocks search on the newer ones.

## Files

- `src/persona.ts`: Baymax's personality.
- `visi-patch.ts`: small changes made to visi as the app is built (dark eyes, cheeks, the marshmallow figure). If visi is updated and a change no longer fits, the build stops and says which.
- `src/look.ts`, `src/Bow.tsx`, `src/emotion.ts`: the colours, the pixel bow, and the eye and face movement for each emotion.
- `electron/laptop.cjs`: volume, brightness and media buttons. `src/timers.ts`: timers and reminders.
- `src/slow.ts`: slows the voice to a teacher's pace without making it deeper. Change `PACE` in `src/audio.ts` for faster or slower.
- `src/tidy.ts`: keeps stray tool calls out of the chat.
- `src/baymax.ts`: links voice, mic, speaker, face and all tools.
- `src/body.ts`, `src/memory.ts`, `src/care.ts`, `src/search.ts`: the move, memory, pain/breathing and search tools.
- `src/live.ts`: the Gemini Live client.
- `src/audio.ts`, `public/mic-worklet.js`: mic capture (16 kHz) and playback (24 kHz).
- `src/App.tsx`, `src/styles.css`: the screen and the widget.
- `electron/`: the desktop app (widget, window, icon).
