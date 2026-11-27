// ============================================================================
// app.js — Controllore principale dell'interfaccia J.A.R.V.I.S. / Sauron
// ============================================================================
// Questo file coordina tutti i moduli lato client:
// 1. Scena 3D (JarvisScene da ./scene.js)
// 2. Audio, sintesi vocale, riconoscimento vocale ed effetti sonori (./audio.js)
// 3. Finestre olografiche mobili/ridimensionabili/chiudibili (HoloWindowManager)
// 4. Tracciamento mani con webcam e MediaPipe (HandTracker)
// 5. Controllo connessione Internet (all'avvio + ogni 60s) con bannerino,
//    voce "RETE" nella diagnostica <dl> e fallback automatico su Ollama.
// ============================================================================

import { JarvisScene } from "./scene.js";
import { Ears, Mouth, sfx } from "./audio.js";
import { HoloWindowManager } from "./window.js";
import { HandTracker } from "./hand.js";

// Scorciatoia per recuperare un elemento del DOM tramite il suo id
const $ = (id) => document.getElementById(id);

// Stato globale dell'applicazione
let state = {
  settings: {
    wakeWord: "jarvis",   // Parola di attivazione vocale
    voiceName: "",        // Nome voce opzionale per SpeechSynthesis
    voiceRate: 1.0,       // Velocità di lettura
    voicePitch: 0.94,     // Tonalità della voce
    addressAs: "Signore", // Come si rivolge all'utente
    city: "",             // Città opzionale
  },
  briefing: { today: [] }, // Impegni del giorno
  setup: {},             // Configurazione cervelli AI (gratis, OpenAI, Ollama)
};

// Flag di stato per ascolto, elaborazione e sintesi vocale
let awake = false;         // True quando J.A.R.V.I.S. ha risposto alla wake word
let sleeping = false;      // True quando è in standby esplicito
let busy = false;          // True mentre attende una risposta da /api/chat
let speaking = false;      // True mentre sta parlando (serve per evitare l'auto-ascolto/eco)
let lastSpokenAt = 0;     // Timestamp dell'ultima frase pronunciata
let history = [];          // Cronologia recente della conversazione
let pendingAgenda = null;  // Eventuale impegno in attesa di conferma
let netCheckTimer = null;  // ID del timer periodico (ogni 60s) per il controllo rete

// ============================================================================
// Funzioni di utilità per chiamate API e pannello di diagnostica
// ============================================================================

// Esegue una richiesta JSON verso il backend e lancia un errore se lo stato HTTP non è OK
async function api(url, opts = {}) {
  const r = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

// Aggiorna il testo di un campo del pannello debug se presente nel DOM
function debug(id, val) {
  const el = $(id);
  if (el) el.textContent = val;
}

// Aggiorna etichetta di stato principale, attributo data-mode sul body e riga STATO in debug
function setStatus(label, mode = "") {
  const el = $("status");
  if (el) el.textContent = label;
  document.body.dataset.mode = mode;
  debug("debugState", label);
}

// Mostra l'ultimo testo riconosciuto dalla voce o inviato da tastiera
function showHeard(text) {
  const el = $("heard");
  if (el) el.textContent = text;
  debug("debugText", text || "—");
}

// Mostra l'ultima risposta testuale di J.A.R.V.I.S.
function showReply(text) {
  const el = $("reply");
  if (el) el.textContent = text;
}

// ============================================================================
// Gestione tema visivo (J.A.R.V.I.S. ciano / Sauron rosso-fuoco)
// ============================================================================

function applyTheme(theme) {
  // Normalizza il tema: accetta solo "sauron" o "jarvis"
  const next = theme === "sauron" ? "sauron" : "jarvis";
  document.body.dataset.theme = next;
  localStorage.setItem("jarvis_theme", next);

  // Espone una funzione globale usata da audio.js per adattare voce ed effetti al tema
  window.__jarvisTheme = () => next;

  const btn = $("themeBtn");
  if (btn) btn.textContent = next === "sauron" ? "TEMA: SAURON" : "TEMA: J.A.R.V.I.S.";

  // Aggiorna anche la scena 3D (orb neurale <-> Occhio di Sauron)
  scene?.setTheme?.(next);
}

// ============================================================================
// Inizializzazione Scena 3D, Finestre Olografiche e Tracciamento Mani
// ============================================================================

// Garantisce che esista un elemento <canvas> valido anche se index.html non lo ha ancora montato
function ensureStageCanvas() {
  let canvas = $("stage") || document.querySelector("canvas");
  if (!canvas || canvas.tagName !== "CANVAS") {
    canvas = document.createElement("canvas");
    canvas.id = "stage";
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;display:block;z-index:1;";
    document.body.prepend(canvas);
  }
  return canvas;
}

// Garantisce che esista un contenitore per le etichette 3D proiettate sullo schermo
function ensureLabelLayer() {
  let layer = $("labels");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "labels";
    document.body.appendChild(layer);
  }
  return layer;
}

// Crea la scena 3D passando canvas e layer etichette
const scene = new JarvisScene(ensureStageCanvas(), ensureLabelLayer());

// Crea il gestore delle finestre olografiche e collega i suoni di apertura/chiusura/presa
const windows = new HoloWindowManager({
  onSound: (kind) => {
    if (kind === "grab" || kind === "open") sfx.tick();
    else if (kind === "drop" || kind === "close") sfx.listen();
  },
});

// Crea il tracciamento mani tramite webcam e collega i gesti alle finestre olografiche
const hands = new HandTracker({
  onMove: (pt) => windows.handleHandMove(pt),
  onPinchStart: (pt) => {
    const hit = windows.handleHandPinchStart(pt);
    // Se il pinch aggancia o aziona una finestra, fa partire una scarica di sinapsi nella scena 3D
    if (hit) scene?.burstSynapses?.(20);
  },
  onPinchEnd: () => windows.handleHandPinchEnd(),
  onState: (msg) => debug("debugError", msg),
});

// Precarica il modello MediaPipe e avvia la webcam in background senza bloccare l'interfaccia
async function preloadHandTracking() {
  try {
    await hands.ensureModel();
    await hands.start();
  } catch (err) {
    debug("debugError", `MANI: ${err?.message || "non disponibili"}`);
  }
}

// Restituisce la finestra attualmente in primo piano (quella con zIndex più alto)
function getTopWindow() {
  const list = [...windows.windows.values()].sort(
    (a, b) => (Number(b.el.style.zIndex) || 61) - (Number(a.el.style.zIndex) || 61)
  );
  return list[0] || null;
}

// ============================================================================
// Sintesi vocale (Mouth) e riconoscimento vocale (Ears)
// ============================================================================

const mouth = new Mouth({
  // Collega il livello audio della voce alla scena 3D (pulsazione orb / occhio)
  onLevel: (lvl) => scene?.setLevel?.(lvl),
  // Quando inizia a parlare aggiorna lo stato e mette la scena in modalità "speak"
  onStart: () => {
    speaking = true;
    setStatus("PARLA", "speak");
    scene?.setSpeaking?.(true);
  },
  // Quando finisce di parlare aggiorna il timestamp anti-eco e torna in ascolto o standby
  onEnd: () => {
    speaking = false;
    lastSpokenAt = Date.now();
    scene?.setSpeaking?.(false);
    setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
  },
});

// Funzione comoda per mostrare il testo a schermo, impostare i parametri voce e farlo pronunciare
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
  // Frase definitiva riconosciuta dal microfono
  onFinal: (text) => {
    if (!text) return;
    // Ignora eventuale voce dell'assistente captata dal microfono (eco)
    if (speaking || Date.now() - lastSpokenAt < 450) return;
    showHeard(text);
    handleVoiceInput(text);
  },
  // Trascrizione parziale mentre stai parlando
  onInterim: (text) => {
    if (!text) return;
    if (speaking || Date.now() - lastSpokenAt < 450) return;
    showHeard(text);
  },
  onState: (rec) => debug("debugRec", rec),
  onEngine: (eng) => debug("debugEngine", eng),
  onMic: (mic) => debug("debugMic", mic),
  onError: (err) => debug("debugError", err || "—"),
});

// ============================================================================
// Monitoraggio connessione Internet (all'avvio + ogni 60s) e fallback Ollama
// ============================================================================

// Crea il bannerino di stato rete in alto e inserisce <dt>RETE</dt><dd id="debugNet"> dentro #debug dl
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

  // Rimuove eventuali vecchi div extra creati in precedenza fuori da <dl>
  for (const oldDiv of [...dbg.querySelectorAll(":scope > div:not(.dh)")]) {
    if (oldDiv.querySelector("#debugNet")) oldDiv.remove();
  }

  // Rimuove eventuali id duplicati all'interno di #debug
  const seenIds = new Set();
  for (const el of [...dbg.querySelectorAll("[id]")]) {
    if (seenIds.has(el.id)) el.remove();
    else seenIds.add(el.id);
  }

  // Inserisce la coppia <dt>RETE</dt><dd id="debugNet"> dentro <dl> con lo stesso stile delle altre righe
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

// Aggiorna bannerino, diagnostica RETE e badge del cervello in base allo stato di rete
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

  // Se il server ha attivato il fallback temporaneo su Ollama, mostra Ollama nella badge senza sovrascrivere state.setup
  if (info?.activeBrain === "ollama") {
    const m = info.ollamaModels?.[0] || state.setup?.ollamaModel || "OLLAMA";
    showBrain({ provider: isOnline ? "OLLAMA" : "OLLAMA OFFLINE", model: m, via: `ollama/${m}` }, false);
  } else if (isOnline) {
    refreshSetupBadge();
  }
}

// Interroga /api/net/health?force=1 per verificare la connessione reale e lo stato di Ollama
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

// Avvia il controllo di rete subito e lo ripete ogni 60 secondi (più eventi online/offline del browser)
function startInternetMonitor() {
  checkInternetStatus();
  clearInterval(netCheckTimer);
  netCheckTimer = setInterval(checkInternetStatus, 60_000);
  window.addEventListener("online", checkInternetStatus);
  window.addEventListener("offline", checkInternetStatus);
}

// ============================================================================
// Badge cervello AI e modale Setup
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
// Rendering agenda giornaliera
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
// Wake word e comandi locali / AI
// ============================================================================

// Espressioni regolari per i comandi diretti sulle finestre, mani, tema e standby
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

// Gestisce l'ingresso vocale verificando wake word e stato di standby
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

// Esegue un comando locale (finestre, mani, tema, standby) oppure invia il testo a /api/chat
async function handleIntent(text) {
  const cleanCmd = text.replace(/[.!?]+$/, "").trim();
  if (!cleanCmd) return;

  // Ingrandisce la finestra in primo piano del 25%
  if (EXPAND_WIN_CMD.test(cleanCmd)) {
    const top = getTopWindow();
    if (!top) return speak(`Non ci sono finestre aperte, ${state.settings.addressAs}.`);
    windows.stepSize(top.id, 1.25);
    return speak(`Finestra ingrandita, ${state.settings.addressAs}.`);
  }

  // Rimpicciolisce la finestra in primo piano del 25%
  if (SHRINK_WIN_CMD.test(cleanCmd)) {
    const top = getTopWindow();
    if (!top) return speak(`Non ci sono finestre aperte, ${state.settings.addressAs}.`);
    windows.stepSize(top.id, 0.75);
    return speak(`Finestra ridotta, ${state.settings.addressAs}.`);
  }

  // Chiude solo la finestra in primo piano
  if (CLOSE_ACTIVE_WIN_CMD.test(cleanCmd)) {
    const top = getTopWindow();
    if (!top) return speak(`Non ci sono finestre aperte, ${state.settings.addressAs}.`);
    windows.close(top.id);
    return speak(`Finestra chiusa, ${state.settings.addressAs}.`);
  }

  // Chiude tutte le finestre aperte
  if (CLOSE_WIN_CMD.test(cleanCmd)) {
    windows.closeAll();
    return speak(`Finestre chiuse, ${state.settings.addressAs}.`);
  }

  // Crea una nuova finestra olografica e risponde subito a voce senza attendere la webcam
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

    // Avvia le mani in background solo se non sono già attive, senza bloccare speak()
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

  // Gestisce eventuale conferma o annullamento di un impegno in agenda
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

  // Invio al cervello AI sul server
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
    if (!speaking) scene?.setMode?.(awake ? "listen" : "boot");
  }
}

// ============================================================================
// Collegamento pulsanti UI, form testuale e scorciatoie da tastiera
// ============================================================================

function bindUI() {
  const startOverlay = $("startOverlay");
  const startBtn = $("startBtn");
  const activate = () => {
    if (startOverlay) startOverlay.hidden = true;
    sfx.wake();
    ears.start();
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
    // Non intercetta i tasti quando si sta scrivendo in un campo di input
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    // D -> mostra o nasconde il pannello di diagnostica
    if (e.key === "d" || e.key === "D") {
      const dbg = $("debug");
      if (dbg) dbg.hidden = !dbg.hidden;
    }

    // H -> attiva o disattiva il tracciamento mani
    if (e.key === "h" || e.key === "H") {
      hands.toggle();
    }

    // + o = -> ingrandisce la finestra attiva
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

    // Backspace o Delete -> chiude la finestra attiva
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
// Sequenza di avvio (boot)
// ============================================================================

async function boot() {
  // Applica subito il tema salvato e collega i controlli dell'interfaccia
  applyTheme(localStorage.getItem("jarvis_theme") || "jarvis");
  bindUI();

  // Avvia il monitoraggio della rete e ripristina le finestre salvate in locale
  startInternetMonitor();
  windows.restoreFromLocal({ silent: true });

  // Precarica il modello mani e la webcam in background senza attendere
  preloadHandTracking();

  // Carica stato iniziale, agenda e finestre salvate sul server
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

  // Controlla lo stato dei servizi vocali sul server per la riga VOCE in diagnostica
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
