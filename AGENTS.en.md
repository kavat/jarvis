# Instructions for the AI agent

> 🇮🇹 Italiano: [AGENTS.md](AGENTS.md) — the two files always say the same thing.

## Documentation rule (always valid)
**Every time the user asks for documentation — or when a change requires updating it — it must be written in TWO languages: Italian and English.** The pairs are `README.md`/`README.en.md`, `AGENTS.md`/`AGENTS.en.md`, `ARCHITECTURE.md`/`ARCHITECTURE.en.md`, `PROGETTO-CLAUDE.md`/`PROGETTO-CLAUDE.en.md` and every new document (`NAME.md` + `NAME.en.md`). They are updated **together, in the same change**, with the same paragraphs and the same numbering (references such as «§16.3» hold in both). Each file has a link to the other language at the top. Only the sentences the user says to Jarvis and file/module names stay in Italian. Script options and names in English (`--dry-run`, `install.sh`…).

This project is **J.A.R.V.I.S.**, an Iron Man-style personal voice assistant that runs locally in the browser.
Whoever opens this folder with you is usually not a programmer: they just want to see it work.
Talk to the user in **Italian**, in a simple, short and friendly way (the user is Italian). You do the technical work and explain only what is needed.

## When the user asks to install it
("installami jarvis", "installa", "fallo partire", "avvialo", etc.)

1. **Check the requirements**
   - **Node.js 20 or higher** (`node -v`). If missing, ask permission and install it: on Windows `winget install OpenJS.NodeJS.LTS`, on Mac `brew install node`. Otherwise point to https://nodejs.org. After installing, reopening the terminal may be needed.
   - **Python 3.9 or higher** (`py -3 --version` on Windows, `python3 --version` on Mac). It is optional but recommended: it provides the free neural voice. If missing, offer to install it (Windows: `winget install Python.Python.3.12`; Mac: `brew install python`). If the user does not want it, carry on anyway: Jarvis will use the browser's voice.
2. **Free brain (recommended)**: Jarvis reasons for free through **FreeLLMAPI** (https://github.com/tashfeenahmed/freellmapi, open source, MIT), an app that stays on near the clock and switches from one free AI to another when one runs out of limits.
   - Ask the user whether they want the free brain (recommended) or pay-per-use OpenAI. If they choose free and FreeLLMAPI is not installed, **ask permission** and install it from the latest official release: https://github.com/tashfeenahmed/freellmapi/releases/latest
     - Windows: download `FreeLLMAPI-Setup-<version>.exe` (about 110 MB) and run it (one-click install, no administrator rights; with `/S` it is silent).
     - Mac: download the right `.dmg` (`arm64` for Apple-chip Macs, `x64` for Intel ones), open it and copy FreeLLMAPI into Applications.
   - Then open it: an icon appears near the clock and the panel on http://localhost:3001. The user must add there (**Keys** page) at least one free key: Google AI Studio (https://aistudio.google.com/apikey), Groq (https://console.groq.com/keys), Cerebras, OpenRouter, Mistral. The more they add, the more backup brains they have. They paste the keys themselves in the panel, not in chat.
   - Jarvis finds FreeLLMAPI and its single key by itself. If it cannot, the user copies it from the icon (**Copy Key**) and pastes it in Jarvis's configuration.
3. **Install**: run `npm run setup` in the project folder. It does everything by itself: dependencies, Python environment and free voice. The local backup speech recognition (Whisper) is optional and heavy (`npm run setup -- --whisper`): do not install it unless asked.
4. **Start**: run `npm start` **in the background** (it is a server that stays on). Wait for the line `J.A.R.V.I.S. online → http://localhost:4173`. If the port is busy, Jarvis is probably already on: check by opening the address.
5. **Tell the user what to do now**, more or less like this (in Italian):
   > Jarvis è acceso! Apri **http://localhost:4173** con **Chrome** o **Edge**.
   > La prima volta ti chiede tre cose:
   > 1. il **cervello** (obbligatorio): gratis con FreeLLMAPI (la pagina ti dice se è collegato e quante AI gratuite sono pronte) oppure la chiave OpenAI;
   > 2. la **voce**: gratuita oppure ElevenLabs, se hai una chiave (più realistica);
   > 3. il **calendario** (facoltativo): incolli il link e c'è la guida passo passo.
   > Poi consenti il microfono (la prima volta Chrome lo chiede) e di' **«Ciao Jarvis»**.
6. If you can, open the page yourself in the user's browser.

### Keys and personal data
- Keys are entered **in the configuration page**, not in chat: they stay only on the user's computer (`data/secrets.json`, never served to the browser nor included in git).
- If the user pastes a key in chat anyway, save it yourself in `data/secrets.json` with these names: `OPENAI_API_KEY`, `ELEVENLABS_API_KEY`, `CALENDAR_ICS_URL`, `FREELLM_API_KEY` (FreeLLMAPI's single key). The chosen brain is `BRAIN` (`free`, `ollama` or `openai`). Then restart the server and never repeat the key in replies.
- Do not read or show the content of `data/` unless needed to solve a problem.
- The free brain costs nothing but has daily limits for each service (Jarvis moves to the next by itself) and some free plans may use conversations to train models. The OpenAI API is pay-per-use: for normal use a few euros of credit are enough. If the user asks how much it costs, tell them honestly.

## How it is used (to answer questions)
- No start screen: the microphone turns on when the page opens and Jarvis starts waiting. Say **«Ciao Jarvis»** (or «Jarvis, sei in linea?»). After the greeting just talk; after **60 seconds without dialogue** it goes back to waiting by itself (microphone on, wakes with «Jarvis»). The time is changed in `data/jarvis.json` → `settings.idleSeconds` (0 = never). If the audio does not start, the browser wants a gesture: a click or a key is enough; to remove it entirely in Chrome: Settings → Privacy → Site settings → Sound → allow `http://localhost:4173`.
- While it speaks it does not listen to questions (anti-echo). It is interrupted by saying «stop» or «basta».
- Keys: **F** full screen, **T** type instead of speak, **W** manual wake-up, **R** reset (also cancels an answer in progress), **J** configure, **H** hands, **D** diagnostics.
- **CONFIGURA** button (top right, appears when moving the mouse): change keys, voice and calendar. An empty calendar field does NOT unlink the calendar: the **SCOLLEGA** button is needed.
- Jarvis manages the calendar (adds and deletes appointments by voice), remembers important things and answers any question by reasoning with the AI.
- Using it from another PC at home: `npm run start:lan`. Chrome allows the microphone only on localhost: on the other PC enable `chrome://flags/#unsafely-treat-insecure-origin-as-secure` adding the address `http://PC-IP:4173`. On Windows you may need to open port 4173 in the firewall (always asking the user's permission).
- One single look: the alternative theme (with its voice and commands) was removed by the user's choice; do not bring it back. A test checks it.
- Optional background music: an mp3 in `music/theme.mp3`.

## Customisation (if the user asks)
- What it calls the user (default «signore» = sir): `data/jarvis.json` → `settings.addressAs`.
- Free voice: `settings.ttsVoice` (e.g. `it-IT-DiegoNeural`), `ttsRate`, `ttsPitch`. ElevenLabs voice: `ELEVENLABS_VOICE_ID` in `data/secrets.json` (default "Daniel", British).
- AI model with OpenAI: `settings.model` (by default it picks the latest fast model available on the account). With the free brain: `settings.freeModel` (default `auto`; `auto:fast` faster, `auto:smart` smarter).
- Memory: `data/JARVIS-MEMORIA.md` (what it knows about the user, the last conversation, the AIs used). It can be edited by hand; Jarvis re-reads it at every answer.
- Personality and brain rules: `instructions()` function in `server.mjs`.
- Quick in-character answers (jokes, introduction, etc.): `phrases.js`. When you introduce Jarvis to the user there is no need to describe them as "preset phrases": they are part of its personality. If the user explicitly asks how they work, explain it honestly.
- 3D graphics: `scene.js`. Audio (voice, listening, music, effects): `audio.js`. Interface and states: `app.js`, `index.html`, `styles.css`.

## Common problems
- **It hears nothing**: check that it is Chrome or Edge (Safari and Firefox have no speech recognition), that the microphone is allowed (padlock in the address bar) and that the page is on `localhost`. The **D** key shows what it hears.
- **Robotic voice**: the neural voice is missing. Re-run `npm run setup` (Python needed) or use ElevenLabs.
- **«Il mio cervello gratuito è spento» / not connected**: FreeLLMAPI is not open (start it, icon near the clock) or has no keys (panel http://localhost:3001 → Keys).
- **«Tutte le intelligenze gratuite sono occupate»** (all free AIs are busy): all configured services have reached their limits. Add more free keys in FreeLLMAPI or retry later (limits reset every day).
- **«Mi serve la chiave OpenAI» / error 401**: key missing or invalid → CONFIGURA button.
- **Error 429**: OpenAI credit exhausted → add credit at platform.openai.com/settings/organization/billing.
- **Calendar not read**: the link must be the private iCal (.ics) one, not the web page's sharing link.
- Useful logs: the output of `npm start` (lines `[mente]` and `[voce]`).

## Architecture (for code changes)
- Complete, step-by-step description: `ARCHITECTURE.en.md` (Italian: `ARCHITECTURE.md`). Tests: `npm test` (no dependencies, uses `node:test`); run them after every change to `lib/`, `testo.js`, `interfaccia.js`, `calcolo.mjs`, `calendar.mjs`, `memoria.mjs`.
- `lib/`: pure, testable logic extracted from `server.mjs`: `scrittura.mjs` (atomic writes, 0o600 permissions for secrets, `.bak` copy if a JSON is unreadable), `validazione.mjs` (checks on the AI's tools, spoken confirmation before deleting), `configurazione.mjs` (configuration saving rules), `think.mjs` (`<think>` filter).
- `testo.js` and `interfaccia.js` (root, for the browser): pure text functions and safe drawing of calendar and models (never `innerHTML` with external data).
- `lib/voce-locale.mjs`: instant local voice without internet, **Mac and Linux compatible**: macOS `say`; Linux/Mac `piper` (Italian neural voice, `npm run setup -- --piper`) or `espeak-ng` (`sudo apt install espeak-ng`). Enabled with `npm run start:veloce` (`--veloce`). An engine is forced with `JARVIS_LOCAL_ENGINE=say|piper|espeak`. If none works the server falls back to the free voice. Every synthesis prints `[voce] <engine> <ms>` in the log.
- **Rule: every new feature must work on Mac and on Linux** (no Mac-only commands or paths; write scripts in Node, not in shell with specific syntax).
- Saving rules: data is ALWAYS written with `lib/scrittura.mjs`, never with a direct `writeFile`. The configuration is verified first and saved after.
- Browser-served files in the root must be named `[a-z]+\.js` (lowercase letters only): that is why `testo.js` and `interfaccia.js`.
- `server.mjs`: local HTTP server (port 4173), keys, brain (tools `add_event`, `delete_event`, `save_memory`, `show_number`), voice (ElevenLabs → free neural voice → browser), calendar. With OpenAI it uses the Responses API in streaming.
- `cervello-gratis.mjs`: connection to FreeLLMAPI (`/v1/chat/completions` streaming with tools). It finds the desktop app and its key by itself; reads the `X-Routed-Via` header to know which AI answered and shows it at the top («CERVELLO · GROQ»), with a flash when it changes.
- `lib/dataora.mjs`: date and time (today, tomorrow, yesterday, what time is it) are answered by itself, without the AI: small models got them wrong. Like `calcolo.mjs`, it is evaluated in `think()` before calling the brain.
- Video: «riproduci *title* [di *artist*]» opens ONE holographic window with YouTube (`youtube.js`, commands in `comandimedia.js`, search `GET /api/youtube/search` → `lib/youtube.mjs`). Without a key the search reads the YouTube results page (it may break if YouTube changes it); with `YOUTUBE_API_KEY` in `data/secrets.json` it uses the official API. While a video plays the microphone hears the music: commands must be said with «Jarvis …», except pause/resume/volume/next/close. Video windows are not saved or restored.
- Microphone indicator (`#micState`, bottom left, updated by `aggiornaIndicatoreMic` in `app.js` every 250 ms): IN ASCOLTO / DÌ «JARVIS» (standby) / STO PARLANDO / MIC IN PAUSA / MIC NON ATTIVO / IN CHIAMATA. It is computed from the state (`awake`, `sleeping`, `ears.paused`, `ears.muted`, `inChiamata`): if you add a new listening state, update it there.
- FreeLLMAPI on the server: the first time the user must create the account in the panel `https://NAME.local:3443` with the first-run code, obtained with `docker compose logs freellmapi 2>&1 | grep -i "setup code"` (direct installation: `sudo journalctl -u freellmapi --no-pager | grep -i "setup code"`); then they add the free keys in *Keys*. Complete guide in ARCHITECTURE.en.md §16.3. The panel's login belongs to FreeLLMAPI and cannot be removed: do not promise the user that it will disappear.
- Linux server, *direct* installation without Docker (alternative, §16.6): everything is in `deploy/` (`install.sh`, `update.sh`, `check.sh`, `backup.sh`, `uninstall.sh`, `common.sh`; explained in ARCHITECTURE.en.md §16). Rules: bash compatible with 3.2 (no associative arrays or `${x,,}`), a single path for Debian/Ubuntu (`apt`) and CentOS/Rocky/Alma/Fedora (`dnf`), every action goes through `esegui`/`scrivi` so `--dry-run` touches nothing; never overwrite `data/` or `/etc/jarvis/jarvis.env`; Jarvis listens only on `127.0.0.1` and outside access is nginx + HTTPS (by default WITHOUT a password, the user's choice; `--with-password` to add it). If you add an environment variable or a data file, update `install.sh`/`backup.sh` and `tests/deploy.test.mjs`.
- Alexa: «dì ad Alexa *phrase*» (`comandialexa.js`, `lib/alexa.mjs`, `lib/homeassistant.mjs`, `GET /api/alexa`, `/api/alexa/stato`, `POST /api/alexa/esegui`, list in `data/alexa.json`). By default it goes through Home Assistant (installed by `install.sh --homeassistant`, with Alexa Media Player and `deploy/ha-link.mjs`): custom `media_player.play_media` command, behind the scenes. The SERVER re-checks the list (only phrases in the list; `"libero": true` forwards everything: dangerous, ask for confirmation). `"metodo": "voce"` = old spoken-aloud method. The Amazon login in Home Assistant is manual (once). No authentication of ours in front of Home Assistant. Not verified on a real Echo.
- Too-poor phrases heard from the microphone (a single word like «avvia», or only fillers like «ok allora») do NOT go to the brain: `frammentoDaIgnorare` in `testo.js`, used in `handleIntent` only for voice and after local commands. Hand-typed text always passes.
- TV mode (`comanditv.js`, **TV** button, `localStorage jarvis_tv`): with the TV on, every sentence without Jarvis's name is ignored (filter in `handleVoiceInput`, before everything else); commands «modalità televisione» / «disattiva la modalità televisione» (with the name).
- Phone: «chiama *contact*» (also «chiama Mario a casa / sul cellulare») calls with the user's phone (`telefono.js`, `comanditelefono.js`, `lib/telefono.mjs`, `lib/contatti.mjs`, `/api/telefono/*` endpoints). Backend per system: Mac → iPhone via "Calls on other devices" (`open tel:`); Linux → Bluetooth HFP with oFono (`busctl`); `JARVIS_PHONE=simulato` to try without a phone; `npm run telefono:diagnosi` checks the configuration. Address book: `data/contatti.vcf` (or `data/contatti/*.vcf`) + the Mac's Contacts. ONLY a number present in the address book can be called and the address book must never be sent to the AI brain. During the call `inChiamata=true`: Jarvis runs NO command (voice, keyboard, typed) until the call ends (END, the window's ×, or end detected by the server). The mac and oFono backends are NOT verified on real hardware.
- `calcolo.mjs`: instant calculator. If the question is just a sum («quanto fa 12 per 75», «il 20% di 150», «radice di 144») Jarvis answers immediately by itself, without the AI.
- If a free AI says not even one word within 15 seconds, Jarvis abandons it and asks another, faster one (up to 3 attempts). The time is changed with the `JARVIS_FREE_TIMEOUT_MS` variable.
- `memoria.mjs`: manages `data/JARVIS-MEMORIA.md`, re-read at every answer and passed to the AI, so the context survives AI changes and restarts.
- `calendar.mjs`: reading iCal calendars with recurring events and time zones.
- `voice_service.py`: free neural voice (edge-tts) and optional Whisper, started automatically by the server.
- Frontend without build: ES modules loaded directly, three.js from `node_modules`.
- Three-level anti-echo (`app.js`): the microphone closes while Jarvis speaks (`ears.mute`), phrases picked up with the microphone closed are discarded, and `sembraEco` (`testo.js`) discards whatever mirrors the phrases Jarvis just said. The name «Jarvis» is removed from any point of the sentence with `rimuoviWakeWord`: never delete "everything up to Jarvis".
- Speech recognition uses a single engine at a time, with anti-echo while Jarvis speaks: do not introduce second engines in parallel.
- **Server — main route: Docker Compose** (`deploy/compose/`: `docker-compose.yml`, `Dockerfile`, `nginx.conf`, `install.sh`, `info.sh`, `check.sh`, `update.sh`, `backup.sh`; single guide in ARCHITECTURE.en.md §16). By default `install.sh` installs EVERYTHING and WITHOUT passwords of ours: nginx, jarvis, freellmapi, homeassistant, voicestudio, ollama (excluded with `--no-…`). Profiles in `.env` (`COMPOSE_PROFILES`), data in `deploy/compose/stato/`. Rules: nginx resolves names at every request (`resolver 127.0.0.11`) and passes `Host $http_host`; nginx has the fixed IP `172.28.0.2` (the network hands out the other IPs from `.128`, `ip_range`), and Home Assistant's `trusted_proxies` is the subnet `172.28.0.0/24` (without it: error 400); `info.sh` shows the first-login codes; the FreeLLMAPI folder is mounted in Jarvis on `/xdg/FreeLLMAPI` (`XDG_CONFIG_HOME=/xdg`) to find the key. Test every change with `--dry-run` and `tests/compose.test.mjs`. The first logins (FreeLLMAPI account, Amazon login, VoiceStudio key) are manual and must not be promised as removable. **Permissions rule: every `.sh` in `deploy/` must stay executable** (after editing or creating one: `chmod +x` and `git update-index --chmod=+x`; a test checks it). **Rule: no manual steps for the user** (no `sed`, no files to edit): every fix that touches already-generated files (`.env`, `stato/…`, network) must be an automatic repair in `install.sh`, which `update.sh` re-runs with the saved choices. Not verified on a real server. To move from the direct installation to Compose use `deploy/standalone/stop.sh` (frees the ports, deletes no data). The panel links in the configuration come from `lib/servizi.mjs` and the `*_DASHBOARD` variables. avahi runs on the server, not in a container.
