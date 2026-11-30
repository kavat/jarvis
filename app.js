// ============================================================================
// app.js — Controllore principale dell'interfaccia J.A.R.V.I.S. / Sauron
// ============================================================================

// Importa la scena 3D (orb neurale di J.A.R.V.I.S. e Occhio di Sauron)
import { JarvisScene } from "./scene.js";
// Importa il motore di ascolto (Ears), la sintesi vocale (Mouth), gli effetti sonori (sfx) e l'AudioContext
import { Ears, Mouth, sfx, audioCtx } from "./audio.js";
// Importa il gestore delle finestre olografiche mobili/ridimensionabili
import { HoloWindowManager } from "./window.js";
// Importa il tracciamento mani tramite webcam e MediaPipe
import { HandTracker } from "./hand.js";

// Funzione abbreviata per ottenere un elemento HTML dal suo attributo id
const $ = (id) => document.getElementById(id);

// Stato centrale dell'applicazione condiviso tra UI, voce e backend
let state = {
  settings: {
    wakeWord: "jarvis",   // Parola chiave che risveglia l'assistente dal microfono
    voiceName: "",        // Nome esatto della voce di sistema (opzionale)
    voiceRate: 1.0,       // Velocità di lettura del sintetizzatore vocale
    voicePitch: 0.94,     // Altezza/tono della voce (leggermente grave)
    addressAs: "Signore", // Appellativo con cui J.A.R.V.I.S. si rivolge all'utente
    city: "",             // Città di riferimento (opzionale)
  },
  briefing: { today: [] }, // Elenco degli impegni odierni mostrati nella timeline
  setup: {},             // Stato della configurazione (cervello AI, voce, calendario, tema)
};

// Variabili di stato operative per il ciclo di ascolto, pensiero e parola
let awake = false;          // Indica se l'assistente è attivo e in ascolto diretto
let sleeping = false;       // Indica se l'assistente è stato messo in standby/pausa
let busy = false;           // Evita di avviare due richieste AI contemporaneamente
let speaking = false;       // True mentre la voce sta riproducendo audio (anti-eco)
let lastSpokenAt = 0;       // Timestamp in ms di quando la voce ha finito di parlare
let history = [];           // Cronologia messaggi user/assistant inviata al modello
let pendingAgenda = null;   // Eventuale impegno in attesa di conferma vocale sì/no
let netCheckTimer = null;   // Riferimento al setInterval che verifica Internet ogni 60s
let thinkTimerId = null;    // Riferimento al setInterval che aggiorna i secondi in #thinkTime
let thinkStartTime = 0;     // Timestamp di inizio elaborazione per calcolare i secondi trascorsi

// ============================================================================
// 1. UTILITÀ DI RETE, OROLOGIO E PANNELLO DIAGNOSTICO
// ============================================================================

/**
 * Esegue una richiesta HTTP con payload/risposta JSON verso il server Node.
 * @param {string} url - Endpoint relativo (es. "/api/bootstrap")
 * @param {object} opts - Opzioni fetch (method, body, headers, ecc.)
 */
async function api(url, opts = {}) {
  const r = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

/**
 * Scrive un valore testuale dentro un elemento del pannello #debug, se esiste.
 * @param {string} id - ID dell'elemento <dd> (es. "debugState", "debugNet")
 * @param {string} val - Testo da visualizzare
 */
function debug(id, val) {
  const el = $(id);
  if (el) el.textContent = val;
}

/**
 * Garantisce che la barra dei controlli (#controls) e i pulsanti CONFIGURA (#setupBtn)
 * e PAUSA (#pauseBtn) siano visibili e cliccabili sopra il canvas WebGL.
 */
function ensureControlsAccessible() {
  const controls = $("controls");
  if (controls) {
    controls.hidden = false;
    controls.style.display = controls.style.display || "flex";
    controls.style.visibility = "visible";
    controls.style.opacity = "1";
    controls.style.pointerEvents = "auto";
    if (!controls.style.zIndex || Number(controls.style.zIndex) < 50) {
      controls.style.zIndex = "90";
    }
  }

  ["setupBtn", "pauseBtn", "fsBtn"].forEach((btnId) => {
    const btn = $(btnId);
    if (!btn) return;
    btn.hidden = false;
    btn.disabled = false;
    btn.style.display = btn.style.display || "inline-flex";
    btn.style.visibility = "visible";
    btn.style.opacity = "1";
    btn.style.pointerEvents = "auto";
  });
}

/**
 * Imposta esplicitamente la visibilità del pannello di diagnostica (#debug).
 * @param {boolean} visible - true per mostrare, false per nascondere
 */
function setDebugVisible(visible) {
  const dbg = $("debug");
  if (!dbg) return;
  dbg.hidden = !visible;
  dbg.style.display = visible ? "block" : "none";
  dbg.style.visibility = visible ? "visible" : "hidden";
  dbg.style.opacity = visible ? "1" : "0";
  dbg.style.pointerEvents = visible ? "auto" : "none";
  if (visible && (!dbg.style.zIndex || Number(dbg.style.zIndex) < 50)) {
    dbg.style.zIndex = "95";
  }
}

/**
 * Aggiorna lo stato globale dell'interfaccia (testo header, data-mode sul body,
 * riga STATO nella diagnostica e visibilità del riquadro #thinking).
 * @param {string} label - Etichetta leggibile (es. "IN ASCOLTO", "ELABORO…", "PARLA")
 * @param {string} mode - Modalità CSS/3D ("listen", "think", "speak", "")
 */
function setStatus(label, mode = "") {
  const el = $("statusText");
  if (el) el.textContent = label;
  document.body.dataset.mode = mode;
  debug("debugState", label);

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

/**
 * Mostra nei sottotitoli (#you) e nella diagnostica (#debugText) ciò che l'utente ha detto.
 * @param {string} text - Trascrizione vocale o testo digitato
 */
function showHeard(text) {
  const el = $("you");
  if (el) el.textContent = text || "";
  debug("debugText", text || "—");
}

/**
 * Mostra nei sottotitoli (#says) il testo della risposta generata da J.A.R.V.I.S.
 * @param {string} text - Testo della risposta
 */
function showReply(text) {
  const el = $("says");
  if (el) el.textContent = text || "";
}

/**
 * Avvia l'orologio digitale nell'angolo in alto a destra (#clock e #date).
 */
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
// 2. GESTIONE TEMA VISIVO (J.A.R.V.I.S. / SAURON)
// ============================================================================

/**
 * Applica il tema grafico scelto ("jarvis" o "sauron") a CSS, localStorage,
 * motore audio e scena WebGL 3D.
 * @param {string} theme - Nome del tema ("jarvis" oppure "sauron")
 */
function applyTheme(theme) {
  const next = theme === "sauron" ? "sauron" : "jarvis";
  document.body.dataset.theme = next;
  localStorage.setItem("jarvis_theme", next);
  window.__jarvisTheme = () => next;

  const radio = document.querySelector(`#setupForm input[name="theme"][value="${next}"]`);
  if (radio) radio.checked = true;

  scene?.setTheme?.(next);
}

// ============================================================================
// 3. SCENA 3D (#gl), FINESTRE OLOGRAFICHE E TRACCIAMENTO MANI
// ============================================================================

/**
 * Recupera il <canvas id="gl"> da index.html oppure lo crea se mancante.
 */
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

/**
 * Recupera il contenitore <div id="labels"> per le etichette 3D proiettate a schermo.
 */
function ensureLabelsContainer() {
  let layer = $("labels");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "labels";
    document.body.appendChild(layer);
  }
  return layer;
}

// Istanzia la scena 3D passando canvas e contenitore etichette
const scene = new JarvisScene(ensureGlCanvas(), ensureLabelsContainer());

// Istanzia il gestore delle finestre olografiche collegando gli effetti sonori
const windows = new HoloWindowManager({
  onSound: (kind) => {
    if (kind === "grab" || kind === "open") sfx.tick();
    else if (kind === "drop" || kind === "close") sfx.listen();
  },
});

// Istanzia il tracciamento mani via webcam collegandolo alle finestre e alla scena 3D
const hands = new HandTracker({
  onMove: (pt) => windows.handleHandMove(pt),
  onPinchStart: (pt) => {
    const hit = windows.handleHandPinchStart(pt);
    if (hit) scene?.burstSynapses?.(20);
  },
  onPinchEnd: () => windows.handleHandPinchEnd(),
  onState: (msg) => debug("debugError", msg),
});

/**
 * Precarica in background il modello MediaPipe e avvia la webcam senza bloccare l'UI.
 */
async function preloadHandTracking() {
  try {
    await hands.ensureModel();
    await hands.start();
  } catch (err) {
    debug("debugError", `MANI: ${err?.message || "non disponibili"}`);
  }
}

/**
 * Restituisce la finestra olografica attualmente in primo piano (zIndex massimo).
 */
function getTopWindow() {
  const list = [...windows.windows.values()].sort(
    (a, b) => (Number(b.el.style.zIndex) || 61) - (Number(a.el.style.zIndex) || 61)
  );
  return list[0] || null;
}

/**
 * Aggiorna ogni 150 ms il contatore #synapses nel box #thinking.
 */
function startSynapseCounter() {
  setInterval(() => {
    const synEl = $("synapses");
    if (synEl && typeof scene?.synapses === "number") {
      synEl.textContent = String(scene.synapses);
    }
  }, 150);
}

// ============================================================================
// 4. SINTESI VOCALE PER TOKEN (Mouth) E RICONOSCIMENTO VOCALE (Ears)
// ============================================================================

const mouth = new Mouth({
  onLevel: (lvl) => scene?.setLevel?.(lvl),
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

/**
 * Pronuncia un messaggio completo (usato per saluti e risposte rapide locali).
 * @param {string} text - Testo da mostrare in #says e pronunciare
 * @param {object} meta - Metadati opzionali per Mouth
 */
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

/**
 * Rimuove eventuali blocchi di ragionamento <think>...</think> o <thinking>...</thinking>.
 * @param {string} text - Testo grezzo ricevuto dal modello
 */
function stripThinkTags(text) {
  return String(text || "")
    .replace(/<think(?:ing)?\b[^>]*>[\s\S]*?<\/think(?:ing)?\s*>/gi, "")
    .replace(/<think(?:ing)?\b[^>]*>[\s\S]*$/gi, "")
    .trim();
}

/**
 * Estrae dal buffer frasi complete senza pronunciare i singoli frammenti
 * restituiti dallo streaming. La punteggiatura forte chiude normalmente
 * una frase; per periodi smisurati senza punteggiatura si taglia solo
 * tra parole, usando blocchi ampi e non micro-frammenti.
 *
 * @param {string} text - Testo pulito accumulato dal flusso SSE
 * @param {boolean} flush - true quando lo stream è terminato
 * @returns {{ chunks: string[], rest: string }}
 */
function extractSpeakableSentences(text, flush = false) {
  let buffer = String(text || "");
  const chunks = [];
  const sentenceEnd = /[.!?…]+(?:[»”"')\]]*)?(?=\s|$)/g;
  let consumed = 0;
  let match;

  while ((match = sentenceEnd.exec(buffer)) !== null) {
    const end = match.index + match[0].length;
    const sentence = buffer.slice(consumed, end).trim();
    if (sentence) chunks.push(sentence);
    consumed = end;
  }

  buffer = buffer.slice(consumed).trimStart();

  // Fallback per testi senza punteggiatura: mai tagliare dentro una parola.
  const MAX_SPEECH_CHARS = 320;
  while (buffer.length > MAX_SPEECH_CHARS) {
    let cut = buffer.lastIndexOf(" ", MAX_SPEECH_CHARS);
    if (cut < Math.floor(MAX_SPEECH_CHARS * 0.65)) {
      cut = buffer.indexOf(" ", MAX_SPEECH_CHARS);
    }
    if (cut < 0) break;
    const part = buffer.slice(0, cut).trim();
    if (part) chunks.push(part);
    buffer = buffer.slice(cut + 1).trimStart();
  }

  if (flush && buffer.trim()) {
    chunks.push(buffer.trim());
    buffer = "";
  }
  return { chunks, rest: buffer };
}

const ears = new Ears({
  onFinal: (text) => {
    if (!text) return;
    // Anti-eco a livello di coda, non soltanto durante il singolo campione audio:
    // Mouth.busy resta true anche mentre il TTS sta scaricando la frase successiva.
    // Questo evita che una pausa di rete tra due frasi venga scambiata per un nuovo
    // comando pronunciato dall'utente (e quindi che Jarvis entri in un ciclo infinito).
    if (speaking || mouth.busy || Date.now() - lastSpokenAt < 1200) return;
    showHeard(text);
    handleVoiceInput(text);
  },
  onInterim: (text) => {
    if (!text) return;
    // Stessa protezione per i risultati provvisori mostrati nei sottotitoli.
    if (speaking || mouth.busy || Date.now() - lastSpokenAt < 1200) return;
    showHeard(text);
  },
  onState: (rec) => debug("debugRec", rec),
  onEngine: (eng) => debug("debugEngine", eng),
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
// 5. MONITORAGGIO RETE INTERNET (AVVIO + OGNI 60s) E FALLBACK OLLAMA
// ============================================================================

/**
 * Crea (se assente) il bannerino di stato rete in alto e inserisce la voce
 * <dt>RETE</dt><dd id="debugNet"> dentro la lista <dl> di #debug.
 */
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

  for (const oldDiv of [...dbg.querySelectorAll(":scope > div:not(.dh)")]) {
    if (oldDiv.querySelector("#debugNet")) oldDiv.remove();
  }

  const seenIds = new Set();
  for (const el of [...dbg.querySelectorAll("[id]")]) {
    if (seenIds.has(el.id)) el.remove();
    else seenIds.add(el.id);
  }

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

/**
 * Aggiorna colori e testi del bannerino rete, della riga RETE in #debug
 * e del chip cervello (#brainChip) quando entra il fallback Ollama offline.
 * @param {object} info - Risposta di /api/net/health
 */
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

/**
 * Interroga il backend (/api/net/health?force=1) per verificare la connessione
 * reale ad Internet e l'eventuale attivazione temporanea di Ollama.
 */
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

/**
 * Avvia il controllo rete immediato e lo ripete ogni 60 secondi.
 */
function startInternetMonitor() {
  checkInternetStatus();
  clearInterval(netCheckTimer);
  netCheckTimer = setInterval(checkInternetStatus, 60_000);
  window.addEventListener("online", checkInternetStatus);
  window.addEventListener("offline", checkInternetStatus);
}

// ============================================================================
// 6. BADGE CERVELLO (#brainChip) E MODALE DI CONFIGURAZIONE (#setup)
// ============================================================================

/**
 * Restituisce true se almeno un cervello AI (Gratis, OpenAI o Ollama) è pronto.
 */
function brainReady() {
  const s = state.setup || {};
  return !!(s.free?.ready || s.openai || s.ollama?.online);
}

/**
 * Aggiorna il chip nell'header (#brainChip / #brainName) e la riga MENTE in #debug.
 */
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

/**
 * Ripristina il testo del chip cervello in base alla configurazione salvata.
 */
function refreshSetupBadge() {
  const s = state.setup || {};
  const brain = s.brain || "free";
  if (brain === "ollama") {
    const m = s.ollamaModel || s.ollama?.models?.[0] || "OLLAMA";
    showBrain({ provider: "OLLAMA", model: m }, false);
  } else if (brain === "openai") {
    showBrain({ provider: "OPENAI", model: s.model || "GPT" }, false);
  } else {
    const count = s.free?.models?.length || 0;
    showBrain({ provider: "GRATIS", model: count ? `${count} MODELLI PRONTI` : "ATTIVO" }, false);
  }
}

/**
 * Popola la <select id="ollamaModel"> con i modelli locali restituiti dal server.
 */
function populateOllamaModels() {
  const sel = $("ollamaModel");
  if (!sel) return;
  const models = state.setup?.ollama?.models || [];
  const current = state.setup?.ollamaModel || models[0] || "";
  if (!models.length) {
    sel.innerHTML = `<option value="">Nessun modello Ollama trovato</option>`;
    return;
  }
  sel.innerHTML = models
    .map((m) => `<option value="${m}" ${m === current ? "selected" : ""}>${m}</option>`)
    .join("");
}

/**
 * Mostra/nasconde i pannelli interni a #setupForm in base al radio button brain scelto.
 */
function syncSetupBoxes() {
  const selectedBrain = document.querySelector('#setupForm input[name="brain"]:checked')?.value || "free";
  const freeBox = $("freeBox");
  const openaiBox = $("openaiBox");
  const ollamaBox = $("ollamaBox");
  if (freeBox) freeBox.hidden = selectedBrain !== "free";
  if (openaiBox) openaiBox.hidden = selectedBrain !== "openai";
  if (ollamaBox) ollamaBox.hidden = selectedBrain !== "ollama";
}

/**
 * Apre in modo affidabile la finestra modale di configurazione (#setup),
 * assicurandosi che non sia nascosta da `hidden`, `display: none`, `opacity: 0` o `visibility: hidden`.
 */
function openSetup() {
  const s = state.setup || {};
  if (s.brain) {
    const r = document.querySelector(`#setupForm input[name="brain"][value="${s.brain}"]`);
    if (r) r.checked = true;
  }
  if (s.voiceEngine) {
    const vr = document.querySelector(`#setupForm input[name="voice"][value="${s.voiceEngine}"]`);
    if (vr) vr.checked = true;
  }
  if ($("voiceStudioVoice") && s.voiceStudioVoice) {
    $("voiceStudioVoice").value = s.voiceStudioVoice;
  }
  populateOllamaModels();
  syncSetupBoxes();

  const setupEl = $("setup");
  if (setupEl) {
    setupEl.hidden = false;
    setupEl.classList.add("open");
    setupEl.style.display = "flex";
    setupEl.style.visibility = "visible";
    setupEl.style.opacity = "1";
    setupEl.style.pointerEvents = "auto";
    if (!setupEl.style.zIndex || Number(setupEl.style.zIndex) < 100) {
      setupEl.style.zIndex = "120";
    }
  }
}

/**
 * Chiude la finestra modale di configurazione (#setup) e pulisce eventuali errori.
 */
function closeSetup() {
  const setupEl = $("setup");
  if (setupEl) {
    setupEl.classList.remove("open");
    setupEl.hidden = true;
    setupEl.style.display = "none";
    setupEl.style.opacity = "0";
    setupEl.style.pointerEvents = "none";
  }
  const errEl = $("setupError");
  if (errEl) errEl.textContent = "";
}

// ============================================================================
// 7. AGENDA GIORNALIERA (#agenda)
// ============================================================================

/**
 * Renderizza nella lista <ol id="agenda"> gli impegni odierni.
 */
function renderAgenda() {
  const list = $("agenda");
  if (!list) return;
  const items = state.briefing?.today || [];
  if (!items.length) {
    list.innerHTML = `<li class="empty">Nessun impegno registrato per oggi.</li>`;
    return;
  }
  list.innerHTML = items
    .map((ev) => `<li><time>${ev.time || "Giorno"}</time><span>${ev.title}</span></li>`)
    .join("");
}

// ============================================================================
// 8. STREAMING SSE PER TOKEN (/api/chat/stream) E VOCE IMMEDIATA
// ============================================================================

/**
 * Invia il messaggio dell'utente a /api/chat/stream, legge gli eventi SSE token
 * per token e invia subito i token puliti a Mouth senza aspettare la fine della frase.
 * @param {string} userMessage - Messaggio o comando dell'utente
 */
async function streamChatAndSpeak(userMessage) {
  busy = true;
  setStatus("ELABORO…", "think");
  scene?.setMode?.("think");
  scene?.burstSynapses?.(28);

  mouth.setVoice?.({
    name: state.settings.voiceName,
    rate: state.settings.voiceRate,
    pitch: state.settings.voicePitch,
  });

  // La coda resta aperta per tutta la generazione: nessuna frase viene
  // considerata l'ultima finché il server non ha concluso lo streaming.
  mouth.open = true;
  let fullReply = "";
  let lastCleanReply = "";
  let speechBuffer = "";

  /** Accoda le frasi complete e conserva il residuo per il prossimo delta. */
  const queueCompletedSentences = (flush = false) => {
    const { chunks, rest } = extractSpeakableSentences(speechBuffer, flush);
    speechBuffer = rest;
    for (const sentence of chunks) mouth.say(sentence);
  };

  // Elabora una riga SSE indipendentemente dai confini dei pacchetti HTTP.
  const handleSseLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) return;

    let ev;
    try {
      ev = JSON.parse(line.slice(5));
    } catch {
      return;
    }

    if (ev.type === "brain") {
      showBrain(ev);
    } else if (ev.type === "agenda" && ev.today) {
      state.briefing.today = ev.today;
      renderAgenda();
    } else if (ev.type === "delta" && ev.text) {
      fullReply += ev.text;

      // Si filtra sempre la risposta grezza completa, non il singolo delta:
      // così i tag <think> aperti in un pacchetto e chiusi nel successivo
      // non fanno finire per errore il ragionamento nella voce.
      const cleanReply = stripThinkTags(fullReply);
      if (cleanReply.startsWith(lastCleanReply)) {
        speechBuffer += cleanReply.slice(lastCleanReply.length);
      } else {
        // Caso difensivo per output anomali del modello: riallinea il testo
        // visibile senza duplicare le frasi già inviate alla coda.
        const commonPrefix = lastCleanReply.length;
        speechBuffer += cleanReply.slice(commonPrefix);
      }
      lastCleanReply = cleanReply;
      showReply(cleanReply);
      queueCompletedSentences(false);
    }
  };

  try {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: userMessage,
        history: history.slice(-12),
      }),
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuf = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });

      let nl;
      while ((nl = sseBuf.indexOf("\n")) >= 0) {
        const line = sseBuf.slice(0, nl);
        sseBuf = sseBuf.slice(nl + 1);
        handleSseLine(line);
      }
    }

    // Completa UTF-8 e gestisce l'eventuale ultima riga SSE senza newline.
    sseBuf += decoder.decode();
    if (sseBuf.trim()) handleSseLine(sseBuf);

    // Pronuncia anche il residuo finale privo di punteggiatura.
    queueCompletedSentences(true);

    const finalClean = stripThinkTags(fullReply);
    if (finalClean) {
      showReply(finalClean);
      history.push(
        { role: "user", content: userMessage },
        { role: "assistant", content: finalClean }
      );
      if (history.length > 24) history = history.slice(-24);
    }
  } catch (err) {
    const errMsg = `Si è verificato un errore: ${err.message}`;
    showReply(errMsg);
    mouth.say(errMsg);
  } finally {
    mouth.open = false;
    mouth.next();
    busy = false;
    if (!speaking && !mouth.busy) {
      setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
    }
  }
}

// ============================================================================
// 9. WAKE WORD, SALUTI IMMEDIATI E COMANDI VOCALI / TESTUALI LOCALI
// ============================================================================

// Accetta sia la forma breve ("crea finestra pippo") sia quella naturale
// con articolo ("crea la finestra pippo", "apri una nuova finestra pippo").
// La regex è ancorata all'intera frase: una risposta dell'AI che contiene
// casualmente la parola "finestra" non può attivare il comando.
const OPEN_WIN_CMD = /^(?:apri|crea|mostra|nuova)\s+(?:(?:una|un|la|il|lo)\s+)?(?:nuova\s+)?(?:finestra|scheda|pannello)(?:\s+(?:di|per|su|con))?\s*(.*)$/i;
const CLOSE_WIN_CMD = /^(?:chiudi)\s+(?:tutte\s+le\s+|le\s+)?(?:finestre|schede|pannelli)$/i;
const EXPAND_WIN_CMD = /^(?:ingrandisci|allarga|aumenta)\s+(?:la\s+)?(?:finestra|scheda|pannello)$/i;
const SHRINK_WIN_CMD = /^(?:rimpicciolisci|restringi|riduci)\s+(?:la\s+)?(?:finestra|scheda|pannello)$/i;
const CLOSE_ACTIVE_WIN_CMD = /^(?:chiudi)\s+(?:la\s+)?(?:finestra|scheda|pannello)(?:\s+attiva)?$/i;
const HAND_ON_CMD = /^(?:attiva|accendi)\s+(?:le\s+)?(?:mani|webcam|telecamera|hand\s*tracking)$/i;
const HAND_OFF_CMD = /^(?:disattiva|spegni)\s+(?:le\s+)?(?:mani|webcam|telecamera|hand\s*tracking)$/i;
const THEME_SAURON_CMD = /(?:modalit[àa]|tema|passa\s+a|attiva)\s+sauron/i;
const THEME_JARVIS_CMD = /(?:modalit[àa]|tema|passa\s+a|attiva)\s+jarvis/i;
const SLEEP_CMD = /^(?:riposa|vai\s+in\s+standby|buonanotte|stop\s+ascolto)$/i;

/**
 * Presentazione vocale richiamata dal saluto "Ciao Jarvis".
 * Riutilizza il briefing già presente nel backend, compresi calendario
 * e appellativo configurato. Tutte le battute vengono accodate insieme.
 */
async function presentJarvis() {
  mouth.setVoice?.({
    name: state.settings.voiceName,
    rate: state.settings.voiceRate,
    pitch: state.settings.voicePitch,
  });
  mouth.open = true;

  try {
    const briefing = await api("/api/briefing");
    if (Array.isArray(briefing.today)) {
      state.briefing.today = briefing.today;
      renderAgenda();
    }

    const lines = Array.isArray(briefing.lines)
      ? briefing.lines.map((line) => String(line?.text || "").trim()).filter(Boolean)
      : [];

    if (lines.length) {
      showReply(lines.join(" "));
      for (const line of lines) mouth.say(line);
    } else {
      const fallback = `Ciao, ${state.settings.addressAs}. Tutti i sistemi sono attivi. Dimmi pure quello che ti serve.`;
      showReply(fallback);
      mouth.say(fallback);
    }
  } catch (err) {
    const fallback = `Ciao, ${state.settings.addressAs}. Sono operativo. Dimmi pure quello che ti serve.`;
    showReply(fallback);
    mouth.say(fallback);
    debug("debugError", `BRIEFING: ${err?.message || err}`);
  } finally {
    mouth.open = false;
    mouth.next();
  }
}

/**
 * Restituisce true se la frase contiene solo un saluto/richiamo (es. "ciao jarvis",
 * "hey jarvis", "ciao", "buongiorno") senza una vera richiesta dietro.
 * @param {string} text - Testo da verificare
 */
function isGreetingOnly(text) {
  const wake = (state.settings.wakeWord || "jarvis").toLowerCase().trim();
  const clean = String(text || "")
    .toLowerCase()
    .replace(new RegExp(`\\b${wake}\\b`, "gi"), "")
    .replace(/\b(hey|ehi|ciao|buongiorno|buonasera|salve|eccomi|pronto)\b/gi, "")
    .replace(/[,.\s!?-]+/g, " ")
    .trim();
  return clean.length === 0;
}

/**
 * Filtra la frase trascritta dal microfono controllando la wake word ("jarvis")
 * e lo stato di standby/risveglio prima di inoltrarla a handleIntent.
 * @param {string} rawText - Frase riconosciuta da Ears
 */
function handleVoiceInput(rawText) {
  const wake = (state.settings.wakeWord || "jarvis").toLowerCase().trim();
  const lower = rawText.toLowerCase().trim();

  if (sleeping) {
    if (lower.includes(wake) || lower.includes("svegliati")) {
      sleeping = false;
      awake = true;
      sfx.wake();
      setStatus("IN ASCOLTO", "listen");
      // Il richiamo vocale riattiva anche la presentazione completa,
      // non soltanto una conferma breve che interrompeva il briefing.
      presentJarvis();
    }
    return;
  }

  if (!awake) {
    if (!lower.includes(wake) && !isGreetingOnly(lower)) return;
    awake = true;
    sfx.wake();
    setStatus("IN ASCOLTO", "listen");

    const stripped = rawText.replace(new RegExp(wake, "ig"), "").replace(/^[,.\s!?-]+/, "").trim();
    if (!stripped || isGreetingOnly(stripped)) {
      presentJarvis();
      return;
    }
    handleIntent(stripped);
    return;
  }

  const cleaned = rawText.replace(new RegExp(`^.*\\b${wake}\\b[,\\s!?-]*`, "i"), "").trim();
  if (!cleaned || isGreetingOnly(rawText) || isGreetingOnly(cleaned)) {
    presentJarvis();
    return;
  }

  handleIntent(cleaned);
}

/**
 * Esegue i comandi locali (finestre olografiche, mani, temi, standby) oppure
 * avvia lo streaming verso il cervello AI.
 * @param {string} text - Comando pulito dell'utente
 */
async function handleIntent(text) {
  const cleanCmd = text.replace(/[.!?]+$/, "").trim();
  if (!cleanCmd) return;

  if (isGreetingOnly(cleanCmd)) {
    return presentJarvis();
  }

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

  if (busy) return;
  await streamChatAndSpeak(text);
}

// ============================================================================
// 10. COLLEGAMENTO PULSANTI UI E SCORCIATOIE DA TASTIERA
// ============================================================================

/**
 * Alterna pausa/ripresa del microfono sia da pulsante #pauseBtn che da codice.
 */
function togglePause() {
  const btn = $("pauseBtn");
  if (!ears.paused) {
    ears.pause?.();
    sleeping = true;
    awake = false;
    setStatus("IN PAUSA", "");
    const span = btn?.querySelector("span");
    if (span) span.textContent = "RIPRENDI";
    else if (btn) btn.textContent = "RIPRENDI";
  } else {
    ears.resume?.();
    sleeping = false;
    awake = true;
    setStatus("IN ASCOLTO", "listen");
    const span = btn?.querySelector("span");
    if (span) span.textContent = "PAUSA";
    else if (btn) btn.textContent = "PAUSA";
  }
}

/**
 * Associa tutti gli event listener agli elementi HTML di index.html.
 */
function bindUI() {
  ensureControlsAccessible();

  // Schermata iniziale #gate: al clic chiude subito #gate e avvia audio/microfono/mani
  const gate = $("gate");
  const activateGate = async () => {
    if (gate) {
      gate.hidden = true;
      gate.style.display = "none";
      gate.style.pointerEvents = "none";
    }
    ensureControlsAccessible();
    awake = true;
    sleeping = false;
    setStatus("IN ASCOLTO", "listen");
    try {
      if (audioCtx?.state === "suspended") await audioCtx.resume();
    } catch {}
    try {
      scene?.wake?.();
    } catch (err) {
      debug("debugError", `SCENE: ${err?.message || err}`);
    }
    try {
      sfx?.wake?.();
    } catch (err) {
      debug("debugError", `SFX: ${err?.message || err}`);
    }
    try {
      await ears?.start?.();
    } catch (err) {
      debug("debugError", `MIC: ${err?.message || err}`);
    }
    if (!hands?.active) {
      try {
        await preloadHandTracking();
      } catch {}
    }
  };
  gate?.addEventListener("click", activateGate);

  // Aggiorna i box interni quando cambia la scelta del cervello nel form
  document.querySelectorAll('#setupForm input[name="brain"]').forEach((r) => {
    r.addEventListener("change", syncSetupBoxes);
  });

  // Applica subito l'anteprima del tema quando si clicca su J.A.R.V.I.S. o Sauron nel form
  document.querySelectorAll('#setupForm input[name="theme"]').forEach((r) => {
    r.addEventListener("change", () => applyTheme(r.value));
  });

  // Pulsanti apertura/chiusura modale #setup
  $("setupBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    openSetup();
  });
  $("setupClose")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeSetup();
  });
  $("setup")?.addEventListener("click", (e) => {
    if (e.target === $("setup")) closeSetup();
  });

  // Invio del form #setupForm verso POST /api/setup
  $("setupForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = $("setupError");
    if (errEl) errEl.textContent = "";

    const brain = document.querySelector('#setupForm input[name="brain"]:checked')?.value || "free";
    const voice = document.querySelector('#setupForm input[name="voice"]:checked')?.value || "free";
    const theme = document.querySelector('#setupForm input[name="theme"]:checked')?.value || "jarvis";

    const payload = {
      brain,
      voiceEngine: voice,
      theme,
      freeKey: $("freeKey")?.value.trim() || "",
      openaiKey: $("openaiKey")?.value.trim() || "",
      ollamaModel: $("ollamaModel")?.value || "",
      elevenlabsKey: $("elevenKey")?.value.trim() || "",
      voiceStudioVoice: $("voiceStudioVoice")?.value.trim() || "",
      calendarUrl: $("calendarUrl")?.value.trim() || "",
    };

    try {
      const saved = await api("/api/setup", { method: "POST", body: JSON.stringify(payload) });
      if (!saved.ok && saved.errors) {
        const firstErr = Object.values(saved.errors)[0];
        if (errEl) errEl.textContent = firstErr || "Controlla i campi evidenziati.";
        return;
      }
      if (saved.status) state.setup = saved.status;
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

  // Pulsante PAUSA / RIPRENDI microfono
  $("pauseBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    togglePause();
  });

  // Pulsante SCHERMO INTERO
  $("fsBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // Campo di testo #typeBox per inviare domande/comandi scrivendo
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

  // Scorciatoie da tastiera globali
  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    const isTypingField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (e.key === "Escape" && $("setup")?.classList.contains("open")) {
      closeSetup();
      return;
    }

    if (isTypingField) return;

    // D: mostra o nasconde il pannello diagnostica #debug
    if (e.key === "d" || e.key === "D") {
      const dbg = $("debug");
      if (dbg) {
        const isHidden = dbg.hidden || dbg.style.display === "none" || dbg.style.opacity === "0";
        setDebugVisible(isHidden);
      }
    }

    // T: porta il cursore dentro il campo #typeBox
    if (e.key === "t" || e.key === "T") {
      e.preventDefault();
      typeInput?.focus();
    }

    // W: risveglia manualmente J.A.R.V.I.S.
    if (e.key === "w" || e.key === "W") {
      awake = true;
      sleeping = false;
      sfx.wake();
      scene?.wake?.();
      setStatus("IN ASCOLTO", "listen");
      speak(`Sì, ${state.settings.addressAs}?`);
    }

    // R: azzera voce, cronologia e sottotitoli
    if (e.key === "r" || e.key === "R") {
      mouth.stop();
      history = [];
      pendingAgenda = null;
      showHeard("");
      showReply("");
      setStatus("IN ASCOLTO", "listen");
    }

    // J: apre o chiude il pannello configurazione #setup
    if (e.key === "j" || e.key === "J") {
      if ($("setup")?.classList.contains("open")) closeSetup();
      else openSetup();
    }

    // H: attiva o disattiva la webcam per il tracciamento mani
    if (e.key === "h" || e.key === "H") {
      hands.toggle();
    }
  });
}

// ============================================================================
// 11. SEQUENZA DI AVVIO (BOOT)
// ============================================================================

/**
 * Inizializza orologio, UI, rete, finestre, webcam e carica i dati dal server.
 */
async function boot() {
  startClock();
  startSynapseCounter();
  applyTheme(localStorage.getItem("jarvis_theme") || "jarvis");
  bindUI();
  ensureControlsAccessible();
  startInternetMonitor();

  try {
    windows.restoreFromLocal({ silent: true });
  } catch (err) {
    debug("debugError", `WIN LOCAL: ${err?.message || err}`);
  }

  try {
    preloadHandTracking();
  } catch (err) {
    debug("debugError", `MANI INIT: ${err?.message || err}`);
  }

  try {
    state = await api("/api/bootstrap");
    applyTheme(localStorage.getItem("jarvis_theme") || state.setup?.theme || "jarvis");
    refreshSetupBadge();
    await windows.restore({ silent: true });
    if (!brainReady()) {
      const gate = $("gate");
      if (gate) {
        gate.hidden = true;
        gate.style.display = "none";
      }
      openSetup();
    }
  } catch {
    debug("debugError", "server non raggiungibile");
    const gateText = $("gateText");
    if (gateText) gateText.textContent = "CLICCA PER AVVIARE (OFFLINE)";
  }

  ensureControlsAccessible();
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

// Avvia l'applicazione
boot();
