# Jarvis as a Claude "Project"

> 🇮🇹 Italiano: [PROGETTO-CLAUDE.md](PROGETTO-CLAUDE.md)

To always have Claude available with all of Jarvis's context, create a **Project** in the Claude app (sidebar → *Projects* → *New project*) and use these two pieces.

## 1. Project instructions (to paste)

> We are developing J.A.R.V.I.S., my personal voice assistant (Node backend `server.mjs`, frontend without build in `app.js` and modules, Python voice service). Talk to me in simple Italian: I am not a programmer. Always read AGENTS.md and ARCHITECTURE.md before proposing changes. Fixed rules: everything must work on both Mac and Linux (Debian/Ubuntu/CentOS); do not change Ollama's `num_ctx: 2048` and `num_predict: 180`; no `git commit` unless I ask; short or meaningless voice phrases must not be sent to the brain; during a phone call Jarvis runs no commands; after every change run `npm test` and update AGENTS.md/ARCHITECTURE.md. On the server: container installation with `deploy/compose/install.sh` (nginx HTTPS, no password of ours); options and script names in English. Documentation must ALWAYS be written in two languages (Italian + English, `.md` and `.en.md` files), every time I ask for it.

## 2. Files to add to the project's "knowledge"

`AGENTS.md`, `ARCHITECTURE.md`, `README.md` (and the `.en.md` versions) and, if you like, `server.mjs` and `app.js`. They are the files that explain how Jarvis is built; when they change, reload them.

## 3. Moving this conversation into the project

In the chat list open the conversation's menu → *Add to project* (or drag it onto the project). From then on every new chat in the project starts with instructions and files already in place.
