// ============================================================================
// app.js — Orchestrazione centrale di J.A.R.V.I.S. / Sauron
// ============================================================================
// Collega:
// - Motore 3D olografico (JarvisScene)
// - Finestre spaziali persistenti (HoloWindowManager)
// - Tracciamento mani tramite webcam precaricato in background (HandTracker)
// - Sintesi e riconoscimento vocale (Mouth, Ears, SoundFX)
// - Monitoraggio rete (all'avvio + ogni 60s) con bannerino, diagnostica e fallback Ollama
// ============================================================================

import { JarvisScene } from "./scene.js";
import { Ears, Mouth, SoundFX } from "./audio.js";
import { HoloWindowManager } from "./window.js";
import { HandTracker } from "./hand.js";

const $ = (id) => document.getElementById(id);

let state = {
  settings: {
    wakeWord: "jarvis",
    voiceName: "",
    voiceRate: 1.0,
    voicePitch: 0.94,
    addressAs: "Signore",
    city: "",
  },
  briefing: { today: [] },
  setup: {},
};

let awake = false;
let sleeping = false;
let busy = false;
let speaking = false;
let lastSpokenAt = 0;
let history = [];
let pendingAgenda = null;
let netCheckTimer = null;

// ============================================================================
// Helper API & Diagnostica
// ============================================================================
async function api(url, opts = {}) {
  const r = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

function debug(id, val) {
  const el = $(id);
  if (el) el.textContent = val;
}

function setStatus(label, mode = "") {
  const el = $("status");
  if (el) el.textContent = label;
  document.body.dataset.mode = mode;
  debug("debugState", label);
}

function showHeard(text) {
  const el = $("heard");
  if (el) el.textContent = text;
  debug("debugText", text || "—");
}

function showReply(text) {
  const el = $("reply");
  if (el) el.textContent = text;
}

// ============================================================================
// Tema J.A.R.V.I.S. / Sauron
// ============================================================================
function applyTheme(theme) {
  const next = theme === "sauron" ? "sauron" : "jarvis";
  document.body.dataset.theme = next;
  localStorage.setItem("jarvis_theme", next);
  const btn = $("themeBtn");
  if (btn) btn.textContent = next === "sauron" ? "TEMA: SAURON" : "TEMA: J.A.R.V.I.S.";
  scene?.setTheme?.(next);
}

// ============================================================================
// Scena 3D, Finestre Olografiche e Hand Tracking (precaricato)
// ============================================================================
const sfx = new SoundFX();
const scene = new JarvisScene($("stage"));

const windows = new HoloWindowManager({
  onSound: (kind) => {
    if (kind === "grab" || kind === "open") sfx.tick();
    else if (kind === "drop" || kind === "close") sfx.listen();
  },
});

const hands = new HandTracker({
  onMove: (pt) => windows.handleHandMove(pt),
  onPinchStart: (pt) => {
    const hit = windows.handleHandPinchStart(pt);
    if (hit) scene.burstSynapses(20);
  },
  onPinchEnd: () => windows.handleHandPinchEnd(),
  onState: (msg) => debug("debugError", msg),
});

// Precarica il modello MediaPipe e avvia la webcam in background senza bloccare l'UI
async function preloadHandTracking() {
  try {
    await hands.ensureModel();
    await hands.start();
  } catch (err) {
    debug("debugError", `MANI: ${err?.message || "non disponibili"}`);
  }
}

// Restituisce la finestra in primo piano (zIndex più alto)
function getTopWindow() {
  const list = [...windows.windows.values()].sort(
    (a, b) => (Number(b.el.style.zIndex) || 61) - (Number(a.el.style.zIndex) || 61)
  );
  return list[0] || null;
}

// ============================================================================
// Voce (Mouth + Ears)
// ============================================================================
const mouth = new Mouth({
  onStart: () => {
    speaking = true;
    setStatus("PARLA", "speak");
    scene?.setSpeaking?.(true);
  },
  onEnd: () => {
    speaking = false;
    lastSpokenAt = Date.now();
    scene?.setSpeaking?.(false);
    setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
  },
});

function speak(text, meta = {}) {
  showReply(text);
  mouth.setVoice({
    name: state.settings.voiceName,
    rate: state.settings.voiceRate,
    pitch: state.settings.voicePitch,
  });
  mouth.say(text, meta);
  return text;
}

const ears = new Ears({
  onResult: ({ text, isFinal }) => {
    if (!text) return;
    // Evita eco mentre J.A.R.V.I.S. sta parlando o nei primissimi ms successivi
    if (speaking || Date.now() - lastSpokenAt < 450) return;
    showHeard(text);
    if (isFinal) {
      handleVoiceInput(text);
    }
  },
  onEngine: (eng) => debug("debugEngine", eng),
  onMic: (mic) => debug("debugMic", mic),
  onRec: (rec) => debug("debugRec", rec),
  onError: (err) => debug("debugError", err || "—"),
});

// ============================================================================
// Monitoraggio connessione Internet (avvio + ogni 60s) e fallback Ollama
// ============================================================================
function ensureNetBanner() {
  let banner = document.getElementById("netBanner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "netBanner";
    banner.style.cssText = [
      "position:fixed",
      "top:14px",
      "left:50%",
      "transform:translateX(-50%)",
      "z-index:80",
      "padding:6px 14px",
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

  const dbg = document.getElementById("debug");
  if (!dbg) return banner;

  // Rimuove eventuali vecchi contenitori extra fuori da <dl>
  for (const oldDiv of [...dbg.querySelectorAll(":scope > div:not(.dh)")]) {
    if (oldDiv.querySelector("#debugNet")) oldDiv.remove();
  }

  // Rimuove eventuali id duplicati dentro #debug
  const seenIds = new Set();
  for (const el of [...dbg.querySelectorAll("[id]")]) {
    if (seenIds.has(el.id)) el.remove();
    else seenIds.add(el.id);
  }

  // Inserisce <dt>RETE</dt><dd id="debugNet"> dentro <dl> con lo stesso stile delle altre voci
  if (!document.getElementById("debugNet")) {
    const dl = dbg.querySelector("dl");
    const dt = document.createElement("dt");
    dt.textContent = "RETE";
    const dd = document.createElement("dd");
    dd.id = "debugNet";
    dd.textContent = "VERIFICA…";

    if (dl) {
      dl.append(dt, dd);
    } else {
      dbg.append(dt, dd);
    }
  }

  return banner;
}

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

  // Aggiorna la badge del cervello attivo senza alterare state.setup salvato
  if (info?.activeBrain === "ollama") {
    const m = info.ollamaModels?.[0] || state.setup?.ollamaModel || "OLLAMA";
    showBrain({ provider: isOnline ? "OLLAMA" : "OLLAMA OFFLINE", model: m, via: `ollama/${m}` }, false);
  } else if (isOnline) {
    refreshSetupBadge();
  }
}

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
// Badge Cervello & Setup
// ============================================================================
function brainReady() {
  const s = state.setup || {};
  return !!(s.ready || s.freeReady || s.hasOpenAI || s.ollama?.online);
}

function showBrain(brain, save = true) {
  if (!brain) return;
  const label = [brain.provider, brain.model].filter(Boolean).join(" · ");
  if (label) debug("debugMind", label.toUpperCase());
  const badge = $("brainBadge");
  if (badge && label) badge.textContent = label.toUpperCase();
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

function openSetup() {
  const modal = $("setupModal");
  if (modal) modal.hidden = false;
}

function closeSetup() {
  const modal = $("setupModal");
  if (modal) modal.hidden = true;
}

// ============================================================================
// Agenda
// ============================================================================
function renderAgenda() {
  const list = $("agendaList");
  if (!list) return;
  const items = state.briefing?.today || [];
  if (!items.length) {
    list.innerHTML = `<li class="empty">Nessun impegno registrato per oggi.</li>`;
    return;
  }
  list.innerHTML = items
    .map(
      (ev) =>
        `<li><span class="time">${ev.time || "Giorno"}</span><span class="title">${ev.title}</span></li>`
    )
    .join("");
}

// ============================================================================
// Riconoscimento Wake Word & Gestione Intenti (Voce + Testo)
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

  // Se non è ancora sveglio, richiede la wake word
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

  // --- Controlli rapidi sulle finestre (risposta immediata) ---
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

    // Se per qualsiasi motivo le mani non erano ancora attive, le avvia senza bloccare la voce
    if (!hands.active) {
      hands.start().catch(() => {});
    }
    scene.burstSynapses(35);

    // Parla subito, senza attendere nulla
    return speak(`Finestra ${subject || "olografica"} aperta, ${state.settings.addressAs}.`);
  }

  // --- Controllo tracciamento mani ---
  if (HAND_ON_CMD.test(cleanCmd)) {
    hands.start().catch(() => {});
    return speak(`Tracciamento mani attivato, ${state.settings.addressAs}.`);
  }

  if (HAND_OFF_CMD.test(cleanCmd)) {
    hands.stop();
    return speak(`Tracciamento mani disattivato, ${state.settings.addressAs}.`);
  }

  // --- Cambio tema ---
  if (THEME_SAURON_CMD.test(cleanCmd)) {
    applyTheme("sauron");
    return speak("Protocollo Sauron attivato.");
  }

  if (THEME_JARVIS_CMD.test(cleanCmd)) {
    applyTheme("jarvis");
    return speak(`Interfaccia J.A.R.V.I.S. ripristinata, ${state.settings.addressAs}.`);
  }

  // --- Standby ---
  if (SLEEP_CMD.test(cleanCmd)) {
    awake = false;
    sleeping = true;
    setStatus("STANDBY", "");
    return speak(`In standby, ${state.settings.addressAs}.`);
  }

  // --- Conferma evento agenda in sospeso ---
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

  // --- Invio al cervello AI (/api/chat) ---
  if (busy) return;
  busy = true;
  setStatus("ELABORO…", "think");
  scene.burstSynapses(28);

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
  }
}

// ============================================================================
// Eventi UI, Form di test e Scorciatoie da Tastiera
// ============================================================================
function bindUI() {
  const startOverlay = $("startOverlay");
  const startBtn = $("startBtn");
  const activate = () => {
    if (startOverlay) startOverlay.hidden = true;
    sfx.wake();
    ears.start();
    // Avvia anche il precaricamento webcam/mani al primo gesto utente se il browser richiede interazione
    if (!hands.active) preloadHandTracking();
  };
  startBtn?.addEventListener("click", activate);
  startOverlay?.addEventListener("click", (e) => {
    if (e.target === startOverlay) activate();
  });

  $("themeBtn")?.addEventListener("click", () => {
    const next = document.body.dataset.theme === "sauron" ? "jarvis" : "sauron";
    applyTheme(next);
  });

  $("setupBtn")?.addEventListener("click", openSetup);
  $("closeSetupBtn")?.addEventListener("click", closeSetup);

  $("winBtn")?.addEventListener("click", () => {
    handleIntent("apri finestra");
  });

  $("handsBtn")?.addEventListener("click", () => {
    hands.toggle();
  });

  const textForm = $("textForm");
  const textInput = $("textInput");
  textForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = textInput?.value.trim();
    if (!val) return;
    textInput.value = "";
    showHeard(val);
    awake = true;
    handleIntent(val);
  });

  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    // D -> mostra/nasconde pannello diagnostica
    if (e.key === "d" || e.key === "D") {
      const dbg = $("debug");
      if (dbg) dbg.hidden = !dbg.hidden;
    }

    // H -> attiva/disattiva tracciamento mani
    if (e.key === "h" || e.key === "H") {
      hands.toggle();
    }

    // + / = -> ingrandisce la finestra attiva
    if (e.key === "+" || e.key === "=") {
      const top = getTopWindow();
      if (top) {
        e.preventDefault();
        windows.stepSize(top.id, 1.25);
      }
    }

    // - -> rimpicciolisce la finestra attiva
    if (e.key === "-") {
      const top = getTopWindow();
      if (top) {
        e.preventDefault();
        windows.stepSize(top.id, 0.75);
      }
    }

    // Backspace / Delete (fuori dai campi testo) -> chiude la finestra attiva
    if (e.key === "Backspace" || e.key === "Delete") {
      const top = getTopWindow();
      if (top) {
        e.preventDefault();
        windows.close(top.id);
      }
    }
  });
}

// ============================================================================
// Avvio (Boot)
// ============================================================================
async function boot() {
  bindUI();
  startInternetMonitor();
  windows.restoreFromLocal({ silent: true });

  // Precarica subito modello mani e webcam in background all'avvio
  preloadHandTracking();

  try {
    state = await api("/api/bootstrap");
    applyTheme(localStorage.getItem("jarvis_theme") || "jarvis");
    refreshSetupBadge();
    await windows.restore({ silent: true });
    if (!brainReady()) openSetup();
  } catch {
    debug("debugError", "server non raggiungibile");
  }

  renderAgenda();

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
