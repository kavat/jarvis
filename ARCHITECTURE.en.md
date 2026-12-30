# How J.A.R.V.I.S. works

> 🇮🇹 Italiano: [ARCHITECTURE.md](ARCHITECTURE.md) — the two files always say the same thing: if you change one, change the other.

> Architecture guide, written for people who **have never programmed**.
> Derived from reading the real code on **1 December 2026**. If code and document disagree, the code is right: fix the document.
> To install and use Jarvis see `README.en.md` and `AGENTS.en.md`; for the list of every phrase it understands see `COMANDI.en.md`. Here we explain **how it is built inside**.

---

## Index

1. [What Jarvis is, in two minutes](#1-what-jarvis-is-in-two-minutes)
2. [The three parts and the external services](#2-the-three-parts-and-the-external-services)
3. [File map](#3-file-map)
4. [Small glossary](#4-small-glossary)
5. [A complete round trip, step by step](#5-a-complete-round-trip-step-by-step)
6. [The frontend (the page in the browser)](#6-the-frontend-the-page-in-the-browser)
7. [The backend (the Node server)](#7-the-backend-the-node-server)
8. [The Python voice service](#8-the-python-voice-service)
9. [Where the data lives](#9-where-the-data-lives)
10. [Configuration and variables](#10-configuration-and-variables)
11. [The rules that must not be broken](#11-the-rules-that-must-not-be-broken)
12. [Code that exists but is not connected](#12-code-that-exists-but-is-not-connected)
13. [Known limits and fragile points](#13-known-limits-and-fragile-points)
14. [Recipes: how to add something](#14-recipes-how-to-add-something)
15. [If something goes wrong: where to look](#15-if-something-goes-wrong-where-to-look)
16. [If you move Jarvis to a Linux server](#16-if-you-move-jarvis-to-a-linux-server) — 16.1 what gets installed · 16.2 installing · 16.3 first logins · 16.4 daily use · 16.5 problems · 16.6 alternative without Docker

---

## 1. What Jarvis is, in two minutes

Jarvis is a Iron Man-style **personal voice assistant**. You open it in a browser page (Chrome or Edge), click, and you can **talk to it**: it answers out loud, manages your calendar, remembers things about you and reasons about any question using an artificial intelligence.

### An analogy: a small office with four people

| In the office | In Jarvis | Who does it |
|---|---|---|
| **The ears** | listen and transcribe what you say | the browser (`Ears` in `audio.js`) |
| **The mouth** | turns answers into voice | `Mouth` in `audio.js`, helped by the server |
| **The switchboard** | routes requests, keeps the files | the server (`server.mjs`) |
| **The brain** | understands and answers | an external AI (FreeLLMAPI, Ollama or OpenAI) |
| **The secretary** | calendar and notes | `calendar.mjs` and `memoria.mjs` |

The important thing to understand: **Jarvis is not a single program**. It is three programs that talk to each other, plus some external services.

---

## 2. The three parts and the external services

```
┌───────────────────────────── YOUR COMPUTER ───────────────────────────────┐
│                                                                            │
│  ┌──────────────────────┐   HTTP    ┌──────────────────────┐   HTTP       │
│  │  1. BROWSER          │ ────────► │  2. NODE SERVER      │ ──────────┐  │
│  │  the page you see    │ ◄──────── │  server.mjs  :4173   │           │  │
│  │  app.js, audio.js,   │ (also     │  the "switchboard"   │           ▼  │
│  │  scene.js, ...       │  SSE)     └─────────┬────────────┘  ┌───────────┴┐
│  └──────────────────────┘                     │               │ 3. PYTHON  │
│       ▲                                       │ starts and    │ voice :8765│
│       │ microphone, webcam, speakers          └─────────────► │ voice_     │
│                                                  monitors     │ service.py │
│                                                               └────────────┘
└─────────────────────────────────┬──────────────────────────────────────────┘
                                  │ internet (or local network)
        ┌─────────────────────────┼──────────────────────────────┐
        ▼                         ▼                              ▼
  AI brains                Voices (optional)             Other services
  · FreeLLMAPI (:3001)     · ElevenLabs                  · your .ics calendar
  · Ollama (:11434)        · VoiceStudio (:3900)         · Microsoft (edge-tts voice)
  · OpenAI                                               · the browser's speech recognition
```

### The three parts

1. **The browser** shows the 3D graphics, listens to the microphone, plays the voice, recognises simple commands. It is written in JavaScript, **with no build step**: the browser loads the files as they are.
2. **The Node server** (`server.mjs`) is the switchboard. It has no screen: it runs in a terminal (`npm start`) and answers the page's requests. It talks to the AIs, reads the calendar, keeps the memory, and starts the voice service.
3. **The Python service** (`voice_service.py`) does two things: turns text into voice (`edge-tts`) and, if installed, transcribes audio to text (Whisper). It listens **only** on the computer itself (`127.0.0.1`).

### What is "local" and what is not (important for privacy)

Jarvis runs on your computer, **but not everything stays there**:

| What leaves the computer | Towards whom |
|---|---|
| The microphone audio, with the browser's recognition | Google's service (Chrome) or Microsoft's (Edge) |
| The text of your questions, the calendar and the memory (inside the instructions) | the chosen AI (FreeLLMAPI goes through several providers; or OpenAI) |
| Every sentence Jarvis says | Microsoft (`edge-tts`) or ElevenLabs, if configured |
| The code and model for hand recognition | jsDelivr and Google Storage, downloaded at every start |
| A small "is the Internet up?" check every minute | Cloudflare and Google |

If you choose **Ollama** as the brain and do not use paid voices, your questions stay on your computer, but the voice and microphone still use the services above.

---

## 3. File map

### Main folder

| File | What it is for | Where it runs |
|---|---|---|
| `server.mjs` | The switchboard: web server, AI tools, voice, calendar, configuration | Node |
| `cervello-gratis.mjs` | Connection to **FreeLLMAPI** (router of free AIs) | Node |
| `cervello-ollama.mjs` | Connection to **Ollama** (AI on your computer) | Node |
| `memoria.mjs` | Reads and writes the memory in `data/JARVIS-MEMORIA.md` | Node |
| `calendar.mjs` | Reads iCal calendars (`.ics`), including repeating events | Node |
| `calcolo.mjs` | Calculator: answers sums without bothering the AI | Node |
| `lib/scrittura.mjs` | **Atomic** data writes (temporary file + rename), restricted permissions for secrets, `.bak` copy if a JSON is unreadable | Node |
| `lib/validazione.mjs` | Checks on the AI's tools (date, time, duration, title), search and **spoken confirmation** before deleting an appointment | Node |
| `lib/configurazione.mjs` | Rules for saving the configuration (valid addresses, calendar, voice) | Node |
| `lib/voce-locale.mjs` | Local voice without internet, for Mac **and** Linux: `say`, `piper` or `espeak-ng` (`npm run start:veloce`) | Node |
| `lib/youtube.mjs` | Searches videos (official API if `YOUTUBE_API_KEY` is set, otherwise reads the results page) and ranks them | Node |
| `lib/contatti.mjs` | Reads vCard files (.vcf), normalises numbers, finds the contact even with approximate pronunciation | Node |
| `lib/telefono.mjs` | Call backend (Mac / Linux oFono / simulated / none), call state, reading the Mac's Contacts | Node |
| `diagnosi-telefono.mjs` | `npm run telefono:diagnosi`: checks whether the phone is ready | Node |
| `deploy/compose/` (`docker-compose.yml`, `Dockerfile`, `nginx.conf`, `install.sh`, `check.sh`, `update.sh`, `backup.sh`) | **Recommended server installation**: one container each for nginx, Jarvis, FreeLLMAPI, Home Assistant, VoiceStudio, Ollama (see §16) | Docker Compose / Bash |
| `deploy/standalone/install.sh` · `update.sh` · `check.sh` · `backup.sh` · `uninstall.sh` · `stop.sh` (+ shared `deploy/common.sh`) | *Direct* installation (without Docker) on a Linux server, update, check, backup, shutdown (see §16.6) | Bash |
| `lib/servizi.mjs` | Direct links (FreeLLMAPI, Home Assistant, VoiceStudio) shown in the configuration page | JS |
| `lib/think.mjs` | Filters on the AI's reply: removes `<think>…</think>` and the leading «Jarvis:» label | Node |
| `lib/dataora.mjs` | Instantly answers «what day is it / what's the date / what time is it» without the AI | Node |
| `setup.mjs` | Installation: dependencies and Python environment (`npm run setup`) | Node |
| `voice_service.py` | Voice (`edge-tts`) and transcription (Whisper, optional) | Python |
| `index.html` | The skeleton of the page: all the panels and the configuration form | Browser |
| `styles.css` | The look | Browser |
| `app.js` | **The conductor** of the frontend | Browser |
| `audio.js` | Ears (`Ears`), mouth (`Mouth`), sound effects (`sfx`) | Browser |
| `scene.js` | The 3D graphics (Jarvis's orb) | Browser |
| `hand.js` | Hand recognition with the webcam | Browser |
| `window.js` | The draggable holographic windows | Browser |
| `testo.js` | Pure functions on text: `stripThinkTags`, `extractSpeakableSentences`, `isGreetingOnly` | Browser |
| `interfaccia.js` | **Safe** drawing (no `innerHTML`) of the calendar and the model list | Browser |
| `youtube.js` | YouTube player in **one single** holographic window (IFrame Player API), moves to the next result if a video cannot be embedded; **when the video ends the window closes by itself and nothing else starts** | Browser |
| `telefono.js` | Call window, timer, END; during a call Jarvis does not run commands | Browser |
| `comanditelefono.js` | Understands «call *contact*» and yes/no/choice answers | Browser |
| `comanditv.js` | «TV mode»: with the TV on, Jarvis answers only if its name is in the sentence. Turn on with «Jarvis, modalità televisione» or the **TV** button, off with «Jarvis, disattiva la modalità televisione» or the button; the choice survives a page reload | Browser |
| `comandidiagnostica.js` | «Esegui diagnostica» / «stato del sistema» (run diagnostics / system status): recognises the phrase and builds the summary read aloud from the D panel, the server and the agents | Browser |
| `comandiagenti.js` | Voice commands for the agent team («crea una squadra di 3 agenti per…» = create a team of 3 agents for…, «ferma/riprendi/elimina l'agente X», «a che punto sono gli agenti») and the answers to their questions | Browser |
| `agentiui.js` | The content of the **AGENTI** holographic window (safe drawing, `textContent` only) | Browser |
| `lib/agenti.mjs` | The agent engine: missions, agents, bulletin board, questions to the user, saving to disk, resuming after a restart | Node |
| `comandialexa.js` | Understands «tell Alexa …» and picks which phrase to forward to Alexa (only those in the list, unless free mode) | Browser |
| `lib/alexa.mjs` | Checks and cleans `data/alexa.json` (the list of phrases for Alexa) | Node |
| `comandimedia.js` | Voice commands for videos: «play…», pause, resume, volume, next, close | Browser |
| `phrases.js` | Quick "in character" answers (currently **not connected**, see §12) | Browser |
| `package.json` | Name, version, commands (`npm start`, `npm run setup`, `npm test`) | Node |
| `requirements.txt`, `requirements-whisper.txt` | Python libraries (voice / Whisper) | Python |
| `README.md`, `AGENTS.md` (+ `.en.md`) | Instructions for the user and for AI assistants | — |
| `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules` | Pointers to `AGENTS.md` for other tools | — |

### Folders

| Folder | Content |
|---|---|
| `lib/` | Pure backend logic, extracted from `server.mjs` so it can be tested |
| `tests/` | Automatic tests (`npm test`): one file per module, no library to install |
| `data/` | **Your** data and keys. Never goes into git and is never shared (see §9) |
| `assets/`, `music/` | Static files. In `music/` you can put `theme.mp3` (not used today, see §12) |
| `node_modules/` | Libraries downloaded by npm. The only one is `three` (3D graphics) |
| `.venv/` | Python environment created by `npm run setup` |

---

## 4. Small glossary

| Word | Simple meaning |
|---|---|
| **Frontend** | The part you see and touch: the page in the browser |
| **Backend** | The hidden part that works for the page: the server |
| **Server** | A program that stays on and answers requests |
| **API / endpoint** | An "address" on the server where the page asks for something, for example `/api/tts` |
| **HTTP** | The language browser and server use to write to each other |
| **JSON** | A tidy way to write data as text: `{"name": "Mario"}` |
| **SSE (Server-Sent Events)** | The server sends the page one message after another **while** producing them. It lets Jarvis speak before the answer is finished |
| **Streaming** | Receiving one piece at a time instead of waiting for everything |
| **Token / delta** | A small piece of text the AI produces (a few letters). "delta" is the name of the message that carries it |
| **LLM / brain** | The artificial intelligence that writes the answers |
| **System prompt** | The hidden instructions that tell the AI who it is and how to behave (`instructions()` in `server.mjs`) |
| **Tool** | An action the AI can ask to run, for example "add an appointment" |
| **STT** (speech-to-text) | From voice to text (the ears) |
| **TTS** (text-to-speech) | From text to voice (the mouth) |
| **Wake word** | The word that wakes Jarvis: "Jarvis" |
| **Anti-echo** | The rules that stop Jarvis from listening to itself while it speaks |
| **Whisper** | A speech recognition that runs on your computer (optional) |
| **iCal / `.ics`** | The standard calendar format (Google, Apple, Outlook) |
| **ES module** | A JavaScript file that imports other files with `import ... from` |
| **Environment variable** | A setting passed to the program at start, for example `PORT=5000` |
| **`localStorage`** | A small store inside the browser that survives closing it |
| **LAN** | The home network. With `npm run start:lan` other devices can open Jarvis |
| **Fallback** | The "plan B" when plan A does not work |

---

## 5. A complete round trip, step by step

Example: you say **«Jarvis, put dentist tomorrow at 10»**.

```
 1  Microphone ──► Ears (the browser transcribes: "jarvis put dentist tomorrow at 10")
 2             └► onFinal: discards it if Jarvis is speaking (anti-echo)
 3                └► handleVoiceInput: strips the word "jarvis", checks the state
 4                   └► handleIntent: is it a local command (open window, standby...)? NO
 5                      └► streamChatAndSpeak: POST /api/chat/stream  { message, history }
 6   ─────────────────────────────── goes to the server ───────────────────────────────
 7  server: think()
 8     ├─ tryCalc: is it a sum? NO
 9     ├─ reads the memory (.md) and the next 7 days of calendar
10     ├─ builds the instructions (instructions) and picks the brain
11     ├─ the AI answers by asking for the tool add_event(dentist, tomorrow, 10:00)
12     ├─ runTool: validates, saves to data/jarvis.json, sends the updated calendar to the page
13     └─ the AI writes "Done, dentist tomorrow at ten." (in small pieces)
14   ───────────────────── the pieces come back to the page (SSE) ─────────────────────
15  app.js: collects the pieces, as soon as there is a complete sentence → Mouth.say(sentence)
16  Mouth: POST /api/tts → the server creates the mp3 (ElevenLabs, VoiceStudio or free voice)
17  Mouth: plays with Web Audio. The sound level moves the 3D orb
18  End: Jarvis goes back to "LISTENING"
```

### Where time is gained and lost

- **Gained** by speaking sentence by sentence (step 15): Jarvis starts answering before the AI has finished.
- **Lost** before the first piece (steps 8–10: reading memory, calendar and the brain key) and at step 16 (one network round trip per sentence).
- If the free brain is slow, after 15 seconds without a word Jarvis gives up on it and tries another (up to 3 attempts).

---

## 6. The frontend (the page in the browser)

> The voice commands Jarvis understands are in **Italian** (that is the language it listens to). The tables below give the Italian phrase, with its meaning where useful.

### 6.1 How it starts

1. The browser opens `index.html`, which loads `app.js` as a module.
2. `app.js` immediately creates: the 3D scene, the window manager, hand tracking, the mouth and the ears.
3. At the end of the file `boot()` runs: it starts the clock, checks the Internet every 60 seconds, restores the windows, **preloads hand recognition (and turns on the webcam)**, and asks the server for the initial state (`/api/bootstrap`).
4. If no brain is configured, the **Configure** window opens by itself.
5. There is no start screen any more: `avviaAscolto()` turns the microphone on when the page opens (Chrome asks for permission the first time) and audio unlocks at the first gesture of any kind (click, key, touch), or immediately if the site is allowed to play audio.

### 6.2 Jarvis's "states"

There is no real "state machine": there are four switches in `app.js`.

| Variable | `true` when… |
|---|---|
| `awake` | Jarvis is awake and takes commands |
| `sleeping` | it is in standby or paused: it only wakes with «Jarvis» or «svegliati» |
| `busy` | it is already processing a request (new ones are discarded) |
| `speaking` | the voice is speaking |

The label at the top changes accordingly: **STANDBY**, **IN ASCOLTO** (listening), **ELABORO…** (processing), **PARLA** (speaking), **IN PAUSA** (paused). Each also sets `data-mode` on the `<body>`, which the CSS and the 3D scene use to change look.

> Jarvis starts **waiting**: it needs «Ciao Jarvis». Then it is awake and you do not need to repeat it at every sentence. It goes back to waiting if you tell it to (§6.4), if you press PAUSE, or **by itself after 60 seconds without dialogue** (`avviaControlloInattivita` in `app.js`; time in `settings.idleSeconds`, 0 = never; the count stops while Jarvis thinks or speaks).

### 6.3 The ears (`Ears` in `audio.js`)

- **Normal engine**: the browser's speech recognition (Italian, continuous, with provisional results).
- **Backup engine**: after 2 network/service/microphone errors the browser switches to **Whisper**: the page records by itself when it hears a voice (volume threshold), sends the audio to `/api/stt` and receives the text. You can force it with `?stt=whisper` in the address.
- **Only one engine at a time** is used. Never two together.
- The microphone level (the little bar at the bottom) is computed by the browser, not the server.

### 6.4 The anti-echo filter

If Jarvis heard its own voice, it would answer itself forever. The guard in `app.js` (`ears.onFinal` and `onInterim`) discards all speech when:

- `speaking` is true, **or**
- `mouth.busy` is true (audio is playing, queued, or the answer is still arriving), **or**
- less than **1.2 seconds** have passed since Jarvis's last word.

Consequence: while Jarvis thinks or speaks, **you cannot interrupt it by voice**. To stop it press `R`.

### 6.5 The priority funnel: who answers first

```
 Sentence heard
    │
    ▼
 handleVoiceInput ── in standby? ──► listens only for «jarvis» / «svegliati»
    │
    ▼
 handleIntent
    ├─ 1. just a greeting?              → presentJarvis (spoken briefing)
    ├─ 2. enlarge / shrink              → window to the front
    ├─ 3. close window(s)               → closes
    ├─ 4. open/create a window          → creates and turns on the hands
    ├─ 5. hands on/off                  → webcam
    ├─ 6. rest / standby                → puts it in standby
    ├─ 7. rest / standby                → puts in standby
    └─ 8. none of the above             → if not busy, goes to the AI (streamChatAndSpeak)
```

Steps 1–7 are **local**: no network, immediate answer. Only step 8 calls the server. **Golden rule**: never put slow operations before step 8.

### 6.6 Local voice commands (phrases that work)

> The **complete, up-to-date** list of every phrase is in `COMANDI.en.md`; this table shows only the main ones.

The expressions are written in `app.js` as "regex" (text patterns). Almost all must match the **whole sentence**: a normal sentence that happens to contain one of these words does not trigger them.

| You say | What happens |
|---|---|
| «apri / crea / mostra / nuova (una) finestra (di/per/su/con) *topic*» (open / create / show / new window …) | New window. If the topic contains "appunt" or "nota", it is an editable notepad |
| «chiudi la finestra» / «chiudi tutte le finestre» | Closes the front one / all of them |
| «ingrandisci» / «rimpicciolisci la finestra» | Changes the size by a quarter |
| «attiva / accendi le mani» (also «webcam», «telecamera») | Starts hand tracking |
| «disattiva / spegni le mani» | Stops it |
| «riproduci *title*» / «riproduci *title* di *artist*» (also «fai partire», «suona», «fammi sentire», «metti la canzone») | Searches YouTube and plays the best match in the video window (always the same one). If a video cannot be embedded it moves to the next |
| «pausa», «riprendi», «alza / abbassa il volume», «prossimo», «chiudi il video» | Control the open video. While a video plays you can say them without «Jarvis»; any other request needs «Jarvis …» (the microphone also hears the music) |
| «esegui diagnostica», «stato del sistema» (and variants: list in `COMANDI.en.md`) | Opens the diagnostics panel (like the `D` key, with SISTEMA and AGENTI rows; AGENTI says «NON ESISTONO» (none exist) when there are none) and reads the data aloud (when the reading ends the panel closes by itself): panel, `/api/setup`, `/api/net/health`, `/api/voice/health`, agents (`comandidiagnostica.js`, `eseguiDiagnostica` in `app.js`) |
| «riposa», «vai in standby», «buonanotte», «stop ascolto» | Standby |
| «Ciao Jarvis», «ehi», «buongiorno»… | Briefing: greeting, today's appointments, «dimmi pure» (go ahead) |
| «svegliati» or «Jarvis» (in standby) | Wakes up and gives the briefing |

### 6.7 The output voice (`Mouth` in `audio.js`)

1. `say(sentence)` cleans the text (removes `*`, `#`, etc.), puts it in a **queue** and **immediately asks the server for the audio** (so the next sentences are already ready).
2. `next()` takes the sentence at the head of the queue, waits for the audio and plays it with **Web Audio** (volume ×2 plus a compressor that evens out the levels).
3. If `/api/tts` fails, for **that sentence** it uses the browser's voice (`speechSynthesis`).
4. While it speaks, an analyser measures the volume and passes it to the 3D scene: the orb "pulses" with the voice.
5. The queue has an `open` switch: during streaming it stays `true` (so Jarvis knows **more sentences will arrive**). At the end it must be set back to `false` followed by `next()`, otherwise it stays stuck on "PARLA".

The in-memory cache uses the sentence text as key.

### 6.8 Streaming the answer (`streamChatAndSpeak`)

1. Sets `busy` and `mouth.open` to `true`, shows "ELABORO…".
2. Sends `{ message, history }` (last 12 messages) to `/api/chat/stream`.
3. Reads the SSE lines one by one:
   - `waiting` → «IN ATTESA DI…» (waiting for…) in the thinking box, with the seconds ticking (and «NON RISPONDE: RIPROVO CON UN'ALTRA AI (2/3)» if the free brain is slow);
   - `brain` → updates the "CERVELLO" (brain) box at the top;
   - `agenda` → redraws the appointment list;
   - `delta` → accumulates text, removes any `<think>…</think>` blocks, and when it finds a finished sentence (`. ! ? …`) sends it to `Mouth.say`. For long texts without punctuation it cuts at about 320 characters, **always between two words**.
4. At the end of the stream it speaks any leftover piece and saves the exchange in the history (maximum 24 messages).
5. In the `finally` block: `open = false`, `next()`, `busy = false`.

If something goes wrong, a technical message is currently **read aloud** (see §13).

### 6.9 Holographic windows and hands

- `window.js` (`HoloWindowManager`) creates windows with title, text, `+` `−` `×` buttons and a resize handle. They move with the mouse (dragging the header) or with the *pinch* gesture.
- Every change is saved **twice**: in the browser's `localStorage` and on the server (`POST /api/windows` → `data/windows.json`). At start it reloads from the server; if the server does not answer, from the browser.
- `hand.js` uses **MediaPipe** (downloaded from the internet) to find the hand in the video. The index fingertip moves a glowing cursor; thumb and index together form the *pinch*, which "grabs" windows and buttons. To avoid jitter two different thresholds are used for grabbing and releasing.
- With the gesture or the command the cursor highlights the window under the finger and for a moment remembers the last button pointed at, to forgive small tremors.

### 6.10 The 3D scene (`scene.js`)

It draws with **three.js** and a "glow" effect: an orb of connected points. The page tells it what is happening (listening, thinking, voice, microphone level) and it reacts. The only calls `app.js` uses are: `setMode`, `wake`, `setLevel`, `setMic`, `setSpeaking`, `burstSynapses`.

### 6.11 The look

There is **one single look**: holographic blue (orb, windows, panels). There are no alternative themes or commands to change it; the colours live in `styles.css` and in the small styles of `window.js` and `hand.js`.

### 6.12 The keys

| Key | What it does |
|---|---|
| `D` | Shows/hides the **diagnostics** (state, microphone, engine, recording, voice, brain, system, agents — «NON ESISTONO» (none exist) when there are none —, network, last text heard, notes). It also opens by saying «esegui diagnostica» (reads the data aloud, then closes by itself) |
| `T` | Puts the cursor in the bar to **type** to Jarvis instead of speaking |
| `W` | Wakes Jarvis by hand and it says «Sì?» (Yes?) |
| `R` | **Reset**: stops the voice, cancels the answer in progress, clears the history and the subtitles |
| `J` | Opens/closes **Configure** |
| `H` | Turns the webcam for hands on/off |
| Buttons at the bottom | **CONFIGURA**, **PAUSA/RIPRENDI** (stops the microphone and goes to standby), **SCHERMO INTERO** (full screen) |

(There is no `F` or `N` key: the old documents mentioned them by mistake. The label at the bottom now correctly says "J configura · H mani".)

---

**Microphone indicator.** At the bottom left a pill says whether Jarvis can hear you: *IN ASCOLTO* (pulsing white dot), *DÌ «JARVIS»* (standby: it hears but only answers to its name), *STO PARLANDO* (microphone closed against echo), *MIC IN PAUSA* / *MIC NON ATTIVO* / *IN CHIAMATA* (red: not listening). The dot lights up when it hears your voice.

### 6.13 Phone calls (`telefono.js`, `comanditelefono.js`)

You say «Jarvis, chiama *Mario*» (variants: «telefona a», «fai una telefonata a», «chiama Mario a casa / sul cellulare / in ufficio»).

1. `leggiComandoChiamata` (in `comanditelefono.js`) extracts the contact and any number type.
2. The page asks the server `GET /api/telefono/cerca?q=` → the server searches the address book (`lib/contatti.mjs`, tolerates pronunciation errors) and answers `sicuro` (sure), `conferma` («Intendi Mario Rossi?» — Do you mean…?), `scelta` («Mario Rossi oppure Mario Bianchi?» — which one?) or `nessuno` (nobody).
3. If the person has several numbers Jarvis asks which (mobile, home, work).
4. Jarvis says «Chiamo …» (I'm calling…), waits to finish speaking and does `POST /api/telefono/chiama`. The server accepts **only numbers present in the address book**.
5. ONE "TELEFONO" window opens (name, number, timer, END CALL). From then on `inChiamata` is true: microphone paused, video paused, **no command** (voice, keyboard or typed) is run.
6. The page polls `GET /api/telefono/stato` every 2 s. The call ends with END, with the window's ×, or when the phone closes it (not on Mac: there the state is unknown, close it with END). Then Jarvis goes back to standby and says «Chiamata con … terminata» (call with … ended).

Backends (`lib/telefono.mjs`), chosen by `JARVIS_PHONE` or `PHONE_BACKEND` in `data/secrets.json` (`auto`, `mac`, `ofono`, `simulato` = simulated, `nessuno` = none):

| System | How it calls | Preparation |
|---|---|---|
| Mac | `open tel:` towards the iPhone (Continuity); hang up with AppleScript | iPhone: Settings → Phone → Calls on other devices; same Apple ID and Wi-Fi; Contacts and Accessibility permissions for the terminal; `JARVIS_PHONE_CONFERMA=1` if pressing Enter is needed |
| Linux | Bluetooth HFP via oFono (`busctl`) | `sudo apt install ofono`, `sudo systemctl enable --now ofono`, pair the phone with `bluetoothctl` (pair, trust, connect), PipeWire with `bluez5.hfphsp-backend = ofono` |
| Tests | `simulato` | none: fakes a call |

Address book: `data/contatti.vcf` or `data/contatti/*.vcf` (export from iPhone/Contacts or Google Contacts), plus the Mac's Contacts (read in groups every 10 minutes). The default prefix is `+39` (`settings.phoneCountry`). Check: `npm run telefono:diagnosi`.

### 6.14 Alexa («Jarvis, dì ad Alexa …» = tell Alexa) — through Home Assistant

Jarvis does not talk to Amazon directly (there is no official interface to do it from home). It goes through **Home Assistant**, which runs on the same server (installed by `deploy/compose/install.sh`, see §16) and uses the **Alexa Media Player** integration: every Echo becomes a `media_player.*` speaker to which you can send a text phrase, **as if you had said it to Alexa**. No spoken voice, everything behind the scenes.

Path: voice → `comandialexa.js` (recognises «dì ad Alexa …») → `POST /api/alexa/esegui` (the server **checks that the phrase is in the list**) → `lib/homeassistant.mjs` → Home Assistant `media_player.play_media` (`media_content_type: custom`, `media_content_id: <phrase without the word «Alexa»>`) → Alexa.

1. The phrase list lives in `data/alexa.json` (example: `data/alexa.esempio.json`; the installation copies it if missing). Each entry: `quando` (how you say it to Jarvis), `alexa` (the phrase for Alexa), `risposta` (optional reply). It is re-read by itself every 10 s.
2. Optional keys in the file: `"echo": "media_player.salotto"` (which Echo to use if Home Assistant sees more than one; with a single Echo it picks it by itself), `"metodo": "voce"` (old method: Jarvis says «Alexa, …» out loud, without Home Assistant), `"libero": true` (forwards any phrase: dangerous, ask the user to confirm).
3. You say: «Jarvis, dì ad Alexa luci salotto» (or «chiedi ad Alexa…», «manda ad Alexa…»), or the phrase identical to a list entry without naming Alexa. Jarvis answers, sends the command and for ~6 s does not listen (Alexa's reply is not a command).
4. If Home Assistant is not connected or does not see the Echo, Jarvis says so (no silent fallback). `GET /api/alexa/stato` shows connection and speakers; `check.sh` verifies it.

Secrets (never to the browser): `data/secrets.json` → `HA_URL`, `HA_CLIENT_ID`, `HA_REFRESH_TOKEN` (written by `deploy/ha-link.mjs`), or `HA_TOKEN` (long-lived token, to create by hand) and `HA_ALEXA_ENTITY` (optional).

Rules: only phrases in the list; if you speak directly to Alexa («Alexa, accendi la luce») Jarvis stays silent (it would run twice).

**Not verified on a real Echo.** The `play_media … custom` format is the one documented by Alexa Media Player; Home Assistant's automatic setup (`/api/onboarding/*`) was written from documentation, not tried on a real installation: if a step fails the script reports it and you finish from the browser.

### 6.15 The agent team (Jarvis as coordinator)

Jarvis can lead **several agents** working together on a common goal. An agent is a small Jarvis with a name, a role, tasks and **its own AI**: with FreeLLMAPI every agent gets a different AI pinned to it (the model id is written in the request, so agent 1 uses AI 1, agent 2 uses AI 2…; if that one is busy it falls back to any, `auto:fast`). With Ollama or OpenAI everyone uses that brain.

How to use it (by voice or from the **AGENTI** window):

1. «Jarvis, crea una squadra di 3 agenti per *goal*» (or «nuova missione: …»). Jarvis (the coordinator) asks its AI to split the goal into tasks, creates the agents and starts them. One agent only: «crea un agente chiamato Luca per *task*».
2. «Come stanno gli agenti» / «a che punto sono gli agenti» → spoken summary. «Apri gli agenti» / «chiudi gli agenti» → the window (it is one of the holographic windows, always with PAUSA, RIPRENDI, ELIMINA buttons).
3. «Ferma l'agente Luca» / «ferma l'agente 2» · «riprendi l'agente Luca» · «elimina l'agente Luca». Heavy actions ask for confirmation: «elimina tutti gli agenti», «annulla la missione» (yes/no).

How they work: each agent repeats small steps, and at every step answers with **one JSON object**: `nota` (writes to the shared **bulletin board** that the others read), `messaggio` (writes to a colleague), `domanda` (asks the user) or `fine` (hands in the task result). Plain JSON text is used instead of the AI's native tools so that it also works with small models (gemma3:1b); a JSON cut in half is recovered, and free text counts as a hand-in. When everyone is done, Jarvis writes the mission **summary**.

**Tasks go on even if Jarvis is closed or asleep**: agents run in the **server** (`lib/agenti.mjs`), not in the browser, and the state is saved at every step in `data/agenti.json`; if the server restarts they resume by themselves.

**Questions to the user**: when an agent cannot go on without you, it stops (`ASPETTA TE`) and the question stays queued on the server. If Jarvis is awake and free it says it aloud («Jarvis, Zoe ha bisogno di te: …») and **the next sentence is the answer** (unless it is another command; «più tardi» postpones it, the question stays in the window, where you can also answer by typing). If Jarvis is off, the question waits and is asked as soon as you turn it on and wake it. The answer goes **to the agent that asked**, which resumes.

Routes (`server.mjs`): `GET /api/agenti` (state, open questions, news), `POST /api/agenti/missione`, `/agente`, `/azione` (`ferma`, `riprendi`, `elimina`, `fermaTutti`, `eliminaTutti`, `annulla`), `/risposta`, `/letti`, `GET /api/agenti/modelli`. The page re-reads the state every 3 seconds.

Deliberate limits (in `LIMITI`, `lib/agenti.mjs`): at most 8 agents (`JARVIS_AGENTI_MAX`, cap 16), 8 steps per task, 160 AI calls per mission (free plans have daily limits), 2 calls in parallel overall, three errors in a row and the agent stops and tells you (resume with RIPRENDI). **Agents do not run commands, touch files or browse**: they think, write and ask; the AI cannot make the computer do anything. With Ollama (`num_predict: 180`) answers are short: that is normal.

**If the AIs run out of credits** (error 429/402, «quota», «rate limit»…): handled separately, it does not count as an error.
1. The AI pinned to that agent is set aside for 30 minutes and the agent gets **another** ready one (preferring one its colleagues are not using). The wasted attempt does not use up the mission's call cap.
2. If **all** are exhausted (or the second one fails too), the agent goes to `ATTESA CREDITI` (waiting for credits): it keeps its task and retries by itself after **2, 5, 15, 30 minutes** (then every 30). The mission stays open. Jarvis says it aloud **once** every 15 minutes («i crediti delle intelligenze artificiali sono finiti… riprovano alle 14:30»).
3. At any time: RIPRENDI (or «riprendi gli agenti») retries now, PAUSA stops it. After a server restart the wait resumes where it was.
4. Errors **other** than credits (AI not answering, network) stay as before: three attempts in a row and the agent stops (`ERRORE`).
With local Ollama there are no credits; with OpenAI the same wait applies. The credit waits are limited too: after 6 (about 2 hours) the agent stops with `ERRORE`.

**When an agent stops because of an error** (three errors in a row, credits still exhausted, call cap, unexpected error), after the recovery attempts are over:
- the **real reason** (e.g. `l'AI non risponde (ECONNREFUSED …)`), the number of attempts and the pending task stay saved on the agent (field `errore`, in `data/agenti.json`);
- the **AGENTI window** opens by itself (if closed) and shows on the agent's card a highlighted box «ERRORE · DOPO N TENTATIVI» with the reason; the error also appears in the mission summary («PROBLEMI: …»);
- **Jarvis says it aloud** («l'agente Ugo si è fermato dopo 3 tentativi. Motivo: … Puoi rimetterlo al lavoro dalla finestra degli agenti, oppure dire: riprendi l'agente Ugo»). In standby the text shows on screen and the sentence is spoken as soon as it is awake and free. «A che punto sono gli agenti» includes the error reasons;
- RIPRENDI (button or voice) clears the error and puts the agent back to work.

**Not verified**: tested with a fake FreeLLMAPI (agents with different AIs, question, answer, summary, resume after restart in the tests), not with real free AIs and not in a browser: the window and the voice commands must be tried live.

## 7. The backend (the Node server)

### 7.1 The thread of `server.mjs`

The file is a single block, divided into nine numbered sections:

| No. | Section | What it does |
|---|---|---|
| 1 | `<think>` filter | Removes in real time the "thoughts" some AIs write between `<think>…</think>` |
| 2 | Internet connection | Checks whether there is Internet; if not, temporarily switches to Ollama |
| 3 | Persistent data | Loads and saves `jarvis.json`, `secrets.json`, `windows.json` |
| 4 | Python service | Starts `voice_service.py` inside `.venv` |
| 5 | Calendar | Merges local appointments and the `.ics` calendar, prepares the briefing |
| 6 | AI tools and instructions | Defines what the AI can do and who it "is" |
| 7 | Voice (TTS) | ElevenLabs, VoiceStudio, free voice, cache |
| 8 | Configuration | Saving keys and choices (`/api/setup`) |
| 9 | HTTP server | The routes and the page files |

**Important**: as soon as the file is loaded, everything starts (server, Python, data reading). For this reason today it cannot be imported in a test (see §13).

### 7.2 The routes (the server's "addresses")

| Route | Method | What it does |
|---|---|---|
| `/api/bootstrap` | GET | Initial state: form of address, configuration, briefing, last 5 memories |
| `/api/setup` | GET | Configuration state (keys **masked**) |
| `/api/setup` | POST | Saves brain, voice, keys, calendar. Verifies *some* things before saving |
| `/api/briefing` | GET | The greeting sentences and today's appointments |
| `/api/agenda` | GET | Today's appointments and the week number |
| `/api/windows` | GET / POST | Reads / saves the windows in `data/windows.json` |
| `/api/agenti` (+ `/missione`, `/agente`, `/azione`, `/risposta`, `/letti`, `/modelli`) | GET / POST | The agent team (see 6.15) |
| `/api/net/health` | GET | Is there Internet? Which brain is active? Does Ollama answer? |
| `/api/voice/health` | GET | Is the voice service alive? Is Whisper there? |
| `/api/tts` | POST | From text to mp3 (maximum 1200 characters) |
| `/api/stt` | POST | From audio to text (passes the audio to the Python service) |
| `/api/chat/stream` | POST | **The conversation**, streaming (SSE) |
| *everything else* | GET | The page files, but **only the allowed ones** (see §11) |

### 7.3 The SSE messages the server sends during an answer

| Type | Content | Does the page use it? |
|---|---|---|
| `waiting` | I am querying a brain (provider, model, attempt n of m) | yes |
| `brain` | which AI answered (name, model, whether it changed) | yes |
| `agenda` | updated appointments for today | yes |
| `delta` | a small piece of text to read | yes |
| `done` | end | no (it is enough that the stream closes) |
| `context` | how many memories were used | **no** |
| `tool` | which tool is running | **no** |
| `memory` | a memory just saved | **no** |
| `stat` | a number to show large | **no** |

### 7.4 `think()`: the heart of the answer

In order:

1. **Calculator** (`calcolo.mjs`): if the message is just a sum («quanto fa 12 per 75» — what is 12 times 75, «il 20% di 150», «radice di 144»), it answers immediately, **without the AI**, shows the result large and stops.
2. **Context**: reads together the **memory** (`.md` file, re-read every time) and the **calendar** for the next 7 days (maximum 60 appointments).
3. **Instructions** (`instructions()`): personality, speech rules, date and time, calendar, memory.
4. **Brain choice** (see 7.5) and **tool loop**: the AI can ask for a tool, the server runs it and sends the result back, **up to 4 rounds**.
5. The text pieces go through the `<think>` filter and leave towards the page as `delta`.
6. End: `memory.afterTurn` updates the latest exchanges in the memory file.

The instructions require **short speech, with no lists, markdown, emoji, links or brackets**, because answers are read aloud.

### 7.5 The three brains

The choice follows this order:

1. If there is no Internet → **Ollama** (temporary, **without** touching the saved settings).
2. Otherwise `JARVIS_BRAIN` or `BRAIN` in `secrets.json` (`free`, `openai`, `ollama`).
3. If nothing is chosen: `openai` if there is a key, otherwise `free`.

| Brain | Where | Notes |
|---|---|---|
| **Free** (`cervello-gratis.mjs`) | FreeLLMAPI on `localhost:3001` | Router of free AIs, "chat/completions" format. It finds the key by itself in the desktop app (unless you give it by hand). Reads the `X-Routed-Via` header to know who answered. If an AI says nothing within 15 seconds, it tries another (up to 3 times) |
| **Ollama** (`cervello-ollama.mjs`) | `localhost:11434` | AI on your computer. Uses the first installed model if you do not choose one. For small models it passes the tools only if the sentence seems to need them. Tight limits: context 2048, maximum answer 180 tokens |
| **OpenAI** (inside `server.mjs`) | OpenAI API | Uses the *Responses API*. If you do not choose a model, it picks one by itself and remembers it until restart |

The three brains share the **same tools**. Every change to the tools must be tested on all three.

### 7.6 The tools (the AI's actions)

| Tool | What it does |
|---|---|
| `add_event` | Adds an appointment (title, date, time, duration). Checks that date and time really exist (no 31 February), duration between 1 and 1440 minutes, title ≤140 characters, at most 500 appointments. Saves in `jarvis.json` and sends the new calendar to the page |
| `delete_event` | Deletes an appointment **added by voice**, searching by title. An empty or ambiguous title deletes nothing; the first request only **asks for confirmation**, and it deletes only if your next message (read by the server, not decided by the AI) is a «sì» (yes) within 3 minutes. It does not touch those of the linked calendar |
| `save_memory` | Saves a fact about you (max 500 characters, max 300 memories; in `jarvis.json` and in the `.md` file) |
| `show_number` | Shows a number large (today the page does not display it, §12) |

### 7.7 The memory (`memoria.mjs`)

It is a normal text file, **which you can open and edit**: `data/JARVIS-MEMORIA.md`. It has three sections, and **the headings must not be changed**:

| Heading | Who writes it |
|---|---|
| `## Cosa so di te` (What I know about you) | You and Jarvis (one fact per line, with `- `) |
| `## Di cosa stavamo parlando` (What we were talking about) | Jarvis: the last 8 exchanges, after every answer |
| `## Ultimi cervelli usati` (Last brains used) | Jarvis: the last 10 AIs that answered |

It is **re-read at every answer**: manual edits count immediately, and the context survives AI changes and restarts.

### 7.8 The calendar (`calendar.mjs`)

- Two sources: the **local appointments** (added by voice, in `jarvis.json`) and the **iCal calendar** (private `.ics` link, read-only).
- The calendar is downloaded at most every 5 minutes. If the download fails, it retries after 1 minute and meanwhile uses the old copy.
- It understands single events, whole days, time zones and common repeating events (daily, weekly, monthly, yearly, with `UNTIL`, `COUNT`, `EXDATE`).
- The **briefing** produces three sentences: greeting, how many appointments today (and the time of the first), invitation to speak.

### 7.9 The output voice: who speaks?

`tts(text, quality)` chooses the engine like this:

```
 engine = VoiceStudio                    ─► VoiceStudio ─► (if it fails) ElevenLabs ─► free voice
 ElevenLabs key present                  ─► ElevenLabs ─► (if it fails) free voice
 otherwise                               ─► free voice (edge-tts via Python)
 and if this is missing too (in browser) ─► the browser's voice
```

- Every audio has a **key** combining engine, voice, speed, pitch and text (SHA-1 hash). If the same sentence was already created, it is reused: first from memory, then from the file `data/tts-cache/*.mp3`.
- If ElevenLabs answers with a key or credit error, it is set aside for **10 minutes**.
- At start the server **prepares in advance** the briefing sentences, to answer immediately.

### 7.10 Internet and plan B

Every 60 seconds (the server by itself, and the page by asking) it tries to contact two known addresses. If neither answers, `netOverrideBrain` becomes `ollama` and the brain changes **only in memory**. When Internet returns, the saved choice is restored by itself.

### 7.11 Configuration (`/api/setup`)

The "Attiviamo J.A.R.V.I.S." (Let's activate J.A.R.V.I.S.) form in `index.html` has three steps: brain, voice, calendar (plus the box with links to the services' panels). The server checks (where possible) that FreeLLMAPI, the OpenAI/ElevenLabs key, Ollama, VoiceStudio and the calendar link really work, and answers with any errors in Italian. Keys are entered **in the page**, never in chat, and are written to `data/secrets.json` (permissions restricted to the user). Rules: values are **verified first and saved after**; an empty calendar field does **not** unlink the calendar (the **SCOLLEGA** button is needed, which sends `calendarUnlink`); addresses must be `http`/`https`.

### 7.12 The files the server shows to the browser

Only those matching this list: `index.html`, `styles.css`, the `*.js` files **with lowercase letters only** in the main folder, the contents of `assets/`, the `.mp3` in `music/`, and the `.js` files of `three` inside `node_modules`. The `.mjs` files (backend) and `data/` are **never served**.

---

## 8. The Python voice service

`voice_service.py` is a small separate server on `127.0.0.1:8765`. `server.mjs` starts and stops it; it finds it in `.venv`.

| Route | What it does |
|---|---|
| `POST /tts` | Text → mp3 with a Microsoft neural voice (`edge-tts`). Retries up to 4 times, because the service sometimes answers 403 |
| `POST /transcribe` | Audio → text with **faster-whisper** (only if installed with `npm run setup -- --whisper`) |
| `GET /health` | Says whether TTS and Whisper are ready |

Whisper discards the "invented sentences" that appear with noise and silence (subtitles, «grazie per la visione» — thanks for watching, etc.). If Python is missing, Jarvis works anyway with the browser's voice.

---

## 9. Where the data lives

### On the computer (`data/` folder, outside git)

| File / folder | Content | Can it be edited by hand? |
|---|---|---|
| `jarvis.json` | Settings (`addressAs`, voice, model…), appointments added by voice, memories | Yes, carefully |
| `secrets.json` | **Keys and private links**: OpenAI, ElevenLabs, FreeLLMAPI, calendar, `BRAIN`, `VOICE_ENGINE`… | Better from the page. **Never share it** |
| `JARVIS-MEMORIA.md` | The memory (see 7.7) | Yes, it is made for that |
| `windows.json` | Position and content of the windows | Better not |
| `agenti.json` | Agents, missions, bulletin board and open questions (tasks restart from here after a restart) | Better not |
| `tts-cache/` | The mp3 files already generated (grows, does not empty itself) | Can be deleted |
| `models/` | Whisper models | Can be deleted (they will be downloaded again) |

> Inside `data/` there is also personal data (calendar, memories, spoken sentences). Do not copy it into chat, do not put it in git, do not send it to anyone.

### In the browser (`localStorage`)

| Key | Content |
|---|---|
| `jarvis_holo_windows_v1` | Backup copy of the windows |

### The most useful settings (`data/jarvis.json` → `settings`)

| Item | Meaning |
|---|---|
| `addressAs` | How it addresses you (default «signore» — sir) |
| `idleSeconds` | Seconds without dialogue before Jarvis goes back to waiting (default 60, `0` = never) |
| `ttsVoice`, `ttsRate`, `ttsPitch` | Free voice, speed and pitch |
| `model` | OpenAI model (if empty, it chooses by itself) |
| `freeModel` | FreeLLMAPI model (`auto`, `auto:fast`, `auto:smart`) |
| `ollamaModel` | Ollama model |

---

## 10. Configuration and variables

Environment variables take precedence over the values in `secrets.json`. They are used like this: `PORT=5000 npm start`.

| Variable | What it is for | Default |
|---|---|---|
| `PORT` | Server port | `4173` |
| `JARVIS_LAN` (or `--lan`) | Listen on the whole network | off (only `127.0.0.1`) |
| `JARVIS_BRAIN` | `free`, `openai` or `ollama` | from `secrets.json` |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL` | OpenAI key and address | — |
| `JARVIS_MODEL` | OpenAI model | automatic |
| `FREELLM_API_KEY`, `FREELLM_URL` | FreeLLMAPI key and address | found by itself / `localhost:3001` |
| `JARVIS_FREE_MODEL` | FreeLLMAPI model | `auto` |
| `JARVIS_FREE_TIMEOUT_MS` | Wait for the first word before changing AI | `15000` |
| `JARVIS_AGENTI_MAX` | Maximum number of agents (1–16) | `8` |
| `OLLAMA_BASE_URL`, `JARVIS_OLLAMA_MODEL` | Ollama | `localhost:11434` / first model |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | ElevenLabs voice | — |
| `YOUTUBE_API_KEY` | *Optional.* Free YouTube Data API key: more stable search, embeddable videos only (`data/secrets.json` or environment variable) | — |
| `JARVIS_PHONE` / `PHONE_BACKEND` | Phone backend: `auto` (Mac→mac, Linux→ofono), `mac`, `ofono`, `simulato`, `nessuno` (environment variable or `data/secrets.json`) | `auto` |
| `JARVIS_PHONE_CONFERMA` | `1`: on Mac presses Enter after `tel:` | off |
| `JARVIS_VOICE=voicestudio` | Use VoiceStudio | off |
| `HA_DASHBOARD`, `VOICESTUDIO_DASHBOARD` (and `FREELLM_DASHBOARD`) | Addresses of the panels: shown as links in Jarvis's configuration page (empty = no link). Written by the installer | empty |
| `FREELLM_URL`, `FREELLM_DASHBOARD`, `OLLAMA_BASE_URL`, `JARVIS_OLLAMA_MODEL` | Addresses and model of the services when they run in other containers (set by `docker-compose.yml`) | `127.0.0.1` |
| `HA_URL`, `HA_CLIENT_ID`, `HA_REFRESH_TOKEN` (or `HA_TOKEN`), `HA_ALEXA_ENTITY` | Home Assistant for Alexa (in `data/secrets.json`; written by `deploy/ha-link.mjs`) | — |
| `VOICESTUDIO_URL`, `VOICESTUDIO_MODEL`, `VOICESTUDIO_VOICE` | VoiceStudio | `localhost:3900`, `omnivoice`, `default` |
| `JARVIS_VOICE_PORT` | Python service port | `8765` |
| `WHISPER_MODEL` | Whisper size | `base` |
| `CALENDAR_ICS_URL` | Calendar link | — |

### The ports in use

| Port | Who |
|---|---|
| `4173` | Jarvis (the page and the APIs) |
| `8765` | Python voice service (local only) |
| `3001` | FreeLLMAPI (if you use the free brain) |
| `11434` | Ollama |
| `3900` | VoiceStudio |

---

## 11. The rules that must not be broken

Whoever edits the code must respect them. Each has a reason.

1. **Funnel priority.** Local commands first (`handleIntent`), then the AI. *Why:* a simple command must answer immediately, without the network.
2. **Anti-echo.** Do not weaken the guard in `ears.onFinal` and `onInterim`. *Why:* otherwise Jarvis answers itself.
3. **One speech recognition at a time.** *Why:* two engines together produce double answers.
4. **Voice queue.** In the `finally` of `streamChatAndSpeak`: `mouth.open = false` and then `mouth.next()`. *Why:* otherwise it stays stuck on "PARLA".
5. **`<think>` tags.** They are removed both on the server (`createThinkStripper`) and in the browser (`stripThinkTags`). If you change one, check the other.
6. **Audio cache.** Every parameter that changes the voice must enter the cache key, on the server (`tts()`) and in the browser (`Mouth.fetchAudio`, which today uses only the text). *Why:* otherwise old voices are heard again.
7. **"Speakable" answers.** Short sentences, no markdown, no emoji. If you change `instructions()` keep these constraints.
8. **Three brains, one behaviour.** Every change to tools or flow must be tested on FreeLLMAPI, Ollama and OpenAI. The automatic switch to Ollama without Internet **must not write** to the configuration.
9. **Frontend file names.** A new browser `.js` file goes in the main folder with a name of **lowercase letters only** (no hyphens or digits), otherwise the server does not show it. `.mjs` are never served.
10. **External data never as HTML.** Calendar titles, model names, AI text: insert them with `textContent` or `createElement`, **never** with `innerHTML`.
11. **Hand-readable memory.** Do not change the `## …` headings of `JARVIS-MEMORIA.md` without a migration.
12. **`data/` is not committed and not read** unless needed.
13. **Italian everywhere in the code**: comments, names, messages, logs (`[mente]`, `[voce]`, `[rete]`). Documentation is **bilingual** (Italian + English): see the rule in `AGENTS.md`.

---

## 12. Code that exists but is not connected

These parts exist, but today **nobody uses them**. Do not assume they work and do not delete them without asking.

| What | Where | State |
|---|---|---|
| Quick in-character answers (jokes, «who are you?»…) | `phrases.js` | Not imported by `app.js`: everything goes through the AI |
| Background music | class `Music` in `audio.js`, `music/` | Never created by `app.js` |
| Cards with large numbers | `#stats` in `index.html`, `stat` events | The page does not handle them |
| «ANALISI SEMANTICA» label that changes with the tool | `#thinkLabel`, `tool` event | Never updated |
| Highlighting 3D nodes when it uses memory | `scene.highlight`, `context` event | Never called |
| Status messages in the form (`freeState`, `openaiState`, …) | `index.html` | Never filled in |
| `Mouth.onSentence`, `Mouth.onIdle`, `Ears.mute()` | `audio.js` | They exist but `app.js` does not use them |

Also **interruption by voice** («stop», «basta») and the **return to standby after a while of silence** are described in old versions of the documents but **do not exist** in the current code.

---

## 13. Known limits and fragile points

> Situation on 1 December 2026, after the round of fixes. Some points are hypotheses to check with a test (marked *to verify*). When one is solved, move it to «Already solved».

### Already solved

- **HTML from external data**: the calendar and Ollama models are drawn with `textContent` (`interfaccia.js`), a title with code inside stays text.
- **Unreadable data or interrupted writes**: writes are now atomic, and if a JSON is broken a copy `.danneggiato-<date>.bak` is saved before restarting.
- **Restricted files**: `data/` has `0700` permissions and `secrets.json` `0600`.
- **Saving the configuration**: it no longer deletes the calendar and verifies before saving.
- **AI tools**: `add_event`, `delete_event` (with spoken confirmation) and `save_memory` validated with limits.
- **Voice stuck on "PARLA"**: there is a watchdog on the voice queue and a timeout on the audio.
- **Requests to the AI**: cancellable (key `R`) and with a 75-second silence timeout.
- **Technical errors**: no longer read aloud, they only go to the diagnostics.
- **Inconsistencies**: synapse counter, key labels, FreeLLMAPI port (3001), final message of `setup.mjs`, `AGENTS.md`.
- **Automatic tests**: `npm test` (94 tests on writing, validation, configuration, text, interface, calculator, calendar, memory, phrases).

### Security (accepted, by choice)

- **No authentication and no request limits.** Fine as long as Jarvis stays at home on a trusted network; **do not** expose it to the internet and use `start:lan` only on known networks. Before opening it to the outside at least a password and size limits will be needed.
- **Code downloaded from the internet** (MediaPipe) with the same powers as the page; the webcam turns on by itself when the page opens.
- **Hidden instructions in calendar titles or in the memory** could influence the AI; spoken confirmation at least protects from deletions.
- No *Content-Security-Policy*.
- Configurable addresses (calendar, FreeLLMAPI) must now be `http`/`https`, but the server contacts them anyway.

### Reliability

- **Listening always on** from the moment the page opens: every sentence picked up goes to the AI (cost and privacy). In standby «Jarvis» is needed.
- **Ollama, deliberately small context** (`num_ctx: 2048`, `num_predict: 180`): a choice to get fast answers on modest hardware. It may cut a very long memory or calendar. *To verify:* in the second round after a tool the parameters are sent again as text.
- **With Node 20** the automatic search for the FreeLLMAPI key uses `node:sqlite` (Node 22), *to verify*: the manual key would be needed.
- **The Internet check uses a single attempt** and fixed addresses: on some networks it could switch Jarvis to Ollama even when Internet is up.
- **Whisper discards the segments** containing the word «musica» or brackets.
- **Calendar**, *to measure*: time zones are recomputed at every answer; cancelled occurrences of a repeating event probably still show up.
- **`data/tts-cache` grows without limit** (audio of what Jarvis says).
- **`calcolo.mjs`**: a comma after the name («Jarvis, quanto fa…») makes the sum recognition fail; in practice the sentence goes to the AI, which answers anyway.

### Code structure

- `server.mjs` and `app.js` remain long; the three branches of `think()` are almost identical. `server.mjs` and `app.js` cannot be imported in tests because they start immediately: the testable logic lives in `lib/`, `testo.js`, `interfaccia.js`.
- Many parts of the interface are described in the HTML but never filled in (§12).

---

- **Phone calls not tried on real hardware.** The `mac` and `ofono` backends are written from the documentation and tested only with fake commands. Risks: on Mac Phone/FaceTime may ask for a click after `tel:`, hanging up requires the Accessibility permission and it is not known when the other side hangs up; on Linux the Bluetooth audio (HFP) to the server's speakers and microphone may require PipeWire configuration. Incoming calls are not handled.

- **Alexa through Home Assistant, never tried with a real Echo.** The `play_media … custom` command and Home Assistant's automatic setup are written from the documentation. The Amazon login is manual and may need to be redone (two-step code, session expiry). Alexa Media Player is an unofficial project and may break when Amazon changes something. Jarvis does not receive Alexa's answer, only the outcome of sending the command.

## 14. Recipes: how to add something

### A. A new local voice command (without the AI)

1. In `app.js` write the regex next to the others (`OPEN_WIN_CMD`, `SLEEP_CMD`…), **anchored to the whole sentence** (`^…$`).
2. In `handleIntent` add the branch **before** `if (busy) return; await streamChatAndSpeak(text)`. It must answer immediately with `speak(...)` and make no slow calls.
3. Use `state.settings.addressAs` to address the user.
4. Try it without a microphone with the `T` key.

### B. A new tool for the AI

1. **Definition** in `TOOLS` (`server.mjs`): name, description saying *when* to use it, parameters with `required` and `additionalProperties: false`.
2. **Execution** in `runTool`: read the arguments safely, **validate every field** (type, length, ranges), run, return a short sentence. To update the page use `emit({ type: "name", … })`.
3. **Interface** in `handleSseLine` inside `streamChatAndSpeak` (`app.js`): add the branch for the new `type`. Today it only handles `waiting`, `brain`, `agenda`, `delta`.
4. One line in `instructions()` (TOOLS section) on when to use it, without making Jarvis name the tool.
5. Test on **FreeLLMAPI, Ollama and OpenAI**.

### C. A new brain

The two existing modules have different interfaces (`streamChat` with or without `onBrain`). First consider unifying them. Then touch: `brainMode()`, a new branch in `think()`, `applySetup()`, `setupStatus()`, the form in `index.html`/`app.js` and this document.

### D. A new voice setting

Every parameter that changes the audio must enter the cache key: in `tts()` (variable `tag`) and in `Mouth.fetchAudio`. Empty the cache when saving.

### E. A new endpoint

Add it in the `if` chain of `createServer` **before** the 404 for `/api/`. Check the method, limit the size, validate the input, answer with clear errors in JSON. Think about who could call it with `--lan`. Document it in §7.2.

### F. A new file for the browser

In the main folder, a name of **lowercase letters only** (`widgets.js`, not `widgets-2.js`), then import it from `app.js`. If it contains pure logic, add a file in `tests/` and run `npm test`.

### G. Re-enabling the in-character answers

It would require importing `phrases.js` in `app.js`, trying `matchPhrase(text)` in `handleIntent` before the AI, handling the context (`ctx`), the `#stats` cards and the music. It is a decision to make (see §12).

---

## 15. If something goes wrong: where to look

First of all: the **`D`** key in the page (diagnostics) and the terminal where `npm start` runs, where lines with `[mente]`, `[voce]`, `[rete]` appear. Two quick check pages: `http://localhost:4173/api/voice/health` and `http://localhost:4173/api/net/health`.

| Symptom | Probable cause | Where to check |
|---|---|---|
| It does not hear | Not Chrome/Edge, microphone denied, page not on `localhost` | Diagnostics (`D`): MIC, ASCOLTO, REC lines |
| It hears but does not answer | Anti-echo guard active, Jarvis busy, in standby | STATO line; try `R` |
| Stuck on "PARLA" | End of sentence not signalled by the browser | Press `R` |
| Robotic voice | Python missing or voice service off | `/api/voice/health`, `npm run setup` |
| «Il mio cervello gratuito è spento» (my free brain is off) | FreeLLMAPI not started | Icon near the clock, panel on `localhost:3001` |
| «Cervello gratuito non collegato» (free brain not connected) | No key found | Configure → step 1 |
| «Tutte le intelligenze gratuite sono occupate» (all free AIs are busy) | Daily limits exhausted | Add keys in FreeLLMAPI or retry later |
| 401 / 429 error from OpenAI | Invalid key / credit finished | Configure / OpenAI billing |
| It answers oddly and "forgets" who it is | Switched to Ollama with little context | MENTE line; `/api/net/health` |
| The calendar does not show | Link not iCal, or deleted when saving the configuration | Configure → step 3 |
| Windows are not remembered | Server off during saving | `data/windows.json` |
| The webcam turns on by itself | Hand preloading at start | `preloadHandTracking` in `app.js` |

---

## 16. If you move Jarvis to a Linux server

This section is the single guide for the server. Read it in order: **16.1** understand what gets installed, **16.2** install, **16.3** the first logins (once only), **16.4** everyday life, **16.5** problems. **16.6** describes the "direct" installation without Docker, an alternative.

### 16.1 What gets installed and how to connect

A single command installs **everything**, with no password of ours, in separate Docker containers (one per service):

| Container | What it is for | How to open it from your computer |
|---|---|---|
| `nginx` | HTTPS front door for everything | (it answers the ports below) |
| `jarvis` | Jarvis (Node server + Python voice) | `https://NAME.local` |
| `freellmapi` | free brain (router of free AIs) | `https://NAME.local:3443` |
| `homeassistant` | connects Jarvis to Alexa and the Echo devices | `https://NAME.local:8443` |
| `voicestudio` | premium voice | `https://NAME.local:3943` |
| `ollama` | local backup brain (`gemma3:1b`) | internal only, not opened |

`NAME` is the result of the `hostname` command on the server. If `NAME.local` does not work on your computer, use the server's IP (`https://192.168.x.y`): everything works, but YouTube videos cannot be embedded on an IP address (see §16.5).

Why HTTPS: the browser grants the microphone only on `localhost` or over HTTPS. The certificate is self-signed (the script creates it): the first time each port shows a warning, **Advanced → Proceed**. On port **443 there is no password**: fine on a home network you trust; **never open these ports to the internet** (Jarvis has no authentication of its own, see §13). The only login requests you will meet are those of the programs themselves (FreeLLMAPI account, VoiceStudio key, Amazon login): we do not add them and they cannot be removed.

### 16.2 Installing

On the server you only need the project folder (copy it or `git clone`). The script installs Docker if missing. It works on Debian (also 12 "bookworm"), Ubuntu, CentOS Stream, Rocky, AlmaLinux, RHEL and Fedora.

```
cd jarvis
sudo ./deploy/compose/install.sh --dry-run     # (optional) shows what it would do, doing nothing
sudo ./deploy/compose/install.sh               # installs everything
```

**If you previously had the direct installation (§16.6)**: its ports (443, 3443, 8443, 3943, 4173) block the containers. Stop it with `sudo ./deploy/standalone/stop.sh` (stops and disables at boot jarvis, nginx, freellmapi, homeassistant, voicestudio, ollama and any single containers; **it does not delete data**; `--dry-run` to try, `--restore` to go back). The Compose installer stops with a clear message if it finds the ports still in use.

**`NAME.local` (avahi)**: the installer installs and enables `avahi-daemon` **on the server** (not in a container: containers on a «bridge» network cannot announce themselves via mDNS), puts `NAME.local` in the certificate and opens the mDNS port (UDP 5353) in the firewall. Nothing to redo by hand.

**Links in the configuration**: Jarvis's configuration page shows links to the FreeLLMAPI, Home Assistant and VoiceStudio panels (only those installed).

At the end the script prints the addresses and what is left to do by hand (§16.3). You can re-run it whenever you want: it does not redo what exists and **does not touch keys, accounts and data**.

Options (all optional; by default everything is installed): `--no-freellmapi`, `--no-homeassistant`, `--no-voicestudio`, `--no-ollama`, `--model NAME` (Ollama model, default `gemma3:1b`), `--no-backup`, `--dry-run`.

What it does, in order: **1.** recognises the system and installs Docker (official get.docker.com script) and "compose" if missing; **2.** creates the data folders; **3.** creates the certificate (valid for name, `name.local` and IP; it redoes it by itself if the IP changes); **4.** writes `.env` and the keys (FreeLLMAPI encryption, VoiceStudio access), prepares Home Assistant with the Alexa Media Player integration; **5.** builds Jarvis, downloads the other images, starts everything and downloads the Ollama model; **6.** connects Home Assistant to Jarvis (user, access from the home network without password); **7.** enables the nightly backup and opens the ports in the firewall.

The first installation downloads a lot (about 2.4 GB of models for VoiceStudio, plus the images): you need patience and disk space.

**Where the files are** (in the `deploy/compose/` folder):

| File | What it does |
|---|---|
| `docker-compose.yml` | the services, the profiles, the internal network `172.28.0.0/24` (nginx has the fixed address `172.28.0.2`) |
| `Dockerfile` | Jarvis image: Node 22 + Python (edge-tts) + espeak-ng, non-root user |
| `nginx.conf` | ports 443/3443/8443/3943 → services, WebSocket, no password; names are resolved at every request, so nginx starts even if an optional service is missing |
| `install.sh` · `info.sh` · `check.sh` · `update.sh` · `backup.sh` · `environment.sh` | installation, check, update, backup, shared helper |
| `.env` | address, time zone, active services (`COMPOSE_PROFILES`), VoiceStudio key, Ollama model (written by the script) |
| `stato/` | **all the data** ("stato" = state): `jarvis/` (Jarvis's `data/` folder), `freellmapi/`, `homeassistant/`, `voicestudio/`, `ollama/`, `tls/` |

To **move everything to another server**: `docker compose down`, copy the project folder **with `stato/` and `.env`**, run `install.sh`.

How the containers talk to each other: Jarvis uses `http://freellmapi:3001/v1`, `http://homeassistant:8123`, `http://voicestudio:3900`, `http://ollama:11434` (variables `FREELLM_URL`, `VOICESTUDIO_URL`, `OLLAMA_BASE_URL`, `JARVIS_OLLAMA_MODEL`; `HA_URL` is in `data/secrets.json`). The FreeLLMAPI data folder is also mounted inside Jarvis (`/xdg/FreeLLMAPI`): so Jarvis finds the single key by itself. Home Assistant trusts as proxy only the internal container network (`trusted_proxies: 172.28.0.0/24`; nginx has the fixed address `172.28.0.2`, the other containers get addresses from `.128` up). Without this line Home Assistant answers «400 Bad Request» behind nginx. With Home Assistant 2026.12 the 400 stayed even with the right line: that is why nginx **does not send it `X-Forwarded-For`/`X-Forwarded-Proto`** (`nginx.conf`, 8443 block), and for it the client is nginx, which is in the trusted networks.

### 16.3 First logins (once only)

Three services want an action from you the first time. Ollama and nginx do not: they are already ready. The `docker compose …` commands are run from the `deploy/compose` folder.

**Shortcut:** `sudo ./deploy/compose/info.sh` shows everything together (FreeLLMAPI's «setup code» already extracted from the logs, the API key VoiceStudio asks for, and the Alexa steps). The installer runs it by itself at the end; you can re-run it any time.

**A) FreeLLMAPI — free brain**

1. Open `https://NAME.local:3443` (certificate warning: Advanced → Proceed).
2. Get the first-run code: `docker compose logs freellmapi 2>&1 | grep -i "setup code"` → answer like `First-run setup code: EPS5GZHYTH`; the code is the last word. If it does not appear, `docker compose restart freellmapi` and repeat after a few seconds (it creates a new one at every start until an account exists).
3. Enter the code, then a user name (or email) and a password of your choice: they are only used to get back into the panel, Jarvis does not use them and never asks for them.
4. **Keys** tab: paste at least one free key (Google AI Studio, Groq, Cerebras…). Keys are created on the providers' sites; those of the Mac app cannot be copied.
5. In Jarvis → CONFIGURA → free brain: you see how many AIs are ready.

**B) Alexa — through Home Assistant** (only you can do the Amazon login: two-step code / captcha)

1. Open `https://NAME.local:8443` (from the home network it opens without a password).
2. **Settings → Devices & services → Add integration → "Alexa Media Player"**.
3. Log in with the Amazon account (amazon.it), confirm the code. If it asks for the Home Assistant address: `https://NAME.local:8443`.
4. Your Echo devices appear. Write the phrases in `stato/jarvis/alexa.json` (the example is already there; with several Echo devices add `"echo": "media_player.…"`). How it works and how to use it: §6.14.
5. Check: `sudo ./deploy/compose/check.sh` must say «Jarvis ↔ Home Assistant collegati» (connected).

**C) VoiceStudio — premium voice**

1. The first start downloads ~2.4 GB of models: `docker compose logs -f voicestudio` (ready when `check.sh` says «VoiceStudio pronto»).
2. The access key was generated by the script: you see it at the end of the installation and in the `.env` file (`OMNIVOICE_API_KEY`). You need it if you open the interface `https://NAME.local:3943`.
3. In Jarvis: CONFIGURA → voice → **VoiceStudio**. Until you choose it, Jarvis uses the previous voices.

### 16.4 Everyday use

All commands are run from the `deploy/compose` folder.

| What you want | Command |
|---|---|
| Is everything working? | `sudo ./check.sh` |
| Update (backup → rebuild → restart) and **apply every project fix to an existing installation** (configs, network, links, firewall: no manual commands) | `sudo ./update.sh` (if the folder is a git clone it first does `git pull`; otherwise first copy the new version over the folder, **without deleting `stato/` and `.env`**) |
| Backup by hand | `sudo ./backup.sh` → `/var/backups/jarvis-stack` (14 copies, root only; every night at 03:30 by itself; it contains keys and logins: keep it safe) |
| See a service's messages | `docker compose logs -f jarvis` (or `freellmapi`, `homeassistant`, `voicestudio`, `ollama`, `nginx`) |
| Restart a service | `docker compose restart jarvis` |
| Stop / start everything | `docker compose down` / `docker compose up -d` |
| Change the Ollama model | `docker compose exec ollama ollama pull NAME` and, in Jarvis, choose the model (or re-run `install.sh --model NAME`) |
| Remove a service | re-run `install.sh` with `--no-…`, then `docker compose down` and `up -d` |

All containers restart by themselves after a server reboot or an error (`restart: unless-stopped`).

### 16.5 If something goes wrong

First of all: `sudo ./check.sh` (in the `deploy/compose` folder): it tells you which service is wrong and which command to look at.

| Symptom | Cause and remedy |
|---|---|
| `https://IP:4173` → ERR_SSL_PROTOCOL_ERROR | Port 4173 does not exist from outside and speaks only HTTP. Use `https://NAME.local` (port 443, no number). |
| The browser says the site is not secure | It is the self-signed certificate: Advanced → Proceed. |
| The microphone does not turn on | HTTPS (or `localhost`) is required: open `https://NAME.local`, not `http://`. |
| `NAME.local` does not open | Your computer does not resolve `.local` names: use the IP, or install/enable mDNS (Avahi is already on the server). YouTube videos need a name, not an IP. |
| YouTube: «video non disponibile» (video unavailable) | Page opened from an IP address: open it from `https://NAME.local`. |
| «Failed to fetch» when creating the FreeLLMAPI account | nginx must pass `Host` with the port (`$http_host`): the current version does; if you have old files, update and `docker compose up -d`. |
| «FreeLLMAPI è acceso ma non ha ancora nessuna AI pronta» (FreeLLMAPI is on but has no AI ready) | There are no keys in the panel: add them in **Keys**. Meanwhile Jarvis uses Ollama. |
| Jarvis does not find the FreeLLMAPI key by itself | Copy the "Unified API key" from the panel and paste it in Jarvis's page (CONFIGURA → free brain). |
| I lost the FreeLLMAPI panel password | Jarvis does not need it. To recreate it: `docker compose stop freellmapi`, move `stato/freellmapi/freeapi.db` away (you lose the keys entered), `docker compose start freellmapi`, repeat §16.3-A. |
| Jarvis says «Alexa non è raggiungibile» (Alexa is unreachable) | `check.sh` shows why: Home Assistant off, Amazon login to redo, or several Echo devices without `"echo"` in `alexa.json`. |
| Home Assistant already configured by hand, the automatic link fails | Create a "long-lived token" (profile → Security), write it in `stato/jarvis/secrets.json` as `"HA_TOKEN"` with `"HA_URL": "http://homeassistant:8123"`, then `docker compose restart jarvis`. Do not delete `stato/homeassistant`: it holds the Amazon login. |
| VoiceStudio «non ancora pronto» (not ready yet) | It is downloading the models: `docker compose logs -f voicestudio`. |
| `install.sh` says Docker cannot be installed | Read the error above; very old systems (CentOS 7/RHEL 7) are not supported: use Rocky/AlmaLinux 9 or Debian 12. |
| Network conflict `172.28.0.0/24` | The subnet is already in use: change subnet and nginx address in `docker-compose.yml` and `trusted_proxies` in `install.sh`. |

**Known limits:** not tried on a real server (stack checked with `--dry-run` simulations, tests and syntax checks): the first real test is the installation on your server; if a step fails, re-run the script (it is safe) and report the error. Self-signed certificate only (Let's Encrypt exists only in the direct installation). On ARM machines the VoiceStudio image may not exist. Bluetooth phone calls (§6.13) are not designed for containers. Home Assistant's automatic setup (`/api/onboarding`) is written from the documentation: if a step fails the script says so and you finish from the browser.

### 16.6 Alternative: direct installation, without Docker

It installs Jarvis as a system service (`/opt/jarvis`, systemd) with nginx on the server; FreeLLMAPI and Home Assistant are optional (`--freellmapi`, `--homeassistant`, in a single container, Docker or Podman). **It does not include VoiceStudio.** With this route: Home Assistant opens on `https://NAME.local:8443`, FreeLLMAPI on `https://NAME.local:3443`; for the first logins of §16.3, instead of `docker compose logs …` use `sudo journalctl -u freellmapi --no-pager | grep -i "setup code"` (and `homeassistant` for Home Assistant), and the files live in `/opt/jarvis/data`, `/opt/jarvis/.config/FreeLLMAPI`, `/var/lib/homeassistant`, `/etc/jarvis`. If a Home Assistant link fails, the long-lived token remedy in §16.5 applies (with `"HA_URL": "http://127.0.0.1:8123"` in `/opt/jarvis/data/secrets.json`).

#### 16.6.1 Installing

```
git clone <your repository> jarvis && cd jarvis          (or copy the folder to the server)
sudo ./deploy/standalone/install.sh --dry-run                       # shows what it would do, doing nothing
sudo ./deploy/standalone/install.sh                                 # really installs
```

Useful options: `--freellmapi` (free brain, panel on :3443), `--ollama` (installs Ollama and downloads `gemma3:1b`, changeable with `--model`), `--domain name --email address` (real Let's Encrypt certificate), `--whisper`, `--piper`, `--phone`, `--no-proxy`, `--port`, `--dir`, `--password`. `./deploy/standalone/install.sh --help` lists them all.

What it does, in order:

1. recognises the system; 2. installs the packages (Python 3 + venv, nginx, openssl, rsync, espeak-ng); 3. if Node is missing or older than 20 (Debian 12 has 18) it installs **22 from the official NodeSource repository**; 4. creates the `jarvis` system user and copies the code to `/opt/jarvis`; 5. runs `setup.mjs` as that user (modules, Python environment, voice); 6. writes `/etc/jarvis/jarvis.env` and the systemd service `jarvis.service`; 7. puts **nginx with HTTPS** in front (the password is optional: `--with-password`); 8. enables the nightly backup; 9. starts and checks that it answers.

You can re-run it whenever you want: it updates the code and **never touches `data/`** or `/etc/jarvis/jarvis.env`.

#### 16.6.2 How to reach it

- Jarvis listens only on `127.0.0.1:4173`; from outside you enter through **nginx** on `https://server-address` (port 443, **not** 4173: that speaks only HTTP). **By default there is no password**: fine on a home network you trust, and 443 is **never** opened to the internet. With `--with-password` nginx asks for user `jarvis` and a generated password (in `/etc/jarvis/accesso.txt`). To remove or add it by hand: delete/add the `auth_basic` lines in `/etc/nginx/conf.d/jarvis*.conf` and `sudo systemctl reload nginx`.
- **Why HTTPS:** the browser grants the microphone only on `localhost` or over HTTPS. With the self-signed certificate (default) the browser warns the first time: "Advanced → Proceed". With `--domain` the certificate is real and renews itself.
- **Without a password anyone on the network can use Jarvis** (memory, keys entered, configuration): Jarvis has no authentication of its own (see §13). Never open port 4173 directly: it stays on `127.0.0.1`.
- **Without nginx** (`--no-proxy`): `ssh -L 4173:localhost:4173 user@server` and then `http://localhost:4173` on your computer: the microphone works because for the browser it is `localhost`.
- Answers arrive in pieces (streaming): nginx has `proxy_buffering off`; if you put your own proxy, do the same.

#### 16.6.3 The automations

| Command | What it is for |
|---|---|
| `sudo deploy/standalone/install.sh` | complete installation (and repair) |
| `sudo deploy/standalone/update.sh /path/to/new/version` | backup, copy of the new version, restart, check; if it does not answer it says how to go back (`git pull` if `/opt/jarvis` is a clone) |
| `sudo deploy/standalone/check.sh` | "is everything running?": services, port, HTTPS, voice, Ollama, backup, space |
| `sudo deploy/standalone/backup.sh` | copy of `data/` in `/var/backups/jarvis` (14 copies, root only; every night at 03:30 with `jarvis-backup.timer`) |
| `sudo deploy/standalone/uninstall.sh [--delete-data]` | removes service and nginx; keeps the data unless `--delete-data` |
| `sudo systemctl restart jarvis` · `sudo journalctl -u jarvis -f` | restart and log |

The service restarts by itself after an error (`Restart=on-failure`) and at server start. It is protected: `ProtectSystem=strict`, it writes only in `/opt/jarvis/data`. The settings (port, `--veloce`, `JARVIS_PHONE`, keys such as `OPENAI_API_KEY`) are in `/etc/jarvis/jarvis.env`; after changing them: `sudo systemctl restart jarvis`.

To try the scripts without installing anything: `npm test` (checks the syntax and simulates Debian, Ubuntu, CentOS, Rocky with `--dry-run`).

#### 16.6.4 Things to know

1. **The browser keeps serving microphone, webcam and speakers**: the server hosts only the backend. That is why Jarvis on the server needs no sound card.
2. **Phone calls:** on a server the call audio goes through the **server's** Bluetooth/sound card, not your browser. They only make sense if the server is at home with speakers and microphone connected. `--phone` installs Bluetooth and oFono; the configuration is in §6.13 and must be tried in the field (`npm run telefono:diagnosi`). On CentOS/Rocky oFono may not be in the repositories.
3. **FreeLLMAPI (free brain)**: on the Mac it is the desktop app; on the server it is installed with `--freellmapi` as service `freellmapi.service` (official image `ghcr.io/tashfeenahmed/freellmapi`; Docker on Debian/Ubuntu, Podman on CentOS/Rocky/Alma), **all on the server**, without tunnels:
   - the router is on `127.0.0.1:3001` and Jarvis finds it by itself, like on the Mac: its database is in `/opt/jarvis/.config/FreeLLMAPI/freeapi.db`, exactly where `cervello-gratis.mjs` looks for the single key for user `jarvis`;
   - the **panel** opens from your computer on `https://server-address:3443` (same certificate and rules as Jarvis; nginx is the front door). Jarvis's configuration page links it thanks to `FREELLM_DASHBOARD` in `/etc/jarvis/jarvis.env`;
   - **once only**: open the panel, enter the setup code (the script prints it at the end; otherwise `sudo journalctl -u freellmapi | grep -i "setup code"`) and in *Keys* add at least one free key. As on the Mac, provider keys must be entered by you: no free service can be activated for you;
   - the encryption key is in `/etc/jarvis/freellmapi.env` and is in the nightly backup: **do not lose it**;
   - *to verify on a real server:* that the container, started with user `jarvis`, writes the database to `/data/freeapi.db` and that the `unified_api_key` file name is the expected one. If Jarvis does not find the key, copy the "Unified API key" from the panel and paste it in Jarvis's page.
   - Not installed by the script: **VoiceStudio** (premium voice, usually on another computer: the address is entered in the page) and ElevenLabs/calendar/OpenAI, which are just keys to enter in the configuration page.
4. **Ollama on the server** uses the CPU: `gemma3:1b` is fine; large models need RAM and time.
5. **The `127.0.0.1` addresses** of Python, Ollama and VoiceStudio assume everything runs on the same machine (and it does with this layout).
6. **Not tried on a real server.** The scripts were written from the distributions' documentation and verified with `--dry-run` and the tests, but the first real installation on Debian 12 is the test: if a step fails, re-run the script (it is safe) and send me the error.
7. **CentOS 7 / RHEL 7** are too old (Python 3.6): use Rocky/AlmaLinux 9 or Debian 12.

---

*End of the document. If you change an endpoint, a variable, a file or a visible behaviour, update the matching section in the same change — in both languages (`ARCHITECTURE.md` and `ARCHITECTURE.en.md`).*
