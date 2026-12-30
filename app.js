// ============================================================================
// app.js — Controllore principale dell'interfaccia J.A.R.V.I.S.
// ============================================================================

// Importa la scena 3D (orb neurale di J.A.R.V.I.S.)
import { JarvisScene } from "./scene.js";
// Importa il motore di ascolto (Ears), la sintesi vocale (Mouth), gli effetti sonori (sfx) e l'AudioContext
import { Ears, Mouth, sfx, audioCtx } from "./audio.js";
// Importa il gestore delle finestre olografiche mobili/ridimensionabili
import { HoloWindowManager } from "./window.js";
// Importa il tracciamento mani tramite webcam e MediaPipe
import { HandTracker } from "./hand.js";
// Funzioni pure sul testo (filtro <think>, frasi da pronunciare, saluti): provate dai test
import { stripThinkTags, extractSpeakableSentences, isGreetingOnly as soloSaluto, isOnlineCheck, frammentoDaIgnorare, hasWakeWord, rimuoviWakeWord, sembraEco } from "./testo.js";
// Disegno sicuro delle liste: niente innerHTML con dati esterni (vedi interfaccia.js)
import { disegnaAgenda, riempiModelli } from "./interfaccia.js";
// Video YouTube nella finestra olografica e relativi comandi vocali
import { YouTubePlayer } from "./youtube.js";
import { leggiComandoMedia, COMANDI_SENZA_NOME, titoloBreve } from "./comandimedia.js";
// Telefonate con il telefono dell'utente: finestra della chiamata e comandi «chiama …»
import { ChiamataTelefono } from "./telefono.js";
import { leggiComandoAlexa } from "./comandialexa.js";
import { leggiComandoTV, ignoraPerTV } from "./comanditv.js";
import { leggiComandoAgenti, siNo, leggiRispostaAgente, riepilogoVocale, rigaAgenti } from "./comandiagenti.js";
import { preparaFinestraAgenti } from "./agentiui.js";
import { leggiComandoDiagnostica, riepilogoDiagnostica } from "./comandidiagnostica.js";
import { leggiComandoChiamata, capisciRisposta, PAROLE_TIPO } from "./comanditelefono.js";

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
  setup: {},             // Stato della configurazione (cervello AI, voce, calendario)
};

// Variabili di stato operative per il ciclo di ascolto, pensiero e parola
let awake = false;          // Indica se l'assistente è attivo e in ascolto diretto
let modalitaTV = localStorage.getItem("jarvis_tv") === "1"; // TV accesa: si dà retta solo a chi dice «Jarvis»
let sleeping = false;       // Indica se l'assistente è stato messo in standby/pausa
let busy = false;           // Evita di avviare due richieste AI contemporaneamente
let speaking = false;       // True mentre la voce sta riproducendo audio (anti-eco)
let lastSpokenAt = 0;       // Timestamp in ms di quando la voce ha finito di parlare
let history = [];           // Cronologia messaggi user/assistant inviata al modello
let pendingAgenda = null;   // Eventuale impegno in attesa di conferma vocale sì/no
let netCheckTimer = null;   // Riferimento al setInterval che verifica Internet ogni 60s
let thinkTimerId = null;    // Riferimento al setInterval che aggiorna i secondi in #thinkTime
let thinkStartTime = 0;     // Timestamp di inizio elaborazione per calcolare i secondi trascorsi
let streamAbort = null;     // AbortController della risposta in corso: serve al tasto R per annullarla
let inChiamata = false;     // True durante una telefonata: Jarvis NON esegue nessun comando finché non finisce
let silenzioAlexaFino = 0;  // Dopo aver parlato ad Alexa Jarvis non ascolta per un po': non deve prendere per comandi le risposte di Alexa
let alexaConfig = { libero: false, comandi: [] };
let alexaLetta = 0;
let chiamataInAttesa = null; // Domanda aperta di Jarvis per la telefonata («intendi Mario Rossi?»)
let uiAgenti = null;         // Finestra AGENTI aperta (null = chiusa)
let statoAgenti = null;      // Ultima foto della squadra letta dal server
let domandaAgenti = null;    // Domanda di un agente appena fatta a voce: la prossima frase è la risposta { id, t }
let confermaAgenti = null;   // «Vuoi davvero eliminare tutti gli agenti?» in attesa di sì/no { tipo, t }
const domandeDette = new Set();   // Domande già lette a voce in questa pagina
const domandeRimandate = new Map(); // id domanda → quando la si può richiedere
const annunciDetti = new Set();
let fraseDetteRecenti = []; // ultime frasi pronunciate da Jarvis: servono a riconoscere il suo stesso eco
let lastActivity = Date.now(); // ultimo momento di dialogo: serve al ritorno automatico in attesa
let calendarUnlink = false; // True se nella configurazione è stato premuto SCOLLEGA CALENDARIO

// Se il server non manda nulla per tanto tempo, la richiesta viene annullata.
// (Le AI gratuite lente possono restare mute fino a ~45 s prima del ripiego.)
const CHAT_SILENZIO_MS = 75_000;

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

  ["setupBtn", "pauseBtn", "tvBtn", "fsBtn"].forEach((btnId) => {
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
 * Dice a che punto è l'attesa del cervello: nel riquadro #thinking (con i secondi che scorrono) e nell'intestazione.
 * @param {string} testo - Es. «IN ATTESA DI OLLAMA · gemma3:1b…»
 */
function mostraAttesa(testo) {
  const l = $("thinkLabel");
  if (l) l.textContent = testo;
  const s = $("statusText");
  if (s && document.body.dataset.mode === "think") s.textContent = testo;
  debug("debugState", testo);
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
// 2. SCENA 3D (#gl), FINESTRE OLOGRAFICHE E TRACCIAMENTO MANI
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

// Lettore YouTube: una sola finestra video, riusata a ogni richiesta (vedi youtube.js)
const youtube = new YouTubePlayer({
  windows,
  onMessage: (testo) => showReply(testo),
  staParlando: () => speaking,
});

// Telefonata: durante la chiamata Jarvis smette di ascoltare e di eseguire comandi (vedi telefono.js)
const chiamata = new ChiamataTelefono({
  windows,
  onInizio: () => {
    inChiamata = true;
    chiamataInAttesa = null;
    youtube.pausa();
    ears.pause(); // il microfono non deve mandare a Jarvis la voce della telefonata
    awake = false;
    setStatus("IN CHIAMATA", "");
  },
  onFine: ({ errore, nome }) => {
    inChiamata = false;
    ears.resume();
    sleeping = false;
    awake = false;
    lastActivity = Date.now();
    setStatus("STANDBY", "");
    speak(errore ? `Chiamata chiusa, ${state.settings.addressAs}. ${errore}.` : `Chiamata con ${nome} terminata, ${state.settings.addressAs}.`);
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
// 3. SINTESI VOCALE PER TOKEN (Mouth) E RICONOSCIMENTO VOCALE (Ears)
// ============================================================================

const mouth = new Mouth({
  onLevel: (lvl) => scene?.setLevel?.(lvl),
  // Quando una frase inizia davvero a essere pronunciata, il testo a video si allinea.
  onSentence: (text, _dur, meta) => {
    if (meta?.caption) showReply(meta.caption);
    const ora = Date.now();
    fraseDetteRecenti.push({ text, t: ora });
    fraseDetteRecenti = fraseDetteRecenti.filter((f) => ora - f.t < 45_000).slice(-12);
  },
  onStart: () => {
    speaking = true;
    youtube.abbassa(true); // la musica scende mentre Jarvis parla
    ears?.mute?.(true); // il microfono non ascolta la voce di Jarvis
    setStatus("PARLA", "speak");
    scene?.setSpeaking?.(true);
  },
  onEnd: () => {
    speaking = false;
    youtube.abbassa(false);
    lastSpokenAt = Date.now();
    // Si riapre il microfono dopo un attimo: la coda della voce può ancora risuonare nella stanza.
    setTimeout(() => {
      if (!speaking) ears?.mute?.(false);
    }, 350);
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

let micErrore = ""; // Perché il microfono non parte (testo per l'utente), se non parte

/** Traduce l'errore del microfono in una frase che dice cosa fare. */
function spiegaErroreMic(err) {
  const nome = err?.name || "";
  if (!window.isSecureContext || !navigator.mediaDevices) {
    return `Il browser blocca il microfono perché questa pagina non è «sicura» (${location.protocol}//${location.host}). Apri Jarvis con https:// e un certificato di cui il browser si fida, oppure da http://localhost.`;
  }
  if (nome === "NotAllowedError" || nome === "SecurityError") return "Il permesso del microfono è negato: clicca sul lucchetto accanto all'indirizzo, consenti il microfono e ricarica la pagina.";
  if (nome === "NotFoundError" || nome === "OverconstrainedError") return "Il browser non trova nessun microfono: collegane uno o scegli quello giusto nelle impostazioni del browser.";
  if (nome === "NotReadableError") return "Il microfono è usato da un'altra app: chiudila e ricarica la pagina.";
  return `Il microfono non parte (${err?.message || nome || "errore sconosciuto"}).`;
}

/**
 * Aggiorna l'indicatore del microfono in basso a sinistra: dice a colpo d'occhio se Jarvis ti sente.
 *   IN ASCOLTO   = sveglio, microfono aperto: puoi parlare
 *   DÌ «JARVIS»  = in standby: sente, ma risponde solo se dici il nome
 *   PARLA…       = sta parlando: il microfono è chiuso per non sentire sé stesso
 *   MIC SPENTO   = in pausa o senza permesso/microfono
 *   IN CHIAMATA  = telefonata in corso: Jarvis non ascolta
 */
/** Accende/spegne la modalità televisione (ricordata al prossimo avvio) e aggiorna il pulsante. */
function impostaModalitaTV(on) {
  modalitaTV = !!on;
  try { localStorage.setItem("jarvis_tv", modalitaTV ? "1" : "0"); } catch { /* storage non disponibile */ }
  const b = $("tvBtn");
  if (b) { b.classList.toggle("on", modalitaTV); b.setAttribute("aria-pressed", String(modalitaTV)); }
  aggiornaIndicatoreMic();
}

function aggiornaIndicatoreMic() {
  const el = $("micState");
  if (!el) return;
  let stato, testo;
  if (inChiamata) [stato, testo] = ["chiamata", "IN CHIAMATA · NON ASCOLTO"];
  else if (!ears.stream && ears.engine !== "browser") [stato, testo] = ["spento", micErrore ? "MIC BLOCCATO · VEDI AVVISO" : "MIC NON ATTIVO"];
  else if (ears.paused) [stato, testo] = ["spento", "MIC IN PAUSA"];
  else if (ears.muted || speaking || mouth.busy) [stato, testo] = ["parla", "STO PARLANDO"];
  else if (modalitaTV && !sleeping) [stato, testo] = ["attesa", `MODALITÀ TV · DÌ «${(state.settings.wakeWord || "jarvis").toUpperCase()}»`];
  else if (awake && !sleeping) [stato, testo] = ["ascolto", "IN ASCOLTO"];
  else [stato, testo] = ["attesa", `DÌ «${(state.settings.wakeWord || "jarvis").toUpperCase()}»`];
  if (el.dataset.stato !== stato) el.dataset.stato = stato;
  const label = el.querySelector("span");
  if (label && label.textContent !== testo) label.textContent = testo;
}

const ears = new Ears({
  onFinal: (text, meta) => {
    if (!text) return;
    if (inChiamata || Date.now() < silenzioAlexaFino) return; // telefonata o Alexa che risponde: nessun comando
    if (meta?.echo) return; // sentito mentre il microfono era chiuso: è l'eco della voce di Jarvis
    // Rete di sicurezza: se ricalca ciò che Jarvis ha appena detto, è la sua voce, non la tua.
    if (sembraEco(text, fraseDetteRecenti.map((f) => f.text))) {
      debug("debugError", `ECO ignorato: «${text.slice(0, 50)}»`);
      return;
    }
    // Anti-eco a livello di coda, non soltanto durante il singolo campione audio:
    // Mouth.busy resta true anche mentre il TTS sta scaricando la frase successiva.
    // Questo evita che una pausa di rete tra due frasi venga scambiata per un nuovo
    // comando pronunciato dall'utente (e quindi che Jarvis entri in un ciclo infinito).
    if (speaking || mouth.busy || Date.now() - lastSpokenAt < 1200) return;
    lastActivity = Date.now();
    showHeard(text);
    handleVoiceInput(text);
  },
  onInterim: (text) => {
    if (!text) return;
    // Stessa protezione per i risultati provvisori mostrati nei sottotitoli.
    if (speaking || mouth.busy || Date.now() - lastSpokenAt < 1200) return;
    lastActivity = Date.now(); // sta parlando: non è un silenzio
    showHeard(text);
  },
  onState: (rec) => debug("debugRec", rec),
  onEngine: (eng) => debug("debugEngine", eng),
  onMic: (mic, rms = 0) => {
    const pct = Math.max(0, Math.min(100, Math.round((mic || 0) * 100)));
    const bar = $("micBar");
    if (bar) bar.style.width = `${pct}%`;
    scene?.setMic?.(mic || 0);
    $("micState")?.classList.toggle("sentito", (mic || 0) > 0.15 && !ears.muted && !ears.paused);
    debug("debugMic", `${pct}% (rms ${Number(rms || 0).toFixed(3)})`);
  },
  onError: (err) => debug("debugError", err || "—"),
});

// ============================================================================
// 4. MONITORAGGIO RETE INTERNET (AVVIO + OGNI 60s) E FALLBACK OLLAMA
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
      "bottom:58px",   // subito sopra l'indicatore del microfono (#micState, bottom:16px)
      "left:18px",
      "max-width:min(560px,calc(100vw - 36px))",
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
// 5. BADGE CERVELLO (#brainChip) E MODALE DI CONFIGURAZIONE (#setup)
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
  const models = state.setup?.ollama?.models || [];
  const current = state.setup?.ollamaModel || models[0] || "";
  riempiModelli($("ollamaModel"), models, current);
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

  // Il calendario non viene mai mostrato (è un link privato): si dice solo se è collegato.
  calendarUnlink = false;
  const calState = $("calendarState");
  if (calState) {
    calState.textContent = s.calendar
      ? `Calendario collegato (${s.calendarEvents || 0} eventi). Per cambiarlo incolla un nuovo link; per toglierlo premi SCOLLEGA.`
      : "Nessun calendario collegato.";
  }
  // Il pannello di FreeLLMAPI è dove lo ha trovato il server (di solito la porta 3001).
  const dash = $("freeDash");
  if (dash && /^https?:\/\//.test(s.free?.dashboard || "")) dash.href = s.free.dashboard;

  // Link diretti ai pannelli (FreeLLMAPI, Home Assistant, VoiceStudio): compaiono solo quelli che il server conosce.
  const link = s.links || {};
  let qualcuno = false;
  for (const [id, url] of [["linkFreellmapi", link.freellmapi], ["linkHomeassistant", link.homeassistant], ["linkVoicestudio", link.voicestudio]]) {
    const a = $(id);
    if (!a) continue;
    const ok = /^https?:\/\//.test(url || "");
    a.hidden = !ok;
    if (ok) { a.href = url; qualcuno = true; }
  }
  const serviziBox = $("serviziBox");
  if (serviziBox) serviziBox.hidden = !qualcuno;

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
// 6. AGENDA GIORNALIERA (#agenda)
// ============================================================================

/**
 * Renderizza nella lista <ol id="agenda"> gli impegni odierni.
 */
function renderAgenda() {
  disegnaAgenda($("agenda"), state.briefing?.today || []);
}

// ============================================================================
// 7. STREAMING SSE PER TOKEN (/api/chat/stream) E VOCE IMMEDIATA
// ============================================================================

/**
 * Invia il messaggio dell'utente a /api/chat/stream, legge gli eventi SSE token
 * per token e invia subito i token puliti a Mouth senza aspettare la fine della frase.
 * @param {string} userMessage - Messaggio o comando dell'utente
 */
async function streamChatAndSpeak(userMessage) {
  busy = true;
  setStatus("ELABORO…", "think");
  mostraAttesa("INVIO AL CERVELLO…");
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
  let primaFraseDetta = false; // la prima frase può partire alla prima virgola, per cominciare a parlare prima
  let didascalia = ""; // il testo mostrato a video cresce frase dopo frase, quando Jarvis la pronuncia

  /** Accoda le frasi complete e conserva il residuo per il prossimo delta. */
  const queueCompletedSentences = (flush = false) => {
    const { chunks, rest } = extractSpeakableSentences(speechBuffer, flush, !primaFraseDetta);
    speechBuffer = rest;
    for (const sentence of chunks) {
      primaFraseDetta = true;
      didascalia = didascalia ? `${didascalia} ${sentence}` : sentence;
      mouth.say(sentence, { caption: didascalia });
    }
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

    if (ev.type === "waiting") {
      // Il server sta interrogando un cervello: lo si dice chiaramente (con i secondi che passano nel riquadro).
      const nome = ev.provider === "GRATIS" ? "IL CERVELLO GRATUITO" : ev.provider === "OLLAMA" ? "OLLAMA" : ev.provider;
      const dettaglio = ev.model && ev.model !== "auto" ? ` · ${ev.model}` : "";
      mostraAttesa(ev.attempt > 1
        ? `NON RISPONDE: RIPROVO CON UN'ALTRA AI (${ev.attempt}/${ev.of})…`
        : `IN ATTESA DI ${nome}${dettaglio}…`);
    } else if (ev.type === "brain") {
      showBrain(ev);
      if (ev.provider && !/CALCOLATRICE|OROLOGIO/.test(ev.provider)) mostraAttesa(`${ev.provider} STA RISPONDENDO…`);
    } else if (ev.type === "agenda" && ev.today) {
      state.briefing.today = ev.today;
      renderAgenda();
    } else if (ev.type === "delta" && ev.text) {
      if (!fullReply) mostraAttesa("RISPOSTA IN ARRIVO…");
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
      // Il testo NON si mostra qui: compare frase per frase insieme alla voce (vedi onSentence).
      queueCompletedSentences(false);
    }
  };

  // La richiesta si può annullare (tasto R) e scade se il server tace troppo a lungo.
  const controllo = new AbortController();
  streamAbort = controllo;
  let scaduta = false;
  let timerSilenzio = null;
  const riarmaTimer = () => {
    clearTimeout(timerSilenzio);
    timerSilenzio = setTimeout(() => {
      scaduta = true;
      controllo.abort();
    }, CHAT_SILENZIO_MS);
  };
  riarmaTimer();

  try {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controllo.signal,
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
      riarmaTimer(); // il server ha dato segni di vita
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
      history.push(
        { role: "user", content: userMessage },
        { role: "assistant", content: finalClean }
      );
      if (history.length > 24) history = history.slice(-24);
    }
  } catch (err) {
    // Il dettaglio tecnico va solo nel pannello diagnostica (tasto D), mai a voce.
    debug("debugError", `CHAT: ${err?.message || err}`);
    // Se l'utente ha annullato (tasto R) non si dice nulla; altrimenti una frase breve e gentile.
    if (!controllo.signal.aborted || scaduta) {
      const errMsg = scaduta
        ? `Mi dispiace, ${state.settings.addressAs}: ci sto mettendo troppo. Riprova tra un istante.`
        : `La connessione con la mia mente si è interrotta, ${state.settings.addressAs}. Riprova tra un istante.`;
      showReply(errMsg);
      mouth.say(errMsg);
    }
  } finally {
    clearTimeout(timerSilenzio);
    if (streamAbort === controllo) streamAbort = null;
    mouth.open = false;
    mouth.next();
    busy = false;
    if (!speaking && !mouth.busy) {
      setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
      scene?.setMode?.(awake ? "listen" : "sleep"); // la scena non deve restare nello stato "pensa"
    }
  }
}

// ============================================================================
// 8. WAKE WORD, SALUTI IMMEDIATI E COMANDI VOCALI / TESTUALI LOCALI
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
  return soloSaluto(text, state.settings.wakeWord);
}

/**
 * Filtra la frase trascritta dal microfono controllando la wake word ("jarvis")
 * e lo stato di standby/risveglio prima di inoltrarla a handleIntent.
 * @param {string} rawText - Frase riconosciuta da Ears
 */
function handleVoiceInput(rawText) {
  if (inChiamata || Date.now() < silenzioAlexaFino) return; // telefonata o Alexa che risponde: nessun comando
  const wake = (state.settings.wakeWord || "jarvis").toLowerCase().trim();
  const lower = rawText.toLowerCase().trim();

  // «Jarvis, sei in linea?»: si sveglia (se serve), risponde e resta in ascolto.
  // In standby o a riposo serve la parola di risveglio; da sveglio basta la frase.
  if (isOnlineCheck(lower, wake) && (awake || hasWakeWord(lower, wake))) {
    sleeping = false;
    awake = true;
    sfx.wake();
    setStatus("IN ASCOLTO", "listen");
    speak(`Per lei sempre ${state.settings.addressAs}.`);
    return;
  }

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

  // Modalità televisione: la TV parla forte e il microfono la sente. Si risponde solo se nella frase c'è «Jarvis».
  if (ignoraPerTV(modalitaTV, hasWakeWord(lower, wake))) {
    debug("debugError", `TV: ignorato «${rawText.slice(0, 40)}»`);
    return;
  }

  // Mentre un video suona, il microfono sente anche la musica: si dà retta solo a chi dice
  // «Jarvis …» oppure a un semplice comando per il video (pausa, volume, chiudi…).
  if (youtube.inRiproduzione && !hasWakeWord(lower, wake)) {
    const c = leggiComandoMedia(rimuoviWakeWord(rawText, wake));
    if (!c || !COMANDI_SENZA_NOME.includes(c.tipo)) return;
  }

  if (!awake) {
    if (!lower.includes(wake) && !isGreetingOnly(lower)) return;
    awake = true;
    sfx.wake();
    setStatus("IN ASCOLTO", "listen");

    const stripped = rimuoviWakeWord(rawText, wake);
    if (!stripped || isGreetingOnly(stripped)) {
      presentJarvis();
      return;
    }
    handleIntent(stripped, { daVoce: true });
    return;
  }

  // Il nome può stare all'inizio, in mezzo o in fondo («quanti ne abbiamo oggi jarvis»): si toglie solo lui.
  const cleaned = rimuoviWakeWord(rawText, wake);
  if (!cleaned || isGreetingOnly(rawText) || isGreetingOnly(cleaned)) {
    presentJarvis();
    return;
  }

  handleIntent(cleaned, { daVoce: true });
}

// ----------------------------------------------------------------------------
// Alexa
// ----------------------------------------------------------------------------
/** Rilegge le frasi per Alexa dal server (al massimo ogni 10 secondi, senza far aspettare nessuno). */
function aggiornaAlexaSeVecchia() {
  if (Date.now() - alexaLetta < 10_000) return;
  alexaLetta = Date.now();
  api("/api/alexa")
    .then((c) => {
      alexaConfig = { libero: !!c.libero, comandi: Array.isArray(c.comandi) ? c.comandi : [] };
      if (c.errori?.length) debug("debugError", `ALEXA: ${c.errori[0]}`);
    })
    .catch(() => {});
}

/**
 * Gira una frase ad Alexa (di serie tramite Home Assistant, vedi lib/homeassistant.mjs).
 * Mentre Alexa risponde Jarvis non ascolta (altrimenti la sua risposta sembrerebbe un comando).
 */
async function gestisciAlexa(cmd) {
  const chi = state.settings.addressAs;
  if (cmd.tipo === "per-alexa") {
    // Stai parlando direttamente ad Alexa: Jarvis sta zitto e non ascolta la sua risposta.
    silenzioAlexaFino = Date.now() + 8_000;
    return;
  }
  if (cmd.tipo === "alexa-sconosciuta") {
    return speak(`Non ho questa frase tra quelle per Alexa, ${chi}.`);
  }
  silenzioAlexaFino = Date.now() + 25_000; // provvisorio: copre anche il tempo in cui Jarvis parla
  // Il server controlla che la frase sia nell'elenco e la manda ad Alexa tramite Home Assistant (dietro le quinte);
  // solo con "metodo": "voce" in data/alexa.json risponde «via: voce» e allora Jarvis la dice ad alta voce.
  let esito;
  try {
    esito = await api("/api/alexa/esegui", { method: "POST", body: JSON.stringify({ comando: cmd.comando }) });
  } catch (err) {
    silenzioAlexaFino = 0;
    debug("debugError", `ALEXA: ${err?.message || err}`);
    return speak(`Non riesco a parlare con Alexa, ${chi}.`);
  }
  if (esito.via === "errore") {
    silenzioAlexaFino = 0;
    showReply(esito.errore || "Alexa non risponde.");
    return speak(`Alexa non è raggiungibile, ${chi}.`);
  }
  speak(cmd.risposta || `Lo chiedo ad Alexa, ${chi}.`);
  if (esito.via === "voce") {
    await attendiFineVoce();
    speak(`Alexa, ${cmd.comando}`, { alexa: true });
  }
  await attendiFineVoce();
  silenzioAlexaFino = Date.now() + 6_000; // Alexa risponde («va bene», «ok»…): Jarvis non la scambia per un comando
  debug("debugState", `ALEXA ← «${cmd.comando}» (${esito.via})`);
}

// ----------------------------------------------------------------------------
// Telefonate
// ----------------------------------------------------------------------------
/** Aspetta che Jarvis finisca di parlare (di serie al massimo 8 secondi; la diagnostica ne aspetta fino a 120): la sua voce non deve finire nella telefonata. */
async function attendiFineVoce(massimoMs = 8000) {
  await new Promise((r) => setTimeout(r, 200));
  const limite = Date.now() + massimoMs;
  while ((speaking || mouth.busy) && Date.now() < limite) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 400));
}

async function avviaChiamataA(nome, numero) {
  const chi = state.settings.addressAs;
  speak(`Chiamo ${nome}, ${chi}.`);
  await attendiFineVoce();
  try {
    await chiamata.avvia(nome, numero);
  } catch (err) {
    debug("debugError", `TELEFONO: ${err?.message || err}`);
    speak(`Non sono riuscito a far partire la chiamata, ${chi}.`);
    showReply(`Chiamata non riuscita: ${err?.message || err}`);
  }
}

/** Sceglie il numero del contatto; se serve, chiede quale. */
async function scegliNumeroEChiama(contatto, tipoRichiesto) {
  const chi = state.settings.addressAs;
  let numero = null;
  if (tipoRichiesto) numero = contatto.numeri.find((n) => n.tipo === tipoRichiesto)?.numero || null;
  numero ??= contatto.numeroPreferito;
  if (numero) return avviaChiamataA(contatto.nome, numero);

  const opzioni = contatto.numeri.slice(0, 3);
  chiamataInAttesa = { t: Date.now(), tipo: "numero", contatto, opzioni };
  const parlati = opzioni.map((n) => n.tipo).join(", ");
  return speak(`${contatto.nome} ha più numeri, ${chi}: ${parlati}. Quale chiamo?`);
}

async function gestisciChiamata(cmd) {
  const chi = state.settings.addressAs;
  setStatus("CERCO…", "think");
  try {
    let r;
    try {
      r = await api(`/api/telefono/cerca?q=${encodeURIComponent(cmd.contatto)}`);
    } catch (err) {
      debug("debugError", `RUBRICA: ${err?.message || err}`);
      return speak(`Non riesco a consultare la rubrica, ${chi}.`);
    }
    if (!r.disponibile) {
      showReply(r.motivo || "Telefono non collegato.");
      return speak(`Il telefono non è collegato, ${chi}.`);
    }
    if (!r.contatti) return speak(`Non ho nessun contatto in rubrica, ${chi}. Metti il file contatti punto vcf nella cartella data.`);

    if (r.esito === "nessuno") return speak(`Non trovo ${cmd.contatto} in rubrica, ${chi}.`);
    if (r.esito === "sicuro") return await scegliNumeroEChiama(r.risultati[0], cmd.numero);
    if (r.esito === "conferma") {
      chiamataInAttesa = { t: Date.now(), tipo: "conferma", contatto: r.risultati[0], tipoNumero: cmd.numero };
      return speak(`Intendi ${r.risultati[0].nome}, ${chi}?`);
    }
    // più persone plausibili
    const opzioni = r.risultati.slice(0, 3);
    chiamataInAttesa = { t: Date.now(), tipo: "scelta", opzioni, tipoNumero: cmd.numero };
    return speak(`Quale chiamo, ${chi}: ${opzioni.map((c) => c.nome).join(", oppure ")}?`);
  } finally {
    if (!speaking && !inChiamata) setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
  }
}

/** Gestisce la risposta dell'utente a una domanda aperta. Restituisce true se la frase era una risposta. */
async function rispondiADomandaChiamata(testo) {
  const dom = chiamataInAttesa;
  const chi = state.settings.addressAs;
  const chiavi = (c) => c.nome.split(/\s+/);

  if (dom.tipo === "conferma") {
    const r = capisciRisposta(testo, [chiavi(dom.contatto)]);
    if (r.tipo === "altro") return false; // un altro comando: la domanda decade
    chiamataInAttesa = null;
    if (r.tipo === "no") return speak(`Va bene, annullo, ${chi}.`), true;
    await scegliNumeroEChiama(dom.contatto, dom.tipoNumero);
    return true;
  }
  if (dom.tipo === "scelta") {
    const r = capisciRisposta(testo, dom.opzioni.map(chiavi));
    if (r.tipo === "altro") return false;
    chiamataInAttesa = null;
    if (r.tipo === "no") return speak(`Va bene, annullo, ${chi}.`), true;
    if (r.tipo === "scelta") await scegliNumeroEChiama(dom.opzioni[r.indice], dom.tipoNumero);
    return true;
  }
  if (dom.tipo === "numero") {
    const r = capisciRisposta(testo, dom.opzioni.map((n) => PAROLE_TIPO[n.tipo] || [n.tipo]));
    if (r.tipo === "altro") return false;
    chiamataInAttesa = null;
    if (r.tipo === "no") return speak(`Va bene, annullo, ${chi}.`), true;
    if (r.tipo === "scelta") await avviaChiamataA(dom.contatto.nome, dom.opzioni[r.indice].numero);
    return true;
  }
  return false;
}

/**
 * Esegue un comando per i video (vedi comandimedia.js e youtube.js).
 * @param {{tipo:string, richiesta?:string}} cmd
 */
async function gestisciMedia(cmd) {
  const chi = state.settings.addressAs;
  switch (cmd.tipo) {
    case "play": {
      setStatus("CERCO…", "think");
      try {
        const r = await api(`/api/youtube/search?q=${encodeURIComponent(cmd.richiesta)}`);
        const lista = Array.isArray(r.results) ? r.results : [];
        if (!lista.length) return speak(`Non trovo nulla per ${cmd.richiesta}, ${chi}.`);
        speak(`Riproduco ${titoloBreve(lista[0].title)}, ${chi}.`);
        await youtube.riproduci(lista);
      } catch (err) {
        debug("debugError", `YOUTUBE: ${err?.message || err}`);
        speak(`Non riesco a raggiungere YouTube, ${chi}.`);
      } finally {
        if (!speaking) setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
      }
      return;
    }
    case "pausa":
      youtube.pausa();
      return speak(`In pausa, ${chi}.`);
    case "riprendi":
      youtube.riprendi();
      return speak(`Riprendo, ${chi}.`);
    case "chiudi":
      youtube.chiudi();
      return speak(`Video chiuso, ${chi}.`);
    case "volume-su":
      youtube.cambiaVolume(+25);
      return;
    case "volume-giu":
      youtube.cambiaVolume(-25);
      return;
    case "prossimo":
      if (!youtube.prossimo()) return speak(`Non ho altri risultati per questa ricerca, ${chi}.`);
      return;
  }
}

/**
 * Esegue i comandi locali (finestre olografiche, mani, temi, standby) oppure
 * avvia lo streaming verso il cervello AI.
 * @param {string} text - Comando pulito dell'utente
 */
// ============================================================================
// AGENTI: Jarvis coordina una squadra che lavora sul server anche a Jarvis chiuso (lib/agenti.mjs)
// ============================================================================

const chiAgenti = () => state?.settings?.addressAs || "signore";

/** Apre (o porta in primo piano) la finestra AGENTI. */
function apriAgenti() {
  const win = windows.create({
    id: "agenti", tag: "AGENTI", title: "SQUADRA", media: true, width: 580, height: 540,
    onClose: () => { uiAgenti = null; },
  });
  if (!uiAgenti) {
    uiAgenti = preparaFinestraAgenti(win.bodyEl, azioniAgenti);
    if (statoAgenti) uiAgenti.aggiorna(statoAgenti);
  }
  aggiornaAgenti();
}

const azioniAgenti = {
  async nuovaMissione(obiettivo, n) {
    uiAgenti?.messaggio("Pianifico la squadra…");
    try { await api("/api/agenti/missione", { method: "POST", body: JSON.stringify({ obiettivo, n }) }); uiAgenti?.messaggio(""); }
    catch (e) { uiAgenti?.messaggio(e.message); }
    await aggiornaAgenti();
  },
  ferma: (id) => azioneAgenti("ferma", { agente: id }),
  riprendi: (id) => azioneAgenti("riprendi", { agente: id }),
  elimina: (id) => azioneAgenti("elimina", { agente: id }),
  annullaMissione: (id) => azioneAgenti("annulla", { missione: id }),
  async rispondi(domanda, testo) {
    try {
      await api("/api/agenti/risposta", { method: "POST", body: JSON.stringify({ domanda, testo }) });
      if (domandaAgenti?.id === domanda) domandaAgenti = null;
    } catch (e) { uiAgenti?.messaggio(e.message); }
    await aggiornaAgenti();
  },
};

async function azioneAgenti(azione, extra = {}) {
  const r = await api("/api/agenti/azione", { method: "POST", body: JSON.stringify({ azione, ...extra }) });
  await aggiornaAgenti();
  return r;
}

/** Legge la squadra dal server, ridisegna la finestra e, se Jarvis è libero, dice a voce domande e novità. */
async function aggiornaAgenti() {
  let st;
  try { st = await api("/api/agenti"); } catch { return; }
  statoAgenti = st;
  debug("debugAgenti", rigaAgenti(st)); // riga AGENTI della diagnostica, sempre aggiornata
  uiAgenti?.aggiorna(st);
  annunciaAgenti(st);
}

/** Jarvis è sveglio e non sta facendo altro? Solo allora può parlare di sua iniziativa. */
const puoParlareDaSolo = () => awake && !sleeping && !speaking && !busy && !mouth.busy && !inChiamata && !ears.paused && !chiamataInAttesa;

function annunciaAgenti(st) {
  const aperte = st.domandeAperte || [];
  const adesso = Date.now();

  // Domande: una alla volta, la più vecchia. La prossima frase dell'utente sarà la risposta.
  const prossima = aperte.find((d) => (domandeRimandate.get(d.id) || 0) < adesso);
  if (domandaAgenti && !aperte.some((d) => d.id === domandaAgenti.id)) domandaAgenti = null; // risposta data da un altro punto (la finestra)
  if (prossima && !domandaAgenti) {
    const agente = (st.agenti || []).find((a) => a.id === prossima.agenteId);
    if (!awake || sleeping) {
      if (!domandeDette.has(`avviso-${prossima.id}`)) {
        domandeDette.add(`avviso-${prossima.id}`);
        showReply(`${agente?.nome || "Un agente"} ha una domanda per te: di' «${state.settings.wakeWord || "Jarvis"}» per sentirla.`);
      }
    } else if (puoParlareDaSolo()) {
      domandeDette.add(prossima.id);
      domandaAgenti = { id: prossima.id, t: adesso };
      lastActivity = adesso;
      speak(`${chiAgenti()}, ${agente?.nome || "un agente"} ha bisogno di te: ${prossima.testo}`);
      return;
    }
  }

  // Un agente si è fermato per un errore: la finestra si apre da sola e mostra il motivo; a voce lo dice appena si può
  const errori = (st.annunci || []).filter((x) => x.tipo === "errore" && !annunciDetti.has(`aperta-${x.id}`));
  if (errori.length) {
    for (const x of errori) annunciDetti.add(`aperta-${x.id}`);
    if (!uiAgenti) apriAgenti();
    if (!awake || sleeping) showReply(`Errore negli agenti: ${errori[0].testo}`);
  }

  // Novità: missione conclusa, agente fermo per errore
  const nuovi = (st.annunci || []).filter((x) => x.tipo !== "domanda" && !annunciDetti.has(x.id));
  if (nuovi.length && puoParlareDaSolo()) {
    const x = nuovi[0];
    annunciDetti.add(x.id);
    lastActivity = adesso;
    api("/api/agenti/letti", { method: "POST", body: JSON.stringify({ ids: [x.id] }) }).catch(() => {});
    speak(`${chiAgenti()}, ${x.testo}`);
  }
}

/**
 * «Esegui diagnostica» / «stato del sistema»: apre il pannello della diagnostica (come il tasto D),
 * raccoglie i dati dal pannello e dal server e li legge a voce.
 */
async function eseguiDiagnostica() {
  const chi = chiAgenti();
  setDebugVisible(true);
  debug("debugServer", "CONTROLLO IN CORSO…");
  showReply("Eseguo la diagnostica del sistema…");
  const leggi = (url) => api(url).catch(() => null);
  const [setup, rete, voce] = await Promise.all([leggi("/api/setup"), leggi("/api/net/health"), leggi("/api/voice/health")]);
  const testoDi = (id) => document.getElementById(id)?.textContent || "";
  const pannello = {
    stato: testoDi("debugState"), mic: testoDi("debugMic"), ascolto: testoDi("debugEngine"), rec: testoDi("debugRec"),
    voce: testoDi("debugVoice"), mente: testoDi("debugMind"), rete: testoDi("debugNet"), sentito: testoDi("debugText"), note: testoDi("debugError"),
  };
  const r = riepilogoDiagnostica({ pannello, setup, rete, voce, agenti: statoAgenti }, chi);
  debug("debugServer", r.riga);
  speak(r.testo);
  // Finito il report a voce (anche se lungo, fino a 2 minuti), il pannello si richiude da solo
  await attendiFineVoce(120_000);
  setDebugVisible(false);
  return r.testo;
}

/** Comandi vocali per gli agenti. */
async function gestisciAgenti(cmd) {
  const chi = chiAgenti();
  const parole = (n) => `${n} ${n === 1 ? "agente" : "agenti"}`;
  try {
    switch (cmd.tipo) {
      case "missione": {
        apriAgenti();
        showReply("Sto pianificando la squadra…");
        setStatus("PIANIFICO LA SQUADRA", "think");
        const r = await api("/api/agenti/missione", { method: "POST", body: JSON.stringify({ obiettivo: cmd.obiettivo, n: cmd.n }) });
        await aggiornaAgenti();
        return speak(`Squadra al lavoro, ${chi}: ${parole(r.agenti.length)} per «${cmd.obiettivo}»: ${r.agenti.map((a) => a.nome).join(", ")}. Ti avviso se hanno bisogno di te.`);
      }
      case "agente": {
        apriAgenti();
        const r = await api("/api/agenti/agente", { method: "POST", body: JSON.stringify({ nome: cmd.nome, compito: cmd.compito }) });
        await aggiornaAgenti();
        return speak(`Agente ${r.nome} al lavoro, ${chi}.`);
      }
      case "elimina": {
        const r = await azioneAgenti("elimina", { agente: cmd.agente });
        return speak(`Agente ${r.esito} eliminato, ${chi}.`);
      }
      case "ferma": {
        const r = await azioneAgenti("ferma", { agente: cmd.agente });
        return speak(`Agente ${r.esito} in pausa, ${chi}.`);
      }
      case "riprendi": {
        const r = await azioneAgenti("riprendi", { agente: cmd.agente });
        return speak(`Agente ${r.esito} di nuovo al lavoro, ${chi}.`);
      }
      case "fermaTutti": {
        const r = await azioneAgenti("fermaTutti");
        return speak(r.esito ? `Ho messo in pausa ${parole(r.esito)}, ${chi}.` : `Non c'è nessun agente da fermare, ${chi}.`);
      }
      case "riprendiTutti": {
        let n = 0;
        for (const a of (statoAgenti?.agenti || []).filter((x) => ["fermo", "errore", "inattivo", "attesa-crediti"].includes(x.stato))) {
          await api("/api/agenti/azione", { method: "POST", body: JSON.stringify({ azione: "riprendi", agente: a.id }) });
          n++;
        }
        await aggiornaAgenti();
        return speak(n ? `Ho rimesso al lavoro ${parole(n)}, ${chi}.` : `Nessun agente era fermo, ${chi}.`);
      }
      case "eliminaTutti":
      case "annullaMissione":
        confermaAgenti = { tipo: cmd.tipo, t: Date.now() };
        return speak(cmd.tipo === "eliminaTutti" ? `Vuoi davvero eliminare tutti gli agenti, ${chi}? Di' sì o no.` : `Vuoi davvero annullare la missione, ${chi}? Di' sì o no.`);
      case "stato":
        await aggiornaAgenti();
        return speak(riepilogoVocale(statoAgenti, chi));
      case "apri":
        apriAgenti();
        return speak(`Ecco gli agenti, ${chi}.`);
      case "chiudi":
        windows.close("agenti");
        return speak(`Finestra degli agenti chiusa, ${chi}. Continuano a lavorare.`);
    }
  } catch (e) {
    if (/non trovato/i.test(e.message)) return speak(`Non trovo quell'agente, ${chi}.`);
    return speak(`Non ci sono riuscito, ${chi}: ${e.message}.`);
  } finally {
    if (!speaking && !inChiamata) setStatus(awake ? "IN ASCOLTO" : "STANDBY", awake ? "listen" : "");
  }
}

/** Sì/no a «vuoi davvero…?». Restituisce true se la frase era la risposta. */
async function rispondiConfermaAgenti(testo) {
  const c = confermaAgenti;
  confermaAgenti = null;
  const r = siNo(testo);
  if (!r) return false; // un'altra frase: la domanda decade
  const chi = chiAgenti();
  if (r === "no") return speak(`Va bene, non faccio nulla, ${chi}.`), true;
  if (c.tipo === "eliminaTutti") {
    const x = await azioneAgenti("eliminaTutti");
    speak(`Ho eliminato ${x.esito} ${x.esito === 1 ? "agente" : "agenti"}, ${chi}.`);
  } else {
    await azioneAgenti("annulla", {});
    speak(`Missione annullata, ${chi}: gli agenti sono in pausa.`);
  }
  return true;
}

/** La frase dell'utente è la risposta alla domanda appena fatta da un agente? */
async function rispondiADomandaAgente(testo) {
  const dom = domandaAgenti;
  const chi = chiAgenti();
  const r = leggiRispostaAgente(testo);
  if (r.tipo === "vuota") return false;
  if (r.tipo === "rimanda") {
    domandaAgenti = null;
    domandeRimandate.set(dom.id, Date.now() + 10 * 60_000);
    return speak(`Va bene ${chi}, la domanda resta nella finestra degli agenti.`), true;
  }
  try {
    const x = await api("/api/agenti/risposta", { method: "POST", body: JSON.stringify({ domanda: dom.id, testo: r.testo }) });
    domandaAgenti = null;
    aggiornaAgenti();
    speak(`Ho girato la risposta a ${x.agente || "all'agente"}, ${chi}.`);
  } catch (e) {
    domandaAgenti = null; // già risposta altrove o agente eliminato
    return false;
  }
  return true;
}


async function handleIntent(text, { daVoce = false } = {}) {
  const cleanCmd = text.replace(/[.!?]+$/, "").trim();
  if (!cleanCmd) return;

  if (isGreetingOnly(cleanCmd)) {
    return presentJarvis();
  }

  // Risposta a una domanda aperta di Jarvis sulla telefonata («intendi Mario Rossi?», «cellulare o casa?»)
  if (chiamataInAttesa) {
    if (Date.now() - chiamataInAttesa.t > 30_000) chiamataInAttesa = null;
    else if (await rispondiADomandaChiamata(cleanCmd)) return;
  }

  // «esegui diagnostica», «stato del sistema»: apre la diagnostica e la legge a voce
  if (leggiComandoDiagnostica(cleanCmd)) return eseguiDiagnostica();

  // Conferma di un comando pesante sugli agenti («eliminare tutti gli agenti? sì»)
  if (confermaAgenti) {
    if (Date.now() - confermaAgenti.t > 30_000) confermaAgenti = null;
    else if (await rispondiConfermaAgenti(cleanCmd)) return;
  }

  // Comandi sugli agenti: creare la squadra, fermare, riprendere, eliminare, stato
  const agCmd = leggiComandoAgenti(cleanCmd);
  if (agCmd) return gestisciAgenti(agCmd);

  // Un agente ha fatto una domanda a voce: se la frase non è un altro comando, è la risposta
  if (domandaAgenti) {
    if (Date.now() - domandaAgenti.t > 5 * 60_000) domandaAgenti = null;
    else {
      const altro = leggiComandoTV(cleanCmd) || leggiComandoAlexa(cleanCmd, alexaConfig) || leggiComandoChiamata(cleanCmd) || leggiComandoMedia(cleanCmd) || SLEEP_CMD.test(cleanCmd);
      if (!altro && (await rispondiADomandaAgente(cleanCmd))) return;
    }
  }

  // «modalità televisione» (accesa/spenta)
  const tvCmd = leggiComandoTV(cleanCmd);
  if (tvCmd) {
    impostaModalitaTV(tvCmd === "on");
    return speak(tvCmd === "on"
      ? `Modalità televisione attiva, ${state.settings.addressAs}: ti ascolto solo se dici «${state.settings.wakeWord || "Jarvis"}».`
      : `Modalità televisione disattivata, ${state.settings.addressAs}.`);
  }

  // Alexa: «dì ad Alexa …» o una frase dell'elenco (data/alexa.json)
  aggiornaAlexaSeVecchia();
  const alx = leggiComandoAlexa(cleanCmd, alexaConfig);
  if (alx) return gestisciAlexa(alx);

  // Telefono: «chiama CONTATTO»
  const tel = leggiComandoChiamata(cleanCmd);
  if (tel) return gestisciChiamata(tel);

  // Video: «riproduci …» apre/riusa la finestra video; pausa, volume, chiudi ecc. la governano.
  const media = leggiComandoMedia(cleanCmd);
  if (media && (media.tipo === "play" || youtube.aperto)) return gestisciMedia(media);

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

  if (SLEEP_CMD.test(cleanCmd)) {
    awake = false;
    sleeping = true;
    setStatus("STANDBY", "");
    return speak(`In standby, ${state.settings.addressAs}.`);
  }

  // Frasi troppo povere sentite dal microfono («avvia», «ok allora»): non si disturba il cervello.
  if (daVoce && frammentoDaIgnorare(cleanCmd)) {
    debug("debugState", `ignorato: «${cleanCmd}»`);
    return;
  }

  if (busy) return;
  await streamChatAndSpeak(text);
}

// ============================================================================
// 9. COLLEGAMENTO PULSANTI UI E SCORCIATOIE DA TASTIERA
// ============================================================================

/**
 * Alterna pausa/ripresa del microfono sia da pulsante #pauseBtn che da codice.
 */
function togglePause() {
  if (inChiamata) return; // durante la chiamata il microfono lo gestisce la chiamata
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

  // Il browser blocca l'audio finché la pagina non riceve un gesto (clic, tasto, tocco).
  // Non c'è più una schermata che lo chieda: al PRIMO gesto qualunque l'audio si sblocca da solo.
  const sbloccaAudio = async () => {
    try {
      if (audioCtx?.state === "suspended") await audioCtx.resume();
    } catch {}
    if (audioCtx?.state === "running") {
      window.removeEventListener("pointerdown", sbloccaAudio, true);
      window.removeEventListener("keydown", sbloccaAudio, true);
      window.removeEventListener("touchstart", sbloccaAudio, true);
    }
  };
  for (const ev of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(ev, sbloccaAudio, true);
  sbloccaAudio(); // se il browser lo consente già, parte subito

  // Aggiorna i box interni quando cambia la scelta del cervello nel form
  document.querySelectorAll('#setupForm input[name="brain"]').forEach((r) => {
    r.addEventListener("change", syncSetupBoxes);
  });

  // Pulsante SCOLLEGA calendario: l'unico modo per togliere il link (un campo vuoto non lo cancella)
  $("calendarUnlink")?.addEventListener("click", () => {
    calendarUnlink = true;
    const campo = $("calendarUrl");
    if (campo) campo.value = "";
    const stato = $("calendarState");
    if (stato) stato.textContent = "Il calendario verrà scollegato quando premi ATTIVA JARVIS.";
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

    const calendarUrl = $("calendarUrl")?.value.trim() || "";
    const payload = {
      brain,
      voiceEngine: voice,
      freeKey: $("freeKey")?.value.trim() || "",
      openaiKey: $("openaiKey")?.value.trim() || "",
      ollamaModel: $("ollamaModel")?.value || "",
      elevenlabsKey: $("elevenKey")?.value.trim() || "",
      voiceStudioVoice: $("voiceStudioVoice")?.value.trim() || "",
      calendarUrl,
      // Un campo vuoto NON cancella il calendario: si scollega solo con il pulsante SCOLLEGA.
      calendarUnlink: calendarUnlink && !calendarUrl,
    };

    try {
      const saved = await api("/api/setup", { method: "POST", body: JSON.stringify(payload) });
      // Anche con errori, alcune parti possono essere state salvate: allineo lo stato mostrato.
      if (saved.status) state.setup = saved.status;
      if (!saved.ok && saved.errors) {
        const firstErr = Object.values(saved.errors)[0];
        if (errEl) errEl.textContent = firstErr || "Controlla i campi evidenziati.";
        return;
      }
      // Salvataggio riuscito: svuoto i campi con chiavi e link, non devono restare nella pagina.
      for (const campo of ["freeKey", "openaiKey", "elevenKey", "calendarUrl"]) {
        const el = $(campo);
        if (el) el.value = "";
      }
      calendarUnlink = false;
      if (saved.briefing?.today) {
        state.briefing.today = saved.briefing.today;
        renderAgenda();
      }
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

  // Pulsante TV (modalità televisione)
  impostaModalitaTV(modalitaTV);
  $("tvBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    impostaModalitaTV(!modalitaTV);
    speak(modalitaTV ? `Modalità televisione attiva: ti ascolto solo se dici «${state.settings.wakeWord || "Jarvis"}».` : "Modalità televisione disattivata.");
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
    if (!val || inChiamata) return;
    typeInput.value = "";
    lastActivity = Date.now();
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

    if (isTypingField || inChiamata) return;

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
      streamAbort?.abort(); // annulla anche una risposta ancora in arrivo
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
// 10. SEQUENZA DI AVVIO (BOOT)
// ============================================================================

/**
 * Accende il microfono all'avvio, senza schermata di attivazione. Jarvis parte in
 * attesa: si sveglia con «Ciao Jarvis». Se il browser chiede il permesso del microfono,
 * basta consentirlo una volta (poi se lo ricorda).
 */
async function avviaAscolto() {
  try {
    scene?.wake?.();
  } catch {}
  try {
    await ears?.start?.();
  } catch (err) {
    debug("debugError", `MIC: ${err?.message || err}`);
    micErrore = spiegaErroreMic(err);
    showReply(micErrore);
  }
  if (audioCtx?.state === "suspended") {
    // Il browser non ha ancora concesso l'audio: basta toccare un tasto o cliccare una volta.
    debug("debugVoice", "AUDIO IN ATTESA DI UN GESTO (clic o tasto)");
  }
}

// ----------------------------------------------------------------------------
// Ritorno automatico in attesa dopo un periodo senza dialogo
// ----------------------------------------------------------------------------
/** Secondi di silenzio dopo i quali Jarvis torna in attesa. 0 = mai. Si cambia in data/jarvis.json → settings.idleSeconds. */
function secondiInattivita() {
  const n = Number(state.settings?.idleSeconds ?? 60);
  return Number.isFinite(n) && n >= 0 ? n : 60;
}

function avviaControlloInattivita() {
  let eraSveglio = false;
  setInterval(() => {
    const sveglio = awake && !sleeping;
    if (sveglio && !eraSveglio) lastActivity = Date.now(); // appena sveglio parte il conteggio
    eraSveglio = sveglio;

    const limite = secondiInattivita();
    if (!sveglio || !limite) return;
    if (speaking || busy || mouth.busy || ears.paused || inChiamata) return;
    const ultimo = Math.max(lastActivity, lastSpokenAt);
    if (Date.now() - ultimo < limite * 1000) return;

    // Silenzio prolungato: si torna in attesa (il microfono resta acceso per sentire «Jarvis»).
    awake = false;
    setStatus("STANDBY", "");
    scene?.setMode?.("sleep");
    debug("debugError", `INATTIVITÀ: standby dopo ${limite} s`);
  }, 2000);
}

/**
 * Inizializza orologio, UI, rete, finestre, webcam e carica i dati dal server.
 */
async function boot() {
  startClock();
  startSynapseCounter();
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
    refreshSetupBadge();
    await windows.restore({ silent: true });
    if (!brainReady()) openSetup();
  } catch {
    debug("debugError", "server non raggiungibile");
    showReply("Server non raggiungibile: controlla che `npm start` sia acceso.");
  }

  ensureControlsAccessible();
  renderAgenda();
  setStatus("STANDBY", "");
  avviaAscolto();
  avviaControlloInattivita();
  // Squadra di agenti: la foto si rilegge ogni 3 secondi (i compiti vivono sul server, non qui)
  setInterval(aggiornaAgenti, 3000);
  aggiornaAgenti();
  setInterval(aggiornaIndicatoreMic, 250);
  aggiornaAlexaSeVecchia();
  aggiornaIndicatoreMic();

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
