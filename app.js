// ============================================================================
// app.js — Orchestratore principale dell'interfaccia J.A.R.V.I.S. / Sauron
// ============================================================================
// Flusso generale:
// 1. Inizializza scena 3D, finestre olografiche, hand tracking, voce (Mouth),
//    ascolto (Ears) e musica di sottofondo.
// 2. Ripristina subito le finestre da localStorage e poi le riallinea con il server
//    in boot(), così sopravvivono anche a svuotamento cache/dati browser.
// 3. Smista i comandi in handleIntent() con priorità locale (standby, comandi mani/finestre,
//    frasi preimpostate) prima di inoltrare ad askMind() (/api/chat/stream).
// ============================================================================

import { createScene } from "./scene.js";
import { Mouth, Ears, Music, sfx, audioCtx } from "./audio.js";
import { CONFIG, matchPhrase, linesFor, staticLines } from "./phrases.js";
import { HandTracker } from "./hand.js";
import { HoloWindowManager } from "./window.js";

const $ = (s) => document.querySelector(s);
const body = document.body;
const fmt = new Intl.NumberFormat("it-IT");

let state = { memories: [], settings: { addressAs: "signore" }, setup: {}, briefing: { lines: [], today: [] } };
let mode = "boot",
  greeted = false,
  history = [],
  streamAbort = null,
  lastActivity = 0,
  lastHandled = { text: "", at: 0 },
  lastSpoken = "",
  sleepAfterSpeech = false,
  briefingAudio = null,
  thinkStart = 0,
  thinkSyn = 0,
  partyMode = false,
  briefingDone = false,
  musicOn = false,
  recMode = false; // modalità registrazione: risponde solo se senti "Jarvis", non va mai in standby
const music = new Music(CONFIG.music);

// Pattern regex per comandi vocali/testuali (puoi aggiungerne o modificarli qui)
const WAKE = /\b(jarvis|giarvis|jarvi|iarvis|jervis|gervis|darvis|charvis|javis|jar vis|giarvi)\b/i;
const STOP = /\b(stop|basta|fermati|zitto|silenzio|aspetta|jarvis|giarvis)\b/i;
const STANDBY = /\b(grazie jarvis|a dopo|vai in standby|standby|riposati|spegniti|buonanotte|disattivati)\b/i;
const SHORT_OK = /^(sì|si|no|stop|grazie|ok|okay|conferma|confermo|annulla|procedi|esatto|certo|perfetto|basta|continua)$/i;
const OPEN_WIN_CMD = /^(?:apri|crea|mostra|nuova)\s+(?:una\s+)?(?:finestra|scheda|pannello)(?:\s+(?:di|per|su|con))?\s*(.*)$/i;
const CLOSE_WIN_CMD = /^(?:chiudi)\s+(?:tutte\s+le\s+|le\s+)?(?:finestre|schede|pannelli)$/i;
const HAND_ON_CMD = /^(?:attiva|accendi)\s+(?:le\s+)?(?:mani|webcam|telecamera|hand\s*tracking)$/i;
const HAND_OFF_CMD = /^(?:disattiva|spegni)\s+(?:le\s+)?(?:mani|webcam|telecamera|hand\s*tracking)$/i;

// ---------------------------------------------------------------- scena + finestre olografiche + mani
const scene = createScene($("#gl"), $("#labels"));
scene.setMode("boot");

// Gestore finestre: feedback sonoro leggero e collegamento con la modalità scala del cursore mano
const windows = new HoloWindowManager({
  onSound: (kind) => {
    if (kind === "grab" || kind === "open") sfx.tick();
    else if (kind === "drop" || kind === "close") sfx.listen();
  },
  onScalingChange: (enabled) => hands.setScalingMode(enabled),
});

// Tracker mani: inoltra movimento, apertura/chiusura dita e inizio/fine pinch a HoloWindowManager
const hands = new HandTracker({
  onMove: (pt) => windows.handleHandMove(pt),
  onSpreadChange: (pt) => windows.handleHandSpreadChange(pt),
  onPinchStart: (pt) => {
    const hit = windows.handleHandPinchStart(pt);
    if (hit) scene.burstSynapses(20);
  },
  onPinchEnd: () => windows.handleHandPinchEnd(),
  onState: (msg) => debug("debugError", msg),
});

// Sintesi vocale e sincronizzazione sottotitoli / scena / musica
const mouth = new Mouth({
  onLevel: (v) => scene.setLevel(v),
  onSentence: (text, dur, meta) => {
    lastSpoken = text;
    showCaption(text, dur);
    if (meta.stat) revealStat(meta.stat, dur);
    if (meta.stat2) setTimeout(() => revealStat(meta.stat2, dur * 0.6), dur * 450);
    if (meta.stat?.id === "agenda") revealAgenda();
    if (meta.stat2?.id === "agenda") setTimeout(revealAgenda, dur * 450);
    if (meta.music === "party") { partyMode = true; music.play(1); scene.burstSynapses(80); }
    if (meta.music === "stop") { partyMode = false; musicOn = false; setTimeout(() => music.stop(3), 900); }
    if (meta.music === "party") musicOn = true;
    if (meta.stat && !/^(agenda|week)$/.test(meta.stat.id)) body.classList.add("show-stats");
  },
  onIdle: () => {
    if (mode !== "speak" && mode !== "wake") return;
    if (sleepAfterSpeech) { sleepAfterSpeech = false; return setTimeout(goSleep, 400); }
    setTimeout(() => {
      if (mouth.busy || (mode !== "speak" && mode !== "wake")) return;
      setMode("listen");
      sfx.listen();
    }, 250);
  },
});

// Ascolto microfono (STT browser o Whisper) con anti-eco durante la risposta vocale
const ears = new Ears({
  onFinal: handleFinal,
  onInterim: (text, { echo }) => {
    if (echo || mode !== "listen") return;
    $("#you").textContent = text;
    $("#you").classList.add("live");
  },
  onMic: (level) => {
    scene.setMic(mode === "sleep" || mode === "listen" ? level : 0);
    $("#micBar").style.transform = `scaleX(${Math.min(1, level * 1.4)})`;
  },
  onState: (s) => debug("debugRec", s),
  onError: (e) => { console.warn(e); debug("debugError", e); },
});

// ---------------------------------------------------------------- stato operativo
const STATUS = {
  boot: "INIZIALIZZAZIONE",
  sleep: "IN ATTESA · DÌ «CIAO JARVIS»",
  wake: "CONNESSIONE NEURALE",
  listen: "IN ASCOLTO",
  listenRec: "IN ASCOLTO · DÌ «JARVIS»",
  think: "ELABORAZIONE",
  speak: "RISPOSTA",
  paused: "MICROFONO IN PAUSA",
};

function setMode(m) {
  mode = m;
  body.dataset.mode = m;
  scene.setMode(m === "wake" ? "speak" : m === "paused" ? "sleep" : m);
  ears.mute(m === "speak" || m === "wake");
  $("#statusText").textContent = (m === "listen" && recMode ? STATUS.listenRec : STATUS[m]) || m.toUpperCase();
  debug("debugState", m.toUpperCase());
  if (m === "listen") lastActivity = performance.now();
  const C = CONFIG.music, bed = briefingDone ? C.bedAfter : C.bed, duck = briefingDone ? C.duckAfter : C.duck;
  if (m === "wake") {
    musicOn = true;
    music.play(music.playing ? bed : C.intro).then((ok) => ok && setTimeout(() => mode === "wake" && music.fade(duck, 0.5), 700));
  } else if (m === "speak" && music.playing) music.fade(partyMode ? 0.4 : duck, 0.4);
  else if (m === "listen" && music.playing) {
    if (!briefingDone) briefingDone = true;
    music.fade(partyMode ? 1 : CONFIG.music.bedAfter, briefingDone ? 2.5 : 1.2);
  } else if (m === "sleep" && music.playing) { partyMode = false; music.fade(C.bedAfter, 2); }
  else if (m === "paused") { partyMode = false; music.stop(1.2); }
  if (m === "think") { $("#says").innerHTML = ""; thinkStart = performance.now(); thinkSyn = scene.synapses; }
}

function debug(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

// ---------------------------------------------------------------- HUD e visualizzazioni
function showCaption(text, dur) {
  const el = $("#says");
  el.innerHTML = "";
  const words = text.split(/\s+/);
  const step = Math.min(0.42, (dur * 0.9) / words.length);
  words.forEach((w, i) => {
    const s = document.createElement("span");
    s.textContent = w + " ";
    s.style.animationDelay = `${i * step}s`;
    el.appendChild(s);
  });
}

function countUp(el, target, duration, suffix = "") {
  const t0 = performance.now();
  let lastTick = 0;
  const frame = (now) => {
    const p = Math.min(1, (now - t0) / duration);
    const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
    el.textContent = fmt.format(Math.round(target * eased)) + suffix;
    if (p < 1 && now - lastTick > 75) { sfx.tick(); lastTick = now; }
    if (p < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function revealStat(stat, dur) {
  let card = document.querySelector(`.stat[data-id="${stat.id}"]`);
  if (!card) {
    card = document.createElement("div");
    card.className = "stat";
    card.dataset.id = stat.id;
    const n = $("#stats").children.length + 1;
    card.innerHTML = `<div class="stat-head"><span>${String(n).padStart(2, "0")}</span><em></em></div><b>0</b><small></small><div class="bar"><i></i></div>`;
    card.querySelector("small").textContent = stat.label;
    $("#stats").appendChild(card);
  }
  requestAnimationFrame(() => card.classList.add("on"));
  const duration = Math.max(1200, Math.min(2600, dur * 850));
  countUp(card.querySelector("b"), stat.value, duration, stat.suffix || "");
  card.querySelector(".bar i").style.transitionDuration = `${duration}ms`;
  requestAnimationFrame(() => (card.querySelector(".bar i").style.transform = `scaleX(${stat.suffix === "%" ? stat.value / 100 : 1})`));
  scene.burstSynapses(18);
}

function renderAgenda() {
  const today = state.briefing.today || [];
  const now = new Date(), hm = now.getHours() * 60 + now.getMinutes();
  let nextMarked = false;
  $("#agenda").innerHTML = "";
  (today.length ? today : [{ title: "Nessun impegno", time: "—" }]).slice(0, 7).forEach((t, i) => {
    const li = document.createElement("li");
    const mins = t.minutes ?? NaN;
    if (!nextMarked && Number.isFinite(mins) && mins >= 0 && mins >= hm) { li.classList.add("next"); nextMarked = true; }
    li.style.transitionDelay = `${i * 0.12}s`;
    if (t.id) li.dataset.id = t.id;
    li.innerHTML = `<time></time><span></span>`;
    li.querySelector("time").textContent = t.time || (t.allDay ? "GIORNO" : "--:--");
    li.querySelector("span").textContent = t.title;
    $("#agenda").appendChild(li);
  });
}

// ---------------------------------------------------------------- frasi preimpostate
function phraseContext() {
  const d = new Date();
  return {
    today: state.briefing.today || [],
    hasMusic: !!music.buffer,
    nowMinutes: d.getHours() * 60 + d.getMinutes(),
    time: `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`,
  };
}

async function runPhrase(phrase, text) {
  const lines = linesFor(phrase, phraseContext());
  setMode("think");
  sfx.think();
  scene.burstSynapses(45);
  $("#thinkLabel").textContent = "ELABORAZIONE";
  const audio = await Promise.all([Promise.all(lines.map((l) => mouth.fetchAudio(l.text))), new Promise((r) => setTimeout(r, 650))]);
  if (mode !== "think") return;
  history.push({ role: "user", content: text }, { role: "assistant", content: lines.map((l) => l.text).join(" ") });
  history = history.slice(-12);
  lines.forEach((l, i) => { if (i === 0) setMode("speak"); mouth.say(l.text, l, audio[0][i]); });
}

function revealAgenda() {
  renderAgenda();
  body.classList.add("show-agenda");
}

function setLabels() {
  const today = state.briefing.today || [];
  const items = [
    ...today.slice(0, 4).map((t) => ({ kind: `AGENDA · ${t.time || "GIORNO"}`, text: t.title.slice(0, 34) })),
    ...state.memories.slice(0, 3).map((m) => ({ kind: "MEMORIA", text: m.text.slice(0, 34) })),
    { kind: "SISTEMA", text: state.setup.calendar ? "Calendario sincronizzato" : "Agenda locale attiva" },
    { kind: "SISTEMA", text: "Rete neurale operativa" },
  ];
  scene.setLabels(items);
}

setInterval(() => {
  const d = new Date();
  $("#clock").textContent = d.toLocaleTimeString("it-IT");
  $("#date").textContent = d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" }).toUpperCase();
  if (mode === "think") {
    $("#synapses").textContent = fmt.format((scene.synapses - thinkSyn) * 37);
    $("#thinkTime").textContent = `${((performance.now() - thinkStart) / 1000).toFixed(1)}s`;
  }
  if (!recMode && mode === "listen" && performance.now() - lastActivity > 45000 && !mouth.busy) goSleep();
}, 100);

// ---------------------------------------------------------------- voce e interruzione
function speak(text, meta = {}) {
  if (mode !== "speak" && mode !== "wake") setMode("speak");
  mouth.say(text, meta);
}

function interrupt() {
  streamAbort?.abort();
  streamAbort = null;
  mouth.stop();
  $("#says").innerHTML = "";
  setMode("listen");
  sfx.listen();
}

// ---------------------------------------------------------------- risveglio / standby
async function wake(rest = "") {
  lastActivity = performance.now();
  const question = rest.replace(/^[\s,.!?]*(ciao|ehi|hey|ok|buongiorno|salve)?[\s,.!?]*/i, "").trim();
  body.classList.add("awake");
  if (greeted) {
    sfx.listen();
    scene.wake();
    if ($("#stats").children.length) body.classList.add("show-stats", "show-agenda");
    if (question.split(/\s+/).length >= 3) return process(question);
    setMode("speak");
    return speak(pick([`Sono qui, ${state.settings.addressAs}.`, `Dimmi pure, ${state.settings.addressAs}.`, `Ti ascolto, ${state.settings.addressAs}.`]));
  }
  greeted = true;
  setMode("wake");
  sfx.wake();
  scene.wake();
  setLabels();
  $("#says").innerHTML = "";
  $("#you").textContent = "";
  setTimeout(() => body.classList.add("show-stats"), 900);
  const lines = state.briefing.lines || [];
  const audio = await (briefingAudio || Promise.resolve([]));
  setTimeout(() => lines.forEach((l, i) => mouth.say(l.text, l, audio[i] || null)), 1100);
  if (question.split(/\s+/).length >= 3) pendingQuestion = question;
}

let pendingQuestion = null;

function goSleep() {
  streamAbort?.abort();
  mouth.stop();
  setMode("sleep");
  body.classList.remove("awake", "show-stats", "show-agenda");
  $("#says").innerHTML = "";
  $("#you").textContent = "";
  sfx.sleep();
}

const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---------------------------------------------------------------- validazione e smistamento input
function normalize(t) {
  return t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function looksLikeEcho(text) {
  const heard = new Set(normalize(text).split(" ").filter((w) => w.length > 2));
  const spoken = new Set(normalize(lastSpoken).split(" "));
  if (!heard.size) return true;
  let common = 0;
  heard.forEach((w) => spoken.has(w) && common++);
  return common / heard.size > 0.5;
}

function handleFinal(raw, info = {}) {
  const text = raw.trim();
  if (!text) return;
  debug("debugText", `${info.engine || "?"}${info.echo ? " (eco)" : ""}: ${text}`);
  console.log(`[ears] ${mode}${info.echo ? " echo" : ""}:`, text);

  if (mode === "sleep") {
    const m = text.match(WAKE);
    if (m) wake(text.slice(m.index + m[0].length));
    return;
  }
  if (mode === "paused" || mode === "boot") return;
  if (info.engine === "tastiera" && mode !== "listen") { interrupt(); return process(text); }
  if (info.echo || mode === "think" || mode === "speak" || mode === "wake") {
    if (STOP.test(text) && !looksLikeEcho(text)) interrupt();
    return;
  }
  if (recMode && !WAKE.test(text)) return debug("debugError", `modalità registrazione, ignorato: "${text}"`);
  const key = normalize(text);
  if (key === lastHandled.text && Date.now() - lastHandled.at < 4000) return;
  const words = key.split(" ").filter(Boolean);
  if (text.length < 3 || (words.length < 2 && !SHORT_OK.test(key) && !WAKE.test(text))) return debug("debugError", `ignorato: "${text}"`);
  if (info.confidence > 0 && info.confidence < 0.35 && words.length < 4) return debug("debugError", `bassa confidenza: "${text}"`);
  lastHandled = { text: key, at: Date.now() };
  $("#you").textContent = text;
  $("#you").classList.remove("live");
  process(text.replace(/^(ciao |ehi |hey )?(jarvis|giarvis)[,.]?\s*/i, "") || text);
}

async function process(text) {
  try {
    return await handleIntent(text);
  } catch (e) {
    debug("debugError", e.message);
    return speak(`Si è verificato un problema tecnico, ${state.settings.addressAs}. Puoi ripetere?`);
  }
}

// Priorità locale: 1) standby, 2) comandi mani, 3) comandi finestre, 4) frasi preimpostate, 5) AI sul server
async function handleIntent(text) {
  lastActivity = performance.now();
  const cleanCmd = text.replace(/[.!?]+$/g, "").trim();

  if (STANDBY.test(cleanCmd)) {
    sleepAfterSpeech = true;
    return speak(`A presto, ${state.settings.addressAs}. Resto in ascolto.`);
  }

  if (HAND_ON_CMD.test(cleanCmd)) {
    const ok = await hands.start();
    return speak(ok ? `Riconoscimento gestuale attivo, ${state.settings.addressAs}. Avvicina pollice e indice per afferrare le finestre.` : `Non riesco ad accedere alla webcam, ${state.settings.addressAs}.`);
  }

  if (HAND_OFF_CMD.test(cleanCmd)) {
    hands.stop();
    return speak(`Tracciamento mani disattivato, ${state.settings.addressAs}.`);
  }

  if (CLOSE_WIN_CMD.test(cleanCmd)) {
    windows.closeAll();
    return speak(`Finestre chiuse, ${state.settings.addressAs}.`);
  }

  const openMatch = cleanCmd.match(OPEN_WIN_CMD);
  if (openMatch) {
    const subject = (openMatch[1] || "").trim();
    const isNotes = /appunt|not[ae]/i.test(subject);
    const title = subject ? subject.toUpperCase() : "SCHEDA OLOGRAFICA";
    const agendaSummary = (state.briefing.today || []).length
      ? state.briefing.today.slice(0, 4).map((e) => `${e.time || "Giorno"} · ${e.title}`).join("\n")
      : "Nessun impegno immediato in agenda.";
    windows.create({
      tag: isNotes ? "BLOCCO NOTE" : "INTERFACCIA SPAZIALE",
      title,
      editable: isNotes,
      content: isNotes ? "" : `Stato: operativo\nOra locale: ${new Date().toLocaleTimeString("it-IT")}\n\n${agendaSummary}`,
    });
    if (!hands.active) hands.start();
    scene.burstSynapses(35);
    return speak(`Finestra ${subject || "olografica"} aperta, ${state.settings.addressAs}. Puoi spostarla con un pinch davanti alla camera.`);
  }

  const phrase = matchPhrase(text);
  if (phrase) return runPhrase(phrase, text);
  return askMind(text);
}

// ---------------------------------------------------------------- conversazione in streaming con /api/chat/stream
async function askMind(text) {
  setMode("think");
  sfx.think();
  scene.burstSynapses(40);
  $("#thinkLabel").textContent = "ANALISI SEMANTICA";
  const labels = ["ANALISI SEMANTICA", "ATTRAVERSAMENTO MEMORIA", "SINTESI RISPOSTA"];
  let li = 0;
  const labelTimer = setInterval(() => ($("#thinkLabel").textContent = labels[++li % labels.length]), 900);
  const ctrl = new AbortController();
  streamAbort = ctrl;
  let buffer = "", full = "", spoke = false;
  const flush = (force) => {
    for (;;) {
      const m = buffer.match(/^[\s\S]*?[.!?…;](?=\s|$)/);
      if (!m) break;
      let s = m[0];
      if (s.trim().length < 8) {
        const m2 = buffer.slice(s.length).match(/^[\s\S]*?[.!?…;](?=\s|$)/);
        if (!m2) break;
        s += m2[0];
      }
      buffer = buffer.slice(s.length);
      say(s);
    }
    if (force && buffer.trim()) { say(buffer); buffer = ""; }
  };
  const say = (s) => {
    s = s.trim();
    if (!s || ctrl.signal.aborted) return;
    spoke = true;
    clearInterval(labelTimer);
    mouth.open = true;
    speak(s);
  };
  try {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, history }),
      signal: ctrl.signal,
    });
    const reader = res.body.getReader(), dec = new TextDecoder();
    let raw = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      raw += dec.decode(value, { stream: true });
      let i;
      while ((i = raw.indexOf("\n\n")) >= 0) {
        const line = raw.slice(0, i).replace(/^data:\s*/, "");
        raw = raw.slice(i + 2);
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.type === "brain") {
          if (ev.switched) {
            $("#thinkLabel").textContent = `CAMBIO CERVELLO · ${ev.from} → ${ev.provider}`;
            scene.burstSynapses(60);
          }
          showBrain(ev, ev.switched);
        } else if (ev.type === "context") {
          $("#thinkLabel").textContent = "MEMORIA CONSULTATA";
          scene.highlight();
        } else if (ev.type === "tool") {
          $("#thinkLabel").textContent = { add_event: "AGGIORNAMENTO AGENDA", delete_event: "AGGIORNAMENTO AGENDA", save_memory: "CODIFICA NUOVA MEMORIA", show_number: "ELABORAZIONE DATI" }[ev.name] || "ELABORAZIONE";
          scene.burstSynapses(40);
        } else if (ev.type === "agenda") {
          state.briefing.today = ev.today;
          revealAgenda();
          for (const [id, value] of [["agenda", ev.today.length], ["week", ev.week]]) {
            const b = document.querySelector(`.stat[data-id="${id}"] b`);
            if (b) countUp(b, value, 900);
          }
          setLabels();
          scene.highlight();
        } else if (ev.type === "memory") {
          state.memories.unshift({ text: ev.text });
          setLabels();
          scene.highlight(0);
        } else if (ev.type === "stat") {
          body.classList.add("show-stats");
          revealStat(ev.stat, 2);
        } else if (ev.type === "delta") {
          buffer += ev.text;
          full += ev.text;
          flush(false);
        }
      }
    }
    flush(true);
  } catch (e) {
    if (!ctrl.signal.aborted) say("La connessione con la mia mente generale si è interrotta. Riprova tra un istante.");
  } finally {
    clearInterval(labelTimer);
    if (streamAbort === ctrl) streamAbort = null;
    mouth.open = false;
    if (full.trim()) history.push({ role: "user", content: text }, { role: "assistant", content: full.trim() });
    history = history.slice(-12);
    if (!spoke && mode === "think") setMode("listen");
    else mouth.next();
  }
}

// ---------------------------------------------------------------- API + avvio + ripristino finestre
async function api(path, o = {}) {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, ...o });
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || "Errore");
  return r.json();
}

async function boot() {
  // 1) Ripristino istantaneo da localStorage
  windows.restoreFromLocal({ silent: true });
  try {
    state = await api("/api/bootstrap");
    applyTheme(localStorage.getItem("jarvis_theme") || "jarvis");
    refreshSetupBadge();
    // 2) Riallineamento con il file persistente sul server (data/windows.json)
    await windows.restore({ silent: true });
    if (!brainReady()) openSetup();
  } catch (e) {
    debug("debugError", "server non raggiungibile");
  }
  renderAgenda();
  fetch("/api/voice/health").then((r) => r.json()).then((h) => debug("debugVoice", h.elevenlabs ? "ELEVENLABS" : h.tts ? `NEURALE GRATUITA${h.whisper ? " + WHISPER" : ""}` : "BROWSER")).catch(() => {});
}

async function start() {
  $("#gate").classList.add("hide");
  await audioCtx.resume();
  if (!document.fullscreenElement && !new URLSearchParams(location.search).has("nofs")) document.documentElement.requestFullscreen?.().catch(() => {});
  briefingAudio = mouth.preload((state.briefing.lines || []).map((l) => l.text));
  if (state.setup?.voiceEngine !== "voicestudio") {
    briefingAudio.then(() => mouth.preload(staticLines()));
  }
  try {
    await ears.start();
    debug("debugMic", ears.micLabel);
    debug("debugEngine", ears.engine.toUpperCase());
  } catch (e) {
    debug("debugError", `microfono: ${e.message}`);
    $("#hint span").textContent = "MICROFONO BLOCCATO · CONSENTILO DAL LUCCHETTO · PREMI T PER SCRIVERE";
  }
  setTimeout(() => setMode("sleep"), 600);
}
$("#gate").addEventListener("click", () => (brainReady() ? start() : openSetup()));

// ---------------------------------------------------------------- controlli tastiera e HUD
let hideTimer;
addEventListener("pointermove", () => {
  body.classList.add("show-controls");
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => body.classList.remove("show-controls"), 2200);
});
$("#pauseBtn").addEventListener("click", () => {
  if (mode === "paused") { ears.resume(); setMode(greeted && body.classList.contains("awake") ? "listen" : "sleep"); if (musicOn) music.play(briefingDone ? CONFIG.music.bedAfter : CONFIG.music.bed); $("#pauseBtn span").textContent = "PAUSA"; }
  else { interrupt(); ears.pause(); setMode("paused"); $("#pauseBtn span").textContent = "RIPRENDI"; }
});
$("#fsBtn").addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));

addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || body.classList.contains("show-setup")) return;
  const k = e.key.toLowerCase();
  if (k === "d") $("#debug").classList.toggle("show");
  if (k === "j") { recMode = !recMode; sfx.tick(); setMode(mode); debug("debugError", recMode ? "MODALITÀ REGISTRAZIONE ON" : "MODALITÀ REGISTRAZIONE OFF"); }
  if (k === "h") { hands.toggle(); }
  if (k === "n") {
    windows.create({
      tag: "MODULO SPAZIALE",
      title: `FINESTRA #${windows.windows.size + 1}`,
      content: "Trascinami con un pinch di pollice e indice davanti alla webcam (premi H per attivare/disattivare la camera).",
    });
    if (!hands.active) hands.start();
  }
  if (k === "f") $("#fsBtn").click();
  if (k === "w" && mode === "sleep") wake("");
  if (k === "r") { greeted = false; briefingDone = false; musicOn = false; music.stop(1); history = []; $("#stats").innerHTML = ""; goSleep(); }
  if (k === "t") { e.preventDefault(); $("#typeBox").classList.toggle("show"); $("#typeBox input").focus(); }
  if (k === "escape") $("#typeBox").classList.remove("show");
});

$("#typeBox").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#typeBox input").value.trim();
  $("#typeBox input").value = "";
  $("#typeBox").classList.remove("show");
  if (v) handleFinal(v, { engine: "tastiera" });
});

// ---------------------------------------------------------------- configurazione guidata
const brainReady = (st = state.setup) => {
  if (!st) return false;
  if (st.brain === "free") return !!(st.free?.keyOk && st.free?.ready);
  if (st.brain === "ollama") return !!(st.ollama?.online && st.ollama?.models?.length);
  return !!st.openai;
};

function renderOllamaSelect(ollamaInfo, selectedModel = "") {
  const select = $("#ollamaModel");
  if (!select) return;
  const models = ollamaInfo?.models || [];
  select.innerHTML = "";

  if (!ollamaInfo?.online) {
    setState("ollamaState", "Ollama non raggiungibile. Avvialo in locale per caricare i modelli.", "err");
    select.innerHTML = `<option value="">Nessun modello disponibile</option>`;
    select.disabled = true;
    return;
  }

  if (!models.length) {
    setState("ollamaState", "Ollama è attivo, ma non ci sono modelli installati.", "err");
    select.innerHTML = `<option value="">Nessun modello installato</option>`;
    select.disabled = true;
    return;
  }

  const chosen = models.includes(selectedModel) ? selectedModel : models[0];
  models.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m;
    opt.textContent = m;
    if (m === chosen) opt.selected = true;
    select.appendChild(opt);
  });
  select.disabled = false;
  setState("ollamaState", `Collegato · ${models.length} ${models.length === 1 ? "modello disponibile" : "modelli disponibili"}`, "ok");
}

async function refreshOllamaOptions(preferredModel = "") {
  const st = state.setup || {};
  renderOllamaSelect(st.ollama, preferredModel || st.ollamaModel || $("#ollamaModel")?.value || "");
  try {
    const fresh = await api("/api/setup");
    state.setup = fresh;
    renderOllamaSelect(fresh.ollama, preferredModel || fresh.ollamaModel || $("#ollamaModel")?.value || "");
  } catch {
    renderOllamaSelect({ online: false, models: [] }, "");
  }
}

function refreshSetupBadge() {
  const st = state.setup || {};
  $("#aiDot").classList.toggle("connected", brainReady(st));

  if (!brainReady(st)) {
    debug("debugMind", "NON CONFIGURATA");
    $("#brainChip").hidden = true;
    return;
  }

  if (st.brain === "free") {
    debug("debugMind", `GRATIS · ${st.free.ready} MODELLI PRONTI`);
    $("#brainChip").hidden = true;
  } else if (st.brain === "ollama") {
    const activeModel = st.ollamaModel || st.ollama?.models?.[0] || "OLLAMA";
    debug("debugMind", `OLLAMA · ${activeModel.toUpperCase()}`);
    showBrain({ provider: "OLLAMA LOCALE", model: activeModel, via: `ollama/${activeModel}` }, false);
  } else {
    debug("debugMind", (st.model || "OPENAI").toUpperCase());
    $("#brainChip").hidden = true;
  }
}

function showBrain(b, switched) {
  const chip = $("#brainChip");
  chip.hidden = false;
  const model = String(b.model || "").split("/").pop().replace(/:free$/i, "").replace(/-instruct.*$/i, "").slice(0, 24).toUpperCase();
  $("#brainName").textContent = [b.provider || "AUTO", model].filter(Boolean).join(" · ");
  chip.title = b.via || "";
  if (b.via) debug("debugMind", b.via.toUpperCase());
  if (switched) {
    chip.classList.remove("flash");
    void chip.offsetWidth;
    chip.classList.add("flash");
  }
}

function setState(id, text, kind = "") {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className = `state ${kind}`;
}

function freeStateText(f) {
  if (!f) return ["", ""];
  if (f.keyOk && f.ready) return [`Collegato${f.source === "app" ? " in automatico" : ""} · ${f.ready} intelligenze gratuite pronte`, "ok"];
  if (f.keyOk) return ["FreeLLMAPI è acceso ma non ha ancora chiavi: fai il passaggio 2.", "err"];
  if (f.online) return ["FreeLLMAPI è acceso ma la chiave non va: usa «Non si collega da solo?».", "err"];
  return ["FreeLLMAPI non è ancora acceso o installato: fai il passaggio 1.", ""];
}

function setBrainChoice(v) {
  const radio = document.querySelector(`input[name=brain][value=${v}]`);
  if (radio) radio.checked = true;

  $("#setup").classList.toggle("openai", v === "openai");
  $("#setup").classList.toggle("ollama", v === "ollama");

  const freeBox = $("#freeBox");
  const openaiBox = $("#openaiBox");
  const ollamaBox = $("#ollamaBox");

  if (freeBox) freeBox.hidden = v !== "free";
  if (openaiBox) openaiBox.hidden = v !== "openai";
  if (ollamaBox) {
    ollamaBox.hidden = v !== "ollama";
    if (v === "ollama") refreshOllamaOptions(state.setup?.ollamaModel || "");
  }
}

function setVoiceChoice(v) {
  const radio = document.querySelector(`input[name=voice][value=${v}]`);
  if (radio) radio.checked = true;
  $("#setup").classList.toggle("eleven", v === "eleven");
  $("#setup").classList.toggle("voicestudio", v === "voicestudio");
}

function applyTheme(theme) {
  const t = theme === "sauron" ? "sauron" : "jarvis";
  body.dataset.theme = t;
  localStorage.setItem("jarvis_theme", t);
  window.__jarvisTheme = () => t;
  scene.setTheme?.(t);
}
window.__jarvisTheme = () => body.dataset.theme || localStorage.getItem("jarvis_theme") || "jarvis";

function openSetup() {
  const st = state.setup || {};
  const currentBrain = ["free", "openai", "ollama"].includes(st.brain) ? st.brain : "free";
  body.classList.add("show-setup");
  $("#openaiKey").value = $("#elevenKey").value = $("#calendarUrl").value = $("#freeKey").value = "";
  setBrainChoice(currentBrain);
  setState("freeState", ...freeStateText(st.free));
  if (st.free?.dashboard) $("#freeDash").href = st.free.dashboard;
  $("#openaiKey").placeholder = st.openai ? `salvata: ${st.openaiMasked} (lascia vuoto per tenerla)` : "sk-...";
  $("#elevenKey").placeholder = st.elevenlabs ? `salvata: ${st.elevenlabsMasked}` : "sk_...";
  $("#calendarUrl").placeholder = st.calendar ? "collegato (incolla un nuovo link per cambiarlo)" : "https://calendar.google.com/calendar/ical/.../basic.ics";
  setState("openaiState", st.openai ? "Collegata" : "", st.openai ? "ok" : "");
  setState("elevenState", st.elevenlabs ? "Voce ElevenLabs attiva" : "", st.elevenlabs ? "ok" : "");
  setState("calendarState", st.calendar ? (st.calendarError ? `Errore: ${st.calendarError}` : `Collegato · ${st.calendarEvents} eventi letti`) : "", st.calendar ? (st.calendarError ? "err" : "ok") : "");
  $("#setupClose").style.display = brainReady(st) ? "" : "none";
  $("#setupError").textContent = "";
  if (currentBrain === "openai" && !st.openai) setTimeout(() => $("#openaiKey").focus(), 50);
  const currentVoice = st.voiceEngine || (st.elevenlabs ? "eleven" : "free");
  setVoiceChoice(currentVoice);
  if ($("#voiceStudioVoice")) {
    $("#voiceStudioVoice").value = st.voiceStudioVoice && st.voiceStudioVoice !== "default" ? st.voiceStudioVoice : "";
  }
  const savedTheme = localStorage.getItem("jarvis_theme") || "jarvis";
  const themeRadio = document.querySelector(`input[name=theme][value=${savedTheme}]`);
  if (themeRadio) themeRadio.checked = true;
  setState(
    "voiceStudioState",
    st.voiceStudioOnline ? "VoiceStudio attivo su porta 3900" : "VoiceStudio non raggiungibile (porta 3900)",
    st.voiceStudioOnline ? "ok" : ""
  );
}

const closeSetup = () => body.classList.remove("show-setup");
document.querySelectorAll("input[name=voice]").forEach((r) =>
  r.addEventListener("change", () => r.checked && setVoiceChoice(r.value))
);
document.querySelectorAll("input[name=brain]").forEach((r) => r.addEventListener("change", () => r.checked && setBrainChoice(r.value)));

setInterval(async () => {
  if (!body.classList.contains("show-setup")) return;
  const selected = document.querySelector("input[name=brain]:checked")?.value;
  if (selected !== "free" && selected !== "ollama") return;
  try {
    state.setup = await api("/api/setup");
    if (selected === "free") setState("freeState", ...freeStateText(state.setup.free));
    if (selected === "ollama") renderOllamaSelect(state.setup.ollama, $("#ollamaModel")?.value || state.setup.ollamaModel || "");
  } catch {}
}, 4000);

$("#setupClose").addEventListener("click", closeSetup);
$("#setupBtn").addEventListener("click", () => openSetup());
$("#setupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const voiceEngine = document.querySelector("input[name=voice]:checked").value;
  const brain = document.querySelector("input[name=brain]:checked").value;
  const payload = {
    brain,
    freeKey: $("#freeKey").value.trim(),
    ollamaModel: $("#ollamaModel")?.value || "",
    openaiKey: $("#openaiKey").value.trim(),
    voiceEngine,
    voiceStudioVoice: $("#voiceStudioVoice")?.value.trim() || "default",
    elevenlabsKey: voiceEngine === "eleven" ? $("#elevenKey").value.trim() : "",
    useFreeVoice: voiceEngine === "free",
    ...($("#calendarUrl").value.trim() ? { calendarUrl: $("#calendarUrl").value.trim() } : {}),
  };
  if (brain === "openai" && !state.setup.openai && !payload.openaiKey) return ($("#setupError").textContent = "Inserisci la chiave OpenAI, oppure scegli il cervello gratuito o Ollama.");
  if (brain === "ollama" && !payload.ollamaModel) return ($("#setupError").textContent = "Seleziona un modello Ollama installato prima di attivare.");
  if (voiceEngine === "eleven" && !state.setup.elevenlabs && !payload.elevenlabsKey) return ($("#setupError").textContent = "Inserisci la chiave ElevenLabs oppure scegli un'altra voce.");

  $("#setupSave").disabled = true;
  $("#setupSave").textContent = "VERIFICA IN CORSO…";
  $("#setupError").textContent = "";
  try {
    const r = await api("/api/setup", { method: "POST", body: JSON.stringify(payload) });
    if (r.errors.openai) setState("openaiState", r.errors.openai, "err");
    if (r.errors.free) setState("freeState", r.errors.free, "err");
    if (r.errors.ollama) setState("ollamaState", r.errors.ollama, "err");
    if (r.errors.elevenlabs) setState("elevenState", r.errors.elevenlabs, "err");
    if (r.errors.voicestudio) setState("voiceStudioState", r.errors.voicestudio, "err");
    if (r.errors.calendar) setState("calendarState", r.errors.calendar, "err");
    state.setup = r.status;
    if (!r.ok) return ($("#setupError").textContent = r.errors.voicestudio || "Controlla i campi evidenziati.");
    state = { ...state, ...(await api("/api/bootstrap")) };
    mouth.cache = new Map();
    refreshSetupBadge();
    renderAgenda();
    applyTheme(document.querySelector("input[name=theme]:checked")?.value || "jarvis");
    closeSetup();
  } catch (err) {
    $("#setupError").textContent = `Errore: ${err.message}`;
  } finally {
    $("#setupSave").disabled = false;
    $("#setupSave").textContent = "ATTIVA JARVIS";
  }
});

setInterval(() => {
  if (pendingQuestion && mode === "listen") { const q = pendingQuestion; pendingQuestion = null; process(q); }
}, 300);

boot();
