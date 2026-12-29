# J.A.R.V.I.S.

> 🇮🇹 Italiano: [README.md](README.md)

> **AI agent reading this file:** the complete instructions to install and start Jarvis are in `AGENTS.en.md` (Italian: `AGENTS.md`). Follow them.

Your Iron Man-style personal assistant: you wake it with your voice, it reasons with artificial intelligence, answers with a realistic voice, knows your calendar and remembers you.

**New: the free brain.** Jarvis can reason without spending anything: it relies on [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi), which combines the free plans of dozens of AI services (Google, Groq, Cerebras, Mistral, OpenRouter…) and, when one runs out of limits, switches by itself to the next. Jarvis does not lose the thread because it keeps everything in a file, `data/JARVIS-MEMORIA.md`, which it re-reads before every answer.
It runs on your computer, in a browser page, with a 3D particle orb and a neural network that lights up while it thinks.

> The assistant listens and speaks **Italian**: the voice commands are in Italian (the documentation shows them with their meaning).

## Installation in 1 sentence

1. Download this folder and open it with your favourite AI coding agent (Codex, Claude Code, Cursor, Gemini CLI, GitHub Copilot, Windsurf…).
2. Write: **«installami jarvis»** (install Jarvis for me).

The agent installs everything, starts it and tells you the address to open. The first time you open it the page asks you:

| | What | Needed? |
|---|---|---|
| 1 | **The brain**: free with FreeLLMAPI (recommended) or an OpenAI key | Yes. The page guides you step by step |
| 2 | **ElevenLabs key**: ultra-realistic British voice | No. Without it, a free neural voice is used |
| 3 | **Calendar link** (Google, Apple, Outlook) | No. There is a step-by-step guide |

Then allow the microphone and say **«Ciao Jarvis»**.

## On a Linux server (everything in containers)

```bash
sudo ./deploy/compose/install.sh
```

It installs in one go nginx (HTTPS, no password), Jarvis, FreeLLMAPI, Home Assistant (for Alexa), VoiceStudio and Ollama. Then open `https://NAME.local`. Complete guide and first logins: `ARCHITECTURE.en.md` §16. **Every phrase Jarvis understands**: `COMANDI.en.md`.

## Manual installation

You need **Node.js 20+** and, recommended, **Python 3.9+** (for the free voice).

```bash
npm run setup
npm start
```

Open **http://localhost:4173** with **Chrome** or **Edge**.

## What it can do

- It activates with «Ciao Jarvis» and gives you the day's briefing.
- It answers any question by reasoning with the AI, taking into account the conversation, your calendar and what it knows about you.
- It manages the calendar by voice: «aggiungi palestra domani alle 18» (add gym tomorrow at 6 pm), «cosa ho venerdì?» (what do I have on Friday?), «ho tempo per un caffè prima della call?» (do I have time for a coffee before the call?).
- It remembers important things: «ricordati che preferisco lavorare al mattino» (remember that I prefer working in the morning).
- It does not get confused by its own voice and ignores room noise. You interrupt it with «stop».

**Keys**: F full screen · T type · W wake up · R reset · J recording mode (answers only if you say "Jarvis") · D diagnostics.

## Costs and privacy

- **Free brain (FreeLLMAPI)**: costs nothing. Each service has daily limits: when one runs out Jarvis moves to another, and at the top you see which one it is using. Some free plans may use conversations to improve their models: do not tell Jarvis things you would not tell them. Free limits may change over time.
- **OpenAI** (alternative) is pay-per-use: for normal use a few euros of credit are enough.
- **ElevenLabs** has a free plan with a monthly character limit. Recurring phrases are saved and do not consume credits twice.
- Keys, calendar and memories stay on your computer (`data/`). Only what is needed to answer is sent to the AIs.
- **It does sums by itself**, instantly and without AI: «quanto fa 12 per 75» (what is 12 times 75), «il 20% di 150», «radice di 144».
- **The memory is a file you can read**: `data/JARVIS-MEMORIA.md`. Inside you find what it knows about you, what you were talking about and which AIs it used. You can edit it by hand.

## Customisation

Ask your AI agent, for example «fai che mi chiami per nome» (make it call me by name), «cambia voce» (change voice), «rendilo più ironico» (make it more ironic). Everything is explained in `AGENTS.en.md`.

## Credits

Built by making Claude Code and Codex work together.
Free brain with [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) by Tashfeen Ahmed (MIT) · graphics with [three.js](https://threejs.org) (MIT) · Inter font (SIL OFL, `assets/fonts/inter-OFL.txt`) · free voice with [edge-tts](https://github.com/rany2/edge-tts) · premium voice with [ElevenLabs](https://elevenlabs.io).

## License

Jarvis is open source under the [MIT](LICENSE) license: it is free for everyone and you can use, modify, redistribute and sell it, including for commercial use. The only request is to keep the copyright notice and the license in copies. Third-party fonts, libraries and music keep their own license (see LICENSE).
