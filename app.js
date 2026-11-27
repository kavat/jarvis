// ============================================================================
// app.js — Controllore principale dell'interfaccia J.A.R.V.I.S. / Sauron
// ============================================================================
// Allineato agli elementi reali presenti in index.html:
// - Canvas 3D: #gl  |  Etichette 3D: #labels
// - Topbar: #statusText, #brainChip, #brainName, #clock, #date
// - Pannelli: #stats, #timeline (#agenda), #thinking (#synapses, #thinkTime)
// - Sottotitoli e microfono: #you, #says, #micBar
// - Gate iniziale: #gate (#gateText)
// - Modale configurazione: #setup, #setupForm, #setupClose, #setupSave, #setupError
// - Barra controlli & input testo: #setupBtn, #pauseBtn, #fsBtn, #typeBox
// - Diagnostica: #debug (#debugState, #debugMic, #debugEngine, #debugRec,
//                 #debugVoice, #debugMind, #debugText, #debugError, #debugNet)
// ============================================================================

import { JarvisScene } from "./scene.js";
import { Ears, Mouth, sfx } from "./audio.js";
import { HoloWindowManager } from "./window.js";
import { HandTracker } from "./hand.js";

// Helper rapido per recuperare un elemento del DOM tramite ID
const $ = (id) => document.getElementById(id);

// Stato globale dell'applicazione
let state = {
  settings: {
    wakeWord: "jarvis",   // Parola di attivazione vocale
    voiceName: "",        // Voce opzionale per SpeechSynthesis
    voiceRate: 1.0,       // Velocità di lettura
    voicePitch: 0.94,     // Tonalità della voce
    addressAs: "Signore", // Appellativo usato nelle risposte
    city: "",             // Città opzionale
  },
  briefing: { today: [] }, // Eventi dell'agenda odierna
  setup: {},             // Stato configurazione cervelli / voce / calendario / tema
};

// Flag di stato per ascolto, elaborazione e sintesi vocale
let awake = false;          // True quando J.A.R.V.I.S. ha risposto alla wake word
let sleeping = false;       // True quando è in standby esplicito
let busy = false;           // True durante una richiesta a /api/chat
let speaking = false;      // True mentre sta parlando (evita che il microfono capti l'eco)
let lastSpokenAt = 0;      // Timestamp dell'ultima frase pronunciata
let history = [];           // Cronologia recente della conversazione
let pendingAgenda = null;   // Eventuale impegno in attesa di conferma
let netCheckTimer = null;   // Timer per il controllo connessione ogni 60 secondi
let thinkTimerId = null;    // Timer per il contatore secondi durante #thinking
let thinkStartTime = 0;     // Timestamp di inizio elaborazione

// ============================================================================
// Utilità API, Orologio e Pannello Diagnostica
// ============================================================================

// Esegue una chiamata JSON verso il server e solleva un errore in caso di status >= 400
async function api(url, opts = {}) {
  const r = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

// Aggiorna in sicurezza il testo di un elemento di diagnostica se presente nel DOM
function debug(id, val) {
  const el = $(id);
  if (el) el.textContent = val;
}

// Aggiorna #statusText, data-mode sul <body> e la riga STATO in #debug
function setStatus(label, mode = "") {
  const el = $("statusText");
  if (el) el.textContent = label;
  document.body.dataset.mode = mode;
  debug("debugState", label);

  // Gestisce il box #thinking e il contatore #thinkTime quando è in modalità "think"
  const thinkingBox = $("thinking");
  if (mode === "think") {
    if (thinkingBox) thinkingBox.hidden = false;
    thinkStartTime = performance.now();
    clearInterval(thinkTimerId);
    thinkTimerId = setInterval(() => {
      const elapsed = ((performance.now() - thinkStartTime) / 1000).toFixed(1);
      const tEl = $("thinkTime");
      if (tEl) tEl.textContent = `${elapsed}s`;
    }, 100);
  } else {
    clearInterval(thinkTimerId);
    if (thinkingBox) thinkingBox.hidden = true;
  }
}

// Aggiorna #you e #debugText con ciò che l'utente ha detto o scritto
function showHeard(text) {
  const el = $("you");
  if (el) el.textContent = text || "";
  debug("debugText", text || "—");
}

// Aggiorna #says con la risposta di J.A.R.V.I.S.
function showReply(text) {
  const el = $("says");
  if (el) el.textContent = text || "";
}

// Aggiorna ogni secondo #clock e #date nell'header
function startClock() {
  const update = () => {
    const now = new Date();
    const clockEl = $("clock");
    const dateEl = $("date");
    if (clockEl) {
      clockEl.textContent = now.toLocaleTimeString("it-IT", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    }
    if (dateEl) {
      dateEl.textContent = now
        .toLocaleDateString("it-IT", {
          weekday: "short",
          day: "2-digit",
          month: "short",
        })
        .toUpperCase();
    }
  };
  update();
  setInterval(update, 1000);
}

// ============================================================================
// Tema Grafico (J.A.R.V.I.S. / Sauron)
// ============================================================================

function applyTheme(theme) {
  const next = theme === "sauron" ? "sauron" : "jarvis";
  document.body.dataset.theme = next;
  localStorage.setItem("jarvis_theme", next);

  // Rende noto il tema attivo ad audio.js
  window.__jarvisTheme = () => next;

  // Sincronizza il radio button del tema dentro il form di configurazione
  const radio = document.querySelector(`#setupForm input[name="theme"][value="${next}"]`);
  if (radio) radio.checked = true;

  // Aggiorna la scena 3D
  scene?.setTheme?.(next);
}

// ============================================================================
// Scena 3D (#gl), Finestre Olografiche e Hand Tracking
// ============================================================================

function ensureGlCanvas() {
  let canvas = $("gl") || document.querySelector("canvas");
  if (!canvas || canvas.tagName !== "CANVAS") {
    canvas = document.createElement("canvas");
    canvas.id = "gl";
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;display:block;z-index:1;";
    document.body.prepend(canvas);
  }
  return canvas;
}

function ensureLabelsContainer() {
  let layer = $("labels");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "labels";
    document.body.appendChild(layer);
  }
  return layer;
}

// Inizializza la scena 3D sul canvas #gl di index.html
const scene = new JarvisScene(ensureGlCanvas(), ensureLabelsContainer());

// Gestore delle finestre olografiche flottanti
const windows = new HoloWindowManager({
  onSound: (kind) => {
    if (kind === "grab" || kind === "open") sfx.tick();
    else if (kind === "drop" || kind === "close") sfx.listen();
  },
});

// Gestore del tracciamento mani tramite webcam
const hands = new HandTracker({
  onMove: (pt) => windows.handleHandMove(pt),
  onPinchStart: (pt) => {
    const hit = windows.handleHandPinchStart(pt);
    if (hit) scene?.burstSynapses?.(20);
  },
  onPinchEnd: () => windows.handleHandPinchEnd(),
  onState: (msg) => debug("debugError", msg),
});

// Precarica il modello mani e avvia la webcam in background senza bloccare l'UI
async function preloadHandTracking() {
  try {
    await hands.ensureModel();
    await hands.start();
  } catch (err) {
    debug("debugError", `MANI: ${err?.message || "non disponibili"}`);
  }
}

// Restituisce la finestra olografica attualmente in primo piano
function getTopWindow() {
  const list = [...windows.windows.values()].sort(
    (a, b) => (Number(b.el.style.zIndex) || 61) - (Number(a.el.style.zIndex) || 61)
  );
  return list[0] || null;
}

// Aggiorna periodicamente il contatore #synapses durante l'elaborazione o la conversazione
function startSynapseCounter() {
  setInterval(() => {
    const synEl = $("synapses");
    if (synEl && typeof scene?.synapses === "number") {
      synEl.textContent = String(scene.synapses);
    }
  }, 150);
}

// ============================================================================
// Voce (Mouth) e Microfono (Ears)
// ============================================================================

const mouth = new Mouth({
  // Collega il volume della voce alla scena 3D
  onLevel: (lvl) => scene?.setLevel?.(lvl),
  // All'inizio della sintesi vocale imposta lo stato PARLA
  onStart: () => {
    speaking = true;
    setStatus("PARLA", "speak");
    scene?.setSpeaking?.(true);
  },
  // Al termine della sintesi vocale riprende l'ascolto o lo standby
  onEnd: () => {
    speaking = false;
    lastSpokenAt = Date.now();
    scene?.setSpeaking?.(false);
    setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
  },
});

// Mostra la risposta in #says, applica i parametri vocali e avvia la riproduzione
function speak(text, meta = {}) {
  showReply(text);
  mouth.setVoice?.({
    name: state.settings.voiceName,
    rate: state.settings.voiceRate,
    pitch: state.settings.voicePitch,
  });
  mouth.say(text, meta);
  return text;
}

const ears = new Ears({
  onFinal: (text) => {
    if (!text) return;
    if (speaking || Date.now() - lastSpokenAt < 450) return;
    showHeard(text);
    handleVoiceInput(text);
  },
  onInterim: (text) => {
    if (!text) return;
    if (speaking || Date.now() - lastSpokenAt < 450) return;
    showHeard(text);
  },
  onState: (rec) => debug("debugRec", rec),
  onEngine: (eng) => debug("debugEngine", eng),
  // Aggiorna sia la barra visiva #micBar che la riga MIC nella diagnostica
  onMic: (mic, rms = 0) => {
    const pct = Math.max(0, Math.min(100, Math.round((mic || 0) * 100)));
    const bar = $("micBar");
    if (bar) bar.style.width = `${pct}%`;
    scene?.setMic?.(mic || 0);
    debug("debugMic", `${pct}% (rms ${Number(rms || 0).toFixed(3)})`);
  },
  onError: (err) => debug("debugError", err || "—"),
});

// ============================================================================
// Monitoraggio connessione Internet (avvio + ogni 60s) e fallback Ollama
// ============================================================================

// Crea il bannerino di rete in alto e aggiunge <dt>RETE</dt><dd id="debugNet"> dentro #debug dl
function ensureNetBanner() {
  let banner = document.getElementById("netBanner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "netBanner";
    banner.style.cssText = [
      "position:fixed",
      "top:12px",
      "left:50%",
      "transform:translateX(-50%)",
      "z-index:80",
      "padding:5px 14px",
      "border-radius:999px",
      "font-size:11px",
      "letter-spacing:0.12em",
      "text-transform:uppercase",
      "backdrop-filter:blur(10px)",
      "-webkit-backdrop-filter:blur(10px)",
      "border:1px solid rgba(92,225,255,0.35)",
      "background:rgba(7,18,32,0.78)",
      "color:#dff8ff",
      "pointer-events:none",
      "transition:all 0.2s ease",
    ].join(";");
    document.body.appendChild(banner);
  }

  const dbg = $("debug");
  if (!dbg) return banner;

  // Rimuove eventuali div extra creati in precedenza fuori da <dl>
  for (const oldDiv of [...dbg.querySelectorAll(":scope > div:not(.dh)")]) {
    if (oldDiv.querySelector("#debugNet")) oldDiv.remove();
  }

  // Rimuove eventuali ID duplicati all'interno di #debug
  const seenIds = new Set();
  for (const el of [...dbg.querySelectorAll("[id]")]) {
    if (seenIds.has(el.id)) el.remove();
    else seenIds.add(el.id);
  }

  // Inserisce la coppia <dt>RETE</dt><dd id="debugNet"> dentro <dl>
  if (!document.getElementById("debugNet")) {
    const dl = dbg.querySelector("dl");
    const dt = document.createElement("dt");
    dt.textContent = "RETE";
    const dd = document.createElement("dd");
    dd.id = "debugNet";
    dd.textContent = "VERIFICA…";
    if (dl) dl.append(dt, dd);
    else dbg.append(dt, dd);
  }

  return banner;
}

// Aggiorna bannerino, diagnostica RETE e chip/badge del cervello
function renderNetStatus(info) {
  const banner = ensureNetBanner();
  const isOnline = !!info?.online;

  if (isOnline) {
    banner.textContent = "CONNESSIONE INTERNET PRESENTE";
    banner.style.borderColor = "rgba(74, 222, 128, 0.55)";
    banner.style.background = "rgba(6, 28, 18, 0.82)";
    banner.style.color = "#bbf7d0";
    debug("debugNet", "CONNESSIONE INTERNET PRESENTE");
  } else {
    const olNote = info?.ollamaOnline ? " · CERVELLO OLLAMA (TEMP)" : " · OLLAMA NON RAGGIUNGIBILE";
    banner.textContent = `CONNESSIONE INTERNET NON PRESENTE${olNote}`;
    banner.style.borderColor = "rgba(255, 106, 26, 0.7)";
    banner.style.background = "rgba(38, 12, 5, 0.88)";
    banner.style.color = "#fed7aa";
    debug("debugNet", `CONNESSIONE INTERNET NON PRESENTE${olNote}`);
  }

  if (info?.activeBrain === "ollama") {
    const m = info.ollamaModels?.[0] || state.setup?.ollamaModel || "OLLAMA";
    showBrain({ provider: isOnline ? "OLLAMA" : "OLLAMA OFFLINE", model: m }, false);
  } else if (isOnline) {
    refreshSetupBadge();
  }
}

// Verifica lo stato reale della rete e di Ollama tramite /api/net/health?force=1
async function checkInternetStatus() {
  ensureNetBanner();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    renderNetStatus({
      online: false,
      fallbackOllama: true,
      activeBrain: "ollama",
      ollamaOnline: !!(state.setup?.ollama?.online),
      ollamaModels: state.setup?.ollama?.models || [],
    });
  }
  try {
    const info = await api("/api/net/health?force=1");
    renderNetStatus(info);
    return info;
  } catch {
    const fallbackInfo = {
      online: false,
      fallbackOllama: true,
      activeBrain: "ollama",
      ollamaOnline: !!(state.setup?.ollama?.online),
      ollamaModels: state.setup?.ollama?.models || [],
    };
    renderNetStatus(fallbackInfo);
    return fallbackInfo;
  }
}

function startInternetMonitor() {
  checkInternetStatus();
  clearInterval(netCheckTimer);
  netCheckTimer = setInterval(checkInternetStatus, 60_000);
  window.addEventListener("online", checkInternetStatus);
  window.addEventListener("offline", checkInternetStatus);
}

// ============================================================================
// Chip Cervello (#brainChip / #brainName) e Modale Configurazione (#setup)
// ============================================================================

function brainReady() {
  const s = state.setup || {};
  return !!(s.ready || s.freeReady || s.hasOpenAI || s.ollama?.online);
}

function showBrain(brain, save = true) {
  if (!brain) return;
  const label = [brain.provider, brain.model].filter(Boolean).join(" · ").toUpperCase();
  if (!label) return;
  debug("debugMind", label);
  const chip = $("brainChip");
  const nameEl = $("brainName");
  if (nameEl) nameEl.textContent = label;
  if (chip) chip.hidden = false;
  if (save) state.lastBrain = brain;
}

function refreshSetupBadge() {
  const s = state.setup || {};
  const brain = s.brain || "free";
  if (brain === "ollama") {
    const m = s.ollamaModel || s.ollama?.models?.[0] || "OLLAMA";
    showBrain({ provider: "OLLAMA", model: m }, false);
  } else if (brain === "openai") {
    showBrain({ provider: "OPENAI", model: s.openaiModel || "GPT" }, false);
  } else {
    const count = s.freeModels?.length || 0;
    showBrain({ provider: "GRATIS", model: count ? `${count} MODELLI PRONTI` : "ATTIVO" }, false);
  }
}

// Aggiorna la visibilità dei box interni a #setup in base al cervello selezionato
function syncSetupBoxes() {
  const selectedBrain = document.querySelector('#setupForm input[name="brain"]:checked')?.value || "free";
  const freeBox = $("freeBox");
  const openaiBox = $("openaiBox");
  const ollamaBox = $("ollamaBox");
  if (freeBox) freeBox.hidden = selectedBrain !== "free";
  if (openaiBox) openaiBox.hidden = selectedBrain !== "openai";
  if (ollamaBox) ollamaBox.hidden = selectedBrain !== "ollama";
}

function openSetup() {
  syncSetupBoxes();
  const setupEl = $("setup");
  if (setupEl) setupEl.classList.add("open");
}

function closeSetup() {
  const setupEl = $("setup");
  if (setupEl) setupEl.classList.remove("open");
  const errEl = $("setupError");
  if (errEl) errEl.textContent = "";
}

// ============================================================================
// Agenda Giornaliera (#agenda in index.html)
// ============================================================================

function renderAgenda() {
  const list = $("agenda");
  if (!list) return;
  const items = state.briefing?.today || [];
  if (!items.length) {
    list.innerHTML = `<li class="empty">Nessun impegno registrato per oggi.</li>`;
    return;
  }
  list.innerHTML = items
    .map(
      (ev) =>
        `<li><time>${ev.time || "Giorno"}</time><span>${ev.title}</span></li>`
    )
    .join("");
}

// ============================================================================
// Wake Word e Comandi Locali / AI
// ============================================================================

const OPEN_WIN_CMD = /^(?:apri|crea|mostra|nuova)\s+(?:una\s+)?(?:finestra|scheda|pannello)(?:\s+(?:di|per|su|con))?\s*(.*)$/i;
const CLOSE_WIN_CMD = /^(?:chiudi)\s+(?:tutte\s+le\s+|le\s+)?(?:finestre|schede|pannelli)$/i;
const EXPAND_WIN_CMD = /^(?:ingrandisci|allarga|aumenta)\s+(?:la\s+)?(?:finestra|scheda|pannello)$/i;
const SHRINK_WIN_CMD = /^(?:rimpicciolisci|restringi|riduci)\s+(?:la\s+)?(?:finestra|scheda|pannello)$/i;
const CLOSE_ACTIVE_WIN_CMD = /^(?:chiudi)\s+(?:la\s+)?(?:finestra|scheda|pannello)(?:\s+attiva)?$/i;
const HAND_ON_CMD = /^(?:attiva|accendi)\s+(?:le\s+)?(?:mani|webcam|telecamera|hand\s*tracking)$/i;
const HAND_OFF_CMD = /^(?:disattiva|spegni)\s+(?:le\s+)?(?:mani|webcam|telecamera|hand\s*tracking)$/i;
const THEME_SAURON_CMD = /(?:modalit[àa]|tema|passa\s+a|attiva)\s+sauron/i;
const THEME_JARVIS_CMD = /(?:modalit[àa]|tema|passa\s+a|attiva)\s+jarvis/i;
const SLEEP_CMD = /^(?:riposa|vai\s+in\s+standby|buonanotte|stop\s+ascolto)$/i;

function handleVoiceInput(rawText) {
  const wake = (state.settings.wakeWord || "jarvis").toLowerCase().trim();
  const lower = rawText.toLowerCase().trim();

  if (sleeping) {
    if (lower.includes(wake) || lower.includes("svegliati")) {
      sleeping = false;
      awake = true;
      sfx.wake();
      setStatus("IN ASCOLTO", "listen");
      speak(`Eccomi, ${state.settings.addressAs}.`);
    }
    return;
  }

  if (!awake) {
    if (!lower.includes(wake)) return;
    awake = true;
    sfx.wake();
    setStatus("IN ASCOLTO", "listen");
    const stripped = rawText.replace(new RegExp(wake, "ig"), "").replace(/^[,.\s!?-]+/, "").trim();
    if (!stripped) {
      speak(`Sì, ${state.settings.addressAs}?`);
      return;
    }
    handleIntent(stripped);
    return;
  }

  const cleaned = rawText.replace(new RegExp(`^${wake}[,.\\s!?-]*`, "i"), "").trim();
  if (!cleaned) return;
  handleIntent(cleaned);
}

async function handleIntent(text) {
  const cleanCmd = text.replace(/[.!?]+$/, "").trim();
  if (!cleanCmd) return;

  if (EXPAND_WIN_CMD.test(cleanCmd)) {
    const top = getTopWindow();
    if (!top) return speak(`Non ci sono finestre aperte, ${state.settings.addressAs}.`);
    windows.stepSize(top.id, 1.25);
    return speak(`Finestra ingrandita, ${state.settings.addressAs}.`);
  }

  if (SHRINK_WIN_CMD.test(cleanCmd)) {
    const top = getTopWindow();
    if (!top) return speak(`Non ci sono finestre aperte, ${state.settings.addressAs}.`);
    windows.stepSize(top.id, 0.75);
    return speak(`Finestra ridotta, ${state.settings.addressAs}.`);
  }

  if (CLOSE_ACTIVE_WIN_CMD.test(cleanCmd)) {
    const top = getTopWindow();
    if (!top) return speak(`Non ci sono finestre aperte, ${state.settings.addressAs}.`);
    windows.close(top.id);
    return speak(`Finestra chiusa, ${state.settings.addressAs}.`);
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
    const agendaSummary = (state.briefing?.today || []).length
      ? state.briefing.today.slice(0, 4).map((e) => `${e.time || "Giorno"} · ${e.title}`).join("\n")
      : "Nessun impegno immediato in agenda.";

    windows.create({
      tag: isNotes ? "BLOCCO NOTE" : "INTERFACCIA SPAZIALE",
      title,
      editable: isNotes,
      content: isNotes ? "" : `Stato: operativo\nOra locale: ${new Date().toLocaleTimeString("it-IT")}\n\n${agendaSummary}`,
    });

    if (!hands.active) {
      hands.start().catch(() => {});
    }
    scene?.burstSynapses?.(35);

    return speak(`Finestra ${subject || "olografica"} aperta, ${state.settings.addressAs}.`);
  }

  if (HAND_ON_CMD.test(cleanCmd)) {
    hands.start().catch(() => {});
    return speak(`Tracciamento mani attivato, ${state.settings.addressAs}.`);
  }

  if (HAND_OFF_CMD.test(cleanCmd)) {
    hands.stop();
    return speak(`Tracciamento mani disattivato, ${state.settings.addressAs}.`);
  }

  if (THEME_SAURON_CMD.test(cleanCmd)) {
    applyTheme("sauron");
    return speak("Protocollo Sauron attivato.");
  }

  if (THEME_JARVIS_CMD.test(cleanCmd)) {
    applyTheme("jarvis");
    return speak(`Interfaccia J.A.R.V.I.S. ripristinata, ${state.settings.addressAs}.`);
  }

  if (SLEEP_CMD.test(cleanCmd)) {
    awake = false;
    sleeping = true;
    setStatus("STANDBY", "");
    return speak(`In standby, ${state.settings.addressAs}.`);
  }

  if (pendingAgenda) {
    const yes = /^(?:s[ìi]|conferma|ok|vai|procedi|salva)/i.test(cleanCmd);
    const no = /^(?:no|annulla|lascia\s+stare)/i.test(cleanCmd);
    if (yes) {
      const ev = pendingAgenda;
      pendingAgenda = null;
      try {
        const res = await api("/api/agenda", { method: "POST", body: JSON.stringify(ev) });
        state.briefing.today = res.today || state.briefing.today;
        renderAgenda();
        return speak(`Impegno "${ev.title}" salvato in agenda, ${state.settings.addressAs}.`);
      } catch {
        return speak("Non sono riuscito a salvare l'impegno in agenda.");
      }
    }
    if (no) {
      pendingAgenda = null;
      return speak("Operazione annullata.");
    }
  }

  if (busy) return;
  busy = true;
  setStatus("ELABORO…", "think");
  scene?.setMode?.("think");
  scene?.burstSynapses?.(28);

  try {
    const res = await api("/api/chat", {
      method: "POST",
      body: JSON.stringify({
        message: text,
        history: history.slice(-10),
        time: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
        date: new Date().toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    });

    if (res.brain) showBrain(res.brain);
    if (res.agenda?.today) {
      state.briefing.today = res.agenda.today;
      renderAgenda();
    }
    if (res.pendingAgenda) {
      pendingAgenda = res.pendingAgenda;
    }

    const reply = res.reply || "Operazione completata.";
    history.push({ role: "user", content: text }, { role: "assistant", content: reply });
    if (history.length > 20) history = history.slice(-20);

    speak(reply, { audio: res.audio });
  } catch (err) {
    speak(`Si è verificato un errore: ${err.message}`);
  } finally {
    busy = false;
    if (!speaking) setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
  }
}

// ============================================================================
// Eventi UI Allineati a index.html (#gate, #setup, #controls, #typeBox)
// ============================================================================

function bindUI() {
  // Overlay iniziale #gate
  const gate = $("gate");
  const activateGate = () => {
    if (gate) gate.hidden = true;
    awake = true;
    setStatus("IN ASCOLTO", "listen");
    scene?.wake?.();
    sfx.wake();
    ears.start().catch((err) => debug("debugError", `MIC: ${err?.message || err}`));
    if (!hands.active) preloadHandTracking();
  };
  gate?.addEventListener("click", activateGate);

  // Cambio radio button cervello nel form #setupForm
  document.querySelectorAll('#setupForm input[name="brain"]').forEach((r) => {
    r.addEventListener("change", syncSetupBoxes);
  });

  // Cambio radio button tema nel form #setupForm
  document.querySelectorAll('#setupForm input[name="theme"]').forEach((r) => {
    r.addEventListener("change", () => applyTheme(r.value));
  });

  // Pulsante CONFIGURA e chiusura modale #setup
  $("setupBtn")?.addEventListener("click", openSetup);
  $("setupClose")?.addEventListener("click", closeSetup);
  $("setup")?.addEventListener("click", (e) => {
    if (e.target === $("setup")) closeSetup();
  });

  // Salvataggio configurazione tramite /api/setup
  $("setupForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = $("setupError");
    if (errEl) errEl.textContent = "";

    const brain = document.querySelector('#setupForm input[name="brain"]:checked')?.value || "free";
    const voice = document.querySelector('#setupForm input[name="voice"]:checked')?.value || "free";
    const theme = document.querySelector('#setupForm input[name="theme"]:checked')?.value || "jarvis";

    const payload = {
      brain,
      voice,
      theme,
      freeKey: $("freeKey")?.value.trim() || "",
      openaiKey: $("openaiKey")?.value.trim() || "",
      ollamaModel: $("ollamaModel")?.value || "",
      elevenKey: $("elevenKey")?.value.trim() || "",
      voiceStudioVoice: $("voiceStudioVoice")?.value.trim() || "",
      calendarUrl: $("calendarUrl")?.value.trim() || "",
    };

    try {
      const saved = await api("/api/setup", { method: "POST", body: JSON.stringify(payload) });
      state.setup = { ...state.setup, ...saved };
      if (saved.briefing?.today) {
        state.briefing.today = saved.briefing.today;
        renderAgenda();
      }
      applyTheme(theme);
      refreshSetupBadge();
      closeSetup();
      speak(`Configurazione aggiornata, ${state.settings.addressAs}.`);
    } catch (err) {
      if (errEl) errEl.textContent = err.message || "Errore durante il salvataggio.";
    }
  });

  // Pulsante PAUSA / RIPRENDI ascolto (#pauseBtn)
  $("pauseBtn")?.addEventListener("click", () => {
    const btn = $("pauseBtn");
    if (!ears.paused) {
      ears.pause();
      sleeping = true;
      awake = false;
      setStatus("IN PAUSA", "");
      if (btn) btn.querySelector("span").textContent = "RIPRENDI";
    } else {
      ears.resume();
      sleeping = false;
      awake = true;
      setStatus("IN ASCOLTO", "listen");
      if (btn) btn.querySelector("span").textContent = "PAUSA";
    }
  });

  // Pulsante SCHERMO INTERO (#fsBtn)
  $("fsBtn")?.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // Form testuale #typeBox in index.html
  const typeBox = $("typeBox");
  const typeInput = typeBox?.querySelector("input");
  typeBox?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = typeInput?.value.trim();
    if (!val) return;
    typeInput.value = "";
    showHeard(val);
    awake = true;
    sleeping = false;
    handleIntent(val);
  });

  // Scorciatoie da tastiera indicate in #controls (D, T, W, R, J, + H per mani)
  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    const isTypingField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    // Esc chiude la modale #setup se aperta
    if (e.key === "Escape" && $("setup")?.classList.contains("open")) {
      closeSetup();
      return;
    }

    if (isTypingField) return;

    // D -> mostra/nasconde il pannello #debug
    if (e.key === "d" || e.key === "D") {
      const dbg = $("debug");
      if (dbg) dbg.hidden = !dbg.hidden;
    }

    // T -> mette il focus sul campo di scrittura #typeBox
    if (e.key === "t" || e.key === "T") {
      e.preventDefault();
      typeInput?.focus();
    }

    // W -> risveglia J.A.R.V.I.S.
    if (e.key === "w" || e.key === "W") {
      awake = true;
      sleeping = false;
      sfx.wake();
      scene?.wake?.();
      setStatus("IN ASCOLTO", "listen");
      speak(`Sì, ${state.settings.addressAs}?`);
    }

    // R -> resetta stato conversazione e finestre
    if (e.key === "r" || e.key === "R") {
      mouth.stop();
      history = [];
      pendingAgenda = null;
      showHeard("");
      showReply("");
      setStatus("IN ASCOLTO", "listen");
    }

    // J -> apre o chiude il pannello #setup
    if (e.key === "j" || e.key === "J") {
      if ($("setup")?.classList.contains("open")) closeSetup();
      else openSetup();
    }

    // H -> attiva/disattiva tracciamento mani
    if (e.key === "h" || e.key === "H") {
      hands.toggle();
    }
  });
}

// ============================================================================
// Avvio Applicazione (boot)
// ============================================================================

async function boot() {
  startClock();
  startSynapseCounter();
  applyTheme(localStorage.getItem("jarvis_theme") || "jarvis");
  bindUI();
  startInternetMonitor();

  windows.restoreFromLocal({ silent: true });
  preloadHandTracking();

  try {
    state = await api("/api/bootstrap");
    if (state.settings) {
      state.settings = { ...state.settings, ...state.settings };
    }
    applyTheme(localStorage.getItem("jarvis_theme") || state.setup?.theme || "jarvis");
    refreshSetupBadge();
    await windows.restore({ silent: true });
    if (!brainReady()) openSetup();
  } catch {
    debug("debugError", "server non raggiungibile");
    const gateText = $("gateText");
    if (gateText) gateText.textContent = "CLICCA PER AVVIARE (OFFLINE)";
  }

  renderAgenda();
  setStatus("STANDBY", "");

  fetch("/api/voice/health")
    .then((r) => r.json())
    .then((h) =>
      debug(
        "debugVoice",
        h.elevenlabs ? "ELEVENLABS" : h.tts ? `NEURALE GRATUITA${h.whisper ? " + WHISPER" : ""}` : "BROWSER"
      )
    )
    .catch(() => {});
}

boot();
