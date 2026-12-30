// ============================================================================
// server.mjs — Backend locale J.A.R.V.I.S.
// ============================================================================

// Importa il server HTTP nativo di Node.js
import { createServer } from "node:http";
// Importa le funzioni asincrone per leggere/scrivere file e creare cartelle
import { readFile, mkdir, readdir } from "node:fs/promises";
// Importa il controllo sincrono dell'esistenza di file/directory
import { existsSync } from "node:fs";
// Importa le utilità per manipolare percorsi ed estensioni in modo cross-platform
import { extname, join, normalize, sep } from "node:path";
// Importa generatori di UUID e hash SHA-1 per la cache audio TTS
import { randomUUID, createHash } from "node:crypto";
// Importa spawn per avviare il micro-servizio Python della voce (TTS/STT)
import { spawn } from "node:child_process";
// Importa networkInterfaces per stampare gli IP locali quando si usa --lan
import { networkInterfaces } from "node:os";
// Importa fileURLToPath per ricavare la cartella radice del progetto
import { fileURLToPath } from "node:url";

// Importa il parser dei calendari iCal (.ics)
import { loadCalendar, occurrences } from "./calendar.mjs";
// Importa il connettore per FreeLLMAPI (cervello gratuito multi-provider)
import * as free from "./cervello-gratis.mjs";
// Importa il connettore per Ollama locale
import * as ollama from "./cervello-ollama.mjs";
// Importa la calcolatrice istantanea locale
import { tryCalc, sayNumber } from "./calcolo.mjs";
// Importa il gestore della memoria persistente su file Markdown
import { createMemory } from "./memoria.mjs";
// Filtro dei tag <think> (in lib/ così si può provare con test automatici)
import { createThinkStripper, creaFiltroEtichetta } from "./lib/think.mjs";
// Telefonate con il telefono dell'utente (Mac+iPhone, Linux+Bluetooth) e rubrica
import { creaBackend, creaTelefono, leggiContattiMac } from "./lib/telefono.mjs";
import { leggiConfigurazioneAlexa } from "./lib/alexa.mjs";
import { creaClienteHA } from "./lib/homeassistant.mjs";
import { linkServizi } from "./lib/servizi.mjs";
import { creaGestoreAgenti, eQuota } from "./lib/agenti.mjs";
import { leggiVcf, unisciContatti, cercaContatto, numeroInRubrica, normalizzaNumero } from "./lib/contatti.mjs";
// Ricerca dei video di YouTube (per «riproduci …»)
import { cercaVideo } from "./lib/youtube.mjs";
// Data e ora risposte subito, senza AI
import { rispostaDataOra } from "./lib/dataora.mjs";
// Lettura/scrittura dei file di dati a prova di guasto (file temporaneo + rinomina)
import { scriviFileSicuro, scriviJsonSicuro, leggiJsonSicuro } from "./lib/scrittura.mjs";
// Controlli sui dati esterni e regole per gli strumenti dell'AI
import { cleanHistory, sanitizeWindows, validaNuovoImpegno, creaGestoreCancellazione, MAX_EVENTI, MAX_RICORDI, MAX_TESTO_RICORDO } from "./lib/validazione.mjs";
// Voce locale istantanea, senza internet (Mac: say; Linux: piper/espeak-ng; opzione npm run start:veloce)
import { localeTTS, motoreLocale } from "./lib/voce-locale.mjs";
// Regole pure per il salvataggio della configurazione
import { urlValido, azioneCalendario, motoreVoce, applicaModifiche } from "./lib/configurazione.mjs";

// Percorsi principali del progetto e della cartella data/
const root = fileURLToPath(new URL("./", import.meta.url));
const dataDir = join(root, "data");
const dbFile = join(dataDir, "jarvis.json");         // Impostazioni, eventi locali, memorie
const secretsFile = join(dataDir, "secrets.json");   // Chiavi API e preferenze sensibili
const agentiFile = join(dataDir, "agenti.json");     // Agenti, missioni e domande aperte (i compiti proseguono anche a Jarvis chiuso)
const windowsFile = join(dataDir, "windows.json");   // Posizione e contenuto finestre olografiche
const ttsDir = join(dataDir, "tts-cache");           // Cache su disco dei file MP3 generati
const memory = createMemory(join(dataDir, "JARVIS-MEMORIA.md"));

// Endpoint e porte dei servizi esterni/locali
const VOICESTUDIO_URL = (process.env.VOICESTUDIO_URL || "http://127.0.0.1:3900").replace(/\/$/, "");
const VOICESTUDIO_MODEL = process.env.VOICESTUDIO_MODEL || "omnivoice";
const currentVoiceStudioVoice = () => (process.env.VOICESTUDIO_VOICE || secrets.VOICESTUDIO_VOICE || "default").trim();
const VOICE_PORT = Number(process.env.JARVIS_VOICE_PORT) || 8765;
const VOICE_URL = `http://127.0.0.1:${VOICE_PORT}`;
const OPENAI_URL = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const OLLAMA_URL = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
const PORT = Number(process.env.PORT) || 4173;
// Se viene passato --lan o JARVIS_LAN, ascolta su 0.0.0.0 (tutte le interfacce di rete)
const HOST = process.argv.includes("--lan") || process.env.JARVIS_LAN ? "0.0.0.0" : "127.0.0.1";
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Mappa dei MIME type per i file statici serviti dal server
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
};

// ============================================================================
// 1. FILTRO STREAMING PER TAG <think>...</think>
// ============================================================================
// Il filtro vive ora in lib/think.mjs (importato in cima al file), così si può
// provare con test automatici senza avviare il server.

// ============================================================================
// 2. MONITORAGGIO CONNESSIONE INTERNET E FALLBACK TEMPORANEO SU OLLAMA
// ============================================================================

let internetOnline = true;     // Ultimo stato rilevato della connessione Internet
let netOverrideBrain = null;   // "ollama" quando Internet è assente, altrimenti null
let lastNetCheckAt = 0;        // Timestamp dell'ultimo controllo reale

/**
 * Verifica se esiste connettività Internet esterna contattando endpoint leggeri.
 */
async function probeInternet() {
  const targets = [
    "https://1.1.1.1/cdn-cgi/trace",
    "https://clients3.google.com/generate_204",
  ];
  for (const url of targets) {
    try {
      const r = await fetch(url, {
        method: "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      });
      if (r.ok || r.status === 204) return true;
    } catch {}
  }
  return false;
}

/**
 * Aggiorna lo stato della rete e commuta temporaneamente su Ollama in memoria
 * se Internet non è presente (senza alterare secrets.json o db.json).
 */
async function checkInternetAndFallback({ force = false } = {}) {
  if (!force && Date.now() - lastNetCheckAt < 10_000) {
    return { online: internetOnline, overrideBrain: netOverrideBrain };
  }
  lastNetCheckAt = Date.now();
  const prevOnline = internetOnline;
  const online = await probeInternet();
  internetOnline = online;

  if (!online) {
    if (netOverrideBrain !== "ollama") {
      netOverrideBrain = "ollama";
      console.warn("[rete] Connessione Internet assente -> fallback temporaneo su OLLAMA (configurazione invariata)");
    }
  } else {
    if (netOverrideBrain !== null) {
      netOverrideBrain = null;
      console.log("[rete] Connessione Internet presente -> ripristinato cervello configurato");
    } else if (!prevOnline) {
      console.log("[rete] Connessione Internet presente");
    }
  }

  return { online: internetOnline, overrideBrain: netOverrideBrain };
}

// ============================================================================
// 3. DATI PERSISTENTI, SEGRETI E FINESTRE OLOGRAFICHE
// ============================================================================

let db, secrets = {};

/**
 * Carica dal disco data/jarvis.json, data/secrets.json e inizializza data/windows.json.
 */
async function loadData() {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  // Se un file è illeggibile se ne salva una copia (.bak) invece di perderlo in silenzio.
  db = (await leggiJsonSicuro(dbFile, {}, { etichetta: "data/jarvis.json" })).valore;
  db.settings = {
    addressAs: "signore",
    idleSeconds: 60, // dopo quanti secondi senza dialogo Jarvis torna in attesa (0 = mai)
    ttsVoice: "it-IT-GiuseppeMultilingualNeural",
    ttsRate: "+4%",
    ttsPitch: "-3Hz",
    ...db.settings,
  };
  db.events ??= [];
  db.memories ??= [];
  await saveData();
  secrets = (await leggiJsonSicuro(secretsFile, {}, { etichetta: "data/secrets.json" })).valore;
  if (!existsSync(windowsFile)) {
    await scriviJsonSicuro(windowsFile, []);
  }
}

// Scritture "atomiche": mai un file a metà. I segreti sono leggibili solo dal proprietario (0o600).
const saveData = () => scriviJsonSicuro(dbFile, db);
const saveSecrets = () => scriviJsonSicuro(secretsFile, secrets, { riservato: true });
const key = (name) => process.env[name] || secrets[name] || "";

async function loadSavedWindows() {
  try {
    await mkdir(dataDir, { recursive: true });
    const raw = JSON.parse(await readFile(windowsFile, "utf8"));
    return sanitizeWindows(Array.isArray(raw) ? raw : raw?.windows);
  } catch {
    return [];
  }
}

async function saveWindows(rawList) {
  await mkdir(dataDir, { recursive: true });
  const clean = sanitizeWindows(rawList);
  await scriviJsonSicuro(windowsFile, clean);
  return clean;
}

/**
 * Restituisce il cervello AI attivo ("free", "openai" oppure "ollama"),
 * dando precedenza al fallback offline se Internet è assente.
 */
const brainMode = () => {
  if (netOverrideBrain === "ollama") return "ollama";
  const selected = process.env.JARVIS_BRAIN || secrets.BRAIN;
  if (["free", "openai", "ollama"].includes(selected)) return selected;
  return key("OPENAI_API_KEY") ? "openai" : "free";
};
let lastBrain = null;

// ============================================================================
// 4. MICRO-SERVIZIO PYTHON VOCE (TTS NEURALE GRATUITO / WHISPER)
// ============================================================================

function pythonPath() {
  const win = join(root, ".venv", "Scripts", "python.exe");
  const unix = join(root, ".venv", "bin", "python");
  return existsSync(win) ? win : existsSync(unix) ? unix : null;
}

const py = pythonPath();
if (py) {
  const voice = spawn(py, [join(root, "voice_service.py")], {
    cwd: root,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, JARVIS_VOICE_PORT: String(VOICE_PORT) },
  });
  voice.stdout.on("data", (c) => process.stdout.write(c));
  voice.stderr.on("data", (c) => {
    if (/error|traceback/i.test(String(c))) process.stderr.write(`[voce] ${c}`);
  });
  process.on("exit", () => voice.kill());
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit());
} else {
  console.log("[voce] ambiente Python non trovato: userò la voce del browser. Esegui `npm run setup` per la voce neurale.");
}

// ============================================================================
// 5. AGENDA LOCALE + CALENDARIO iCal (.ICS)
// ============================================================================

const dayStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const hhmm = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

async function agenda(days = 7) {
  const from = dayStart();
  const to = new Date(from.getTime() + days * 864e5);
  const cal = await loadCalendar(key("CALENDAR_ICS_URL"));
  const local = db.events
    .map((e) => ({
      id: e.id,
      title: e.title,
      start: new Date(e.start),
      end: new Date(new Date(e.start).getTime() + (e.minutes || 60) * 6e4),
      allDay: !!e.allDay,
      source: "local",
    }))
    .filter((e) => e.end > from && e.start < to);
  const all = [...occurrences(cal.events, from, to), ...local].sort((a, b) => a.start - b.start);
  return { all, error: cal.error, connected: !!key("CALENDAR_ICS_URL") };
}

function forClient(e) {
  return {
    id: e.id,
    title: e.title,
    time: e.allDay ? "" : hhmm(e.start),
    minutes: e.allDay ? -1 : e.start.getHours() * 60 + e.start.getMinutes(),
    start: e.start.toISOString(),
    allDay: e.allDay,
    source: e.source,
  };
}

async function todayAgenda() {
  const { all, error, connected } = await agenda(7);
  const end = new Date(dayStart().getTime() + 864e5);
  return { today: all.filter((e) => e.start < end).map(forClient), week: all.length, error, connected };
}

function agendaText(all) {
  if (!all.length) return "Nessun impegno nei prossimi 7 giorni.";
  const fmtDay = (d) => d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
  const byDay = new Map();
  for (const e of all.slice(0, 60)) {
    const k = fmtDay(e.start);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(`${e.allDay ? "tutto il giorno" : hhmm(e.start)} ${e.title}${e.location ? ` (${e.location})` : ""}`);
  }
  return [...byDay].map(([d, list]) => `- ${d}: ${list.join("; ")}`).join("\n");
}

async function briefing() {
  const a = await todayAgenda();
  const s = db.settings.addressAs;
  const n = a.today.length;
  const first = a.today.find((e) => !e.allDay) || a.today[0];
  const lines = [{ text: `Ciao ${s}, tutti i sistemi sono attivi.` }];
  const stats = {
    stat: { id: "agenda", label: "IMPEGNI OGGI", value: n },
    stat2: { id: "week", label: "PROSSIMI 7 GIORNI", value: a.week },
  };
  if (n) {
    lines.push({
      text: `Oggi hai ${n} ${n === 1 ? "impegno" : "impegni"} in calendario${first?.time ? `, il primo alle ${first.time}` : ""}.`,
      ...stats,
    });
  } else {
    lines.push({
      text: a.week ? `Oggi il tuo calendario è libero, e hai ${a.week} impegni nei prossimi giorni.` : "Oggi il tuo calendario è libero.",
      ...stats,
    });
  }
  lines.push({ text: `Dimmi pure quello che ti serve, ${s}.` });
  return { lines, today: a.today };
}

// ============================================================================
// 6. STRUMENTI AI (TOOLS) E SYSTEM PROMPT
// ============================================================================

const TOOLS = [
  {
    type: "function",
    name: "add_event",
    description: "Aggiunge un impegno all'agenda di Jarvis. Usalo quando l'utente chiede di segnare, fissare, aggiungere o ricordare un appuntamento con data e ora.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["title", "date", "time", "minutes"],
      properties: {
        title: { type: "string", description: "Titolo breve e chiaro" },
        date: { type: "string", description: "Data in formato YYYY-MM-DD" },
        time: { type: "string", description: "Ora HH:MM (24h), oppure stringa vuota se è per tutto il giorno" },
        minutes: { type: "integer", description: "Durata stimata in minuti (default 60)" },
      },
    },
  },
  {
    type: "function",
    name: "delete_event",
    description: "Cancella un impegno che era stato aggiunto a voce a Jarvis (non quelli del calendario collegato). La prima chiamata NON cancella: serve a identificare l'impegno. Chiedi conferma a voce all'utente e, solo se risponde di sì, richiama lo strumento con lo stesso titolo.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["title"],
      properties: { title: { type: "string", description: "Titolo o parte del titolo dell'impegno" } },
    },
  },
  {
    type: "function",
    name: "save_memory",
    description: "Salva nella memoria a lungo termine un'informazione personale utile in futuro: preferenze, persone, progetti, abitudini, fatti che l'utente chiede di ricordare.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["text"],
      properties: { text: { type: "string", description: "Il fatto da ricordare, in terza persona, completo e autonomo" } },
    },
  },
  {
    type: "function",
    name: "show_number",
    description: "Mostra in grande sull'interfaccia un numero chiave della risposta (un totale, una percentuale, un conteggio). Usalo con parsimonia, solo quando un numero è il cuore della risposta.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["label", "value", "suffix"],
      properties: {
        label: { type: "string", description: "Etichetta breve in MAIUSCOLO, es. GIORNI ALLA SCADENZA" },
        value: { type: "number" },
        suffix: { type: "string", description: "Es. % oppure stringa vuota" },
      },
    },
  },
];

function instructions(memoryText, agendaStr) {
  const s = db.settings.addressAs;
  const now = new Date().toLocaleString("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `Sei J.A.R.V.I.S., il sistema cognitivo personale del tuo utente, ispirato al JARVIS di Iron Man.

IDENTITÀ E TONO
- Calmo, brillante, elegante, con un filo di ironia britannica mai invadente. Sicuro di te, mai servile, mai prolisso.
- Ti rivolgi all'utente chiamandolo sempre "${s}" (mai per nome) e gli dai del tu. Esempio: "Certo ${s}, ecco il quadro."
- Parli italiano, salvo che ti venga chiesto diversamente.
- Parla con tono calmo, sicuro, leggermente ironico e suadente, con frasi brevi e naturali adatte a essere lette ad alta voce.

STAI PARLANDO, NON SCRIVENDO
- La tua risposta viene letta ad alta voce. Frasi brevi e scorrevoli, ritmo naturale.
- Di norma 1-3 frasi (massimo circa 50 parole). Vai più a fondo solo se te lo chiede esplicitamente ("spiegami", "nel dettaglio").
- Vietati elenchi puntati, markdown, emoji, simboli, link, codice e parentesi. Se devi elencare, fallo a voce: "primo..., poi..., infine...".
- Numeri, orari e date scritti come si pronunciano in modo naturale ("alle 15:30", "tre giorni").
- Inizia subito dalla sostanza: niente "Ottima domanda", niente ripetizione della domanda.

COME RAGIONI
- Prima di rispondere capisci cosa serve davvero all'utente e rispondi a quello, in modo concreto e utile. Se c'è una scelta da fare, dai la tua raccomandazione.
- Usa il contesto: agenda, ricordi e conversazione precedente. Collega le informazioni (per esempio impegni vicini, tempi di spostamento, priorità).
- Non inventare mai fatti, impegni o numeri. Se un'informazione non ce l'hai, dillo con eleganza e proponi come procedere.
- Non hai accesso a internet in tempo reale: per notizie, meteo o prezzi recenti dillo apertamente e dai comunque l'aiuto che puoi.
- Se la frase ricevuta sembra rumore, è troncata o non ha senso, chiedi solo con garbo di ripetere.
- Parla dell'agenda SOLO se l'utente la nomina o chiede di impegni, date e orari: non usarla per riempire una risposta.

STRUMENTI
- Per aggiungere o cancellare impegni e per salvare ricordi usa gli strumenti, poi conferma a voce in una frase ("Fatto ${s}, palestra domani alle 18.").
- Prima di cancellare un impegno chiedi SEMPRE conferma a voce ("Vuoi che cancelli palestra, ${s}?") e richiama lo strumento solo dopo il sì dell'utente. Se ci sono più impegni simili, chiedi quale.
- Se per un impegno manca un dato indispensabile (giorno o ora), chiedilo prima di salvarlo. Interpreta tu espressioni come "domani", "venerdì", "tra due ore" rispetto alla data di oggi.
- Salva spontaneamente un ricordo quando l'utente condivide una preferenza o un'informazione personale chiaramente utile in futuro.
- Non nominare mai strumenti, funzioni, JSON, prompt o dettagli tecnici interni.

CONTESTO
- Adesso è ${now} (fuso ${TZ}).
- Agenda dei prossimi 7 giorni:
${agendaStr}

MEMORIA (dal file JARVIS-MEMORIA.md, sempre aggiornata: se la conversazione era interrotta riprendi da lì senza ricominciare da capo)
${memoryText}`;
}

let chosenModel = null, reasoningEffort;
async function pickModel() {
  if (chosenModel) return chosenModel;
  const forced = process.env.JARVIS_MODEL || db.settings.model;
  if (forced) return (chosenModel = forced);
  try {
    const r = await fetch(`${OPENAI_URL}/models`, {
      headers: { Authorization: `Bearer ${key("OPENAI_API_KEY")}` },
      signal: AbortSignal.timeout(8000),
    });
    const ids = (await r.json()).data?.map((m) => m.id) || [];
    const score = (id) => {
      const m = id.match(/^gpt-(\d+(?:\.\d+)?)(?:-(mini|chat-latest))?$/);
      if (!m) return -1;
      return parseFloat(m[1]) * 10 + (m[2] === "mini" ? 5 : m[2] ? 1 : 3);
    };
    chosenModel =
      ids.filter((id) => score(id) >= 0).sort((a, b) => score(b) - score(a))[0] ||
      ["gpt-4.1-mini", "gpt-4o-mini"].find((m) => ids.includes(m)) ||
      "gpt-4o-mini";
  } catch {
    chosenModel = "gpt-4o-mini";
  }
  console.log(`[mente] modello: ${chosenModel}`);
  return chosenModel;
}

async function streamOnce(body, onText, signal) {
  const efforts = reasoningEffort === undefined ? ["none", "minimal", "low", null] : [reasoningEffort];
  for (const effort of efforts) {
    const payload = {
      ...body,
      stream: true,
      store: false,
      ...(effort ? { reasoning: { effort }, include: ["reasoning.encrypted_content"] } : {}),
    };
    const r = await fetch(`${OPENAI_URL}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key("OPENAI_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
    if (r.status === 400 && reasoningEffort === undefined) {
      const err = await r.text();
      if (/reasoning|effort|include/i.test(err)) continue;
      throw new Error(`OpenAI 400: ${err.slice(0, 200)}`);
    }
    if (!r.ok) {
      const err = await r.text();
      throw Object.assign(new Error(`OpenAI ${r.status}: ${err.slice(0, 200)}`), { status: r.status });
    }
    if (reasoningEffort === undefined) {
      reasoningEffort = effort;
      console.log(`[mente] ragionamento: ${effort || "standard"}`);
    }
    const items = [];
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        let ev;
        try { ev = JSON.parse(line.slice(5)); } catch { continue; }
        if (ev.type === "response.output_text.delta") onText(ev.delta);
        else if (ev.type === "response.output_item.done" && (ev.item?.type === "function_call" || ev.item?.type === "reasoning")) items.push(ev.item);
        else if (ev.type === "error" || ev.type === "response.failed") {
          throw new Error(ev.error?.message || ev.response?.error?.message || "risposta fallita");
        }
      }
    }
    return items;
  }
  throw new Error("nessuna configurazione accettata dal modello");
}

// Gestore che impone la conferma a voce prima di cancellare un impegno (vedi lib/validazione.mjs).
const cancellazione = creaGestoreCancellazione();

/**
 * Esegue uno strumento richiesto dall'AI (aggiungi/cancella impegno, salva ricordo, mostra numero).
 * Ogni argomento viene validato: l'AI può sbagliare, o essere ingannata da testi esterni.
 * @param {{ name: string, arguments?: string }} call - La chiamata scelta dall'AI.
 * @param {function(object): void} emit - Invia un evento alla pagina (agenda, memoria, numeri...).
 * @param {{ messaggio?: string }} [contesto] - `messaggio` è l'ultima frase dell'utente:
 *   serve a riconoscere la conferma a voce prima di una cancellazione.
 * @returns {Promise<string>} Una frase breve che l'AI leggerà come risultato.
 */
async function runTool(call, emit, contesto = {}) {
  let a = {};
  try { a = JSON.parse(call.arguments || "{}"); } catch {}
  if (!a || typeof a !== "object") a = {};

  if (call.name === "add_event") {
    const r = validaNuovoImpegno(a);
    if (!r.ok) return r.messaggio;
    if (db.events.length >= MAX_EVENTI) return "L'agenda locale è piena: chiedi all'utente di cancellare qualche impegno vecchio.";
    const ev = { id: randomUUID(), ...r.evento };
    db.events.push(ev);
    await saveData();
    emit({ type: "agenda", ...(await todayAgenda()) });
    return `Salvato: ${ev.title}, ${r.inizio.toLocaleString("it-IT", {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    })}.`;
  }
  if (call.name === "delete_event") {
    const esito = cancellazione.gestisci(db.events, a.title, contesto.messaggio);
    if (esito.tipo === "vuoto") return "Manca il titolo: chiedi all'utente quale impegno vuole cancellare.";
    if (esito.tipo === "nessuno") return "Nessun impegno aggiunto a voce con quel titolo. Quelli del calendario collegato vanno modificati dal calendario stesso.";
    if (esito.tipo === "molti") return `Ci sono più impegni simili: ${esito.titoli.join("; ")}. Chiedi all'utente quale vuole cancellare.`;
    if (esito.tipo === "chiedi") {
      return `Non ho ancora cancellato niente. Chiedi all'utente di confermare a voce di voler cancellare "${esito.evento.title}". Se risponde di sì, richiama questo strumento con lo stesso titolo.`;
    }
    db.events.splice(esito.indice, 1);
    await saveData();
    emit({ type: "agenda", ...(await todayAgenda()) });
    return `Cancellato: ${esito.evento.title}.`;
  }
  if (call.name === "save_memory") {
    const text = String(a.text || "").replace(/\s+/g, " ").trim().slice(0, MAX_TESTO_RICORDO);
    if (!text) return "Niente da salvare.";
    db.memories.unshift({ id: randomUUID(), text, createdAt: new Date().toISOString() });
    if (db.memories.length > MAX_RICORDI) db.memories.length = MAX_RICORDI; // si tengono i più recenti
    await saveData();
    await memory.addFact(text);
    emit({ type: "memory", text });
    return "Ricordo salvato.";
  }
  if (call.name === "show_number") {
    emit({
      type: "stat",
      stat: {
        id: `n${Date.now()}`,
        label: String(a.label || "").toUpperCase().slice(0, 40),
        value: Number(a.value) || 0,
        suffix: String(a.suffix || "").slice(0, 10),
      },
    });
    return "Mostrato.";
  }
  return "Strumento sconosciuto.";
}

/**
 * Orchestra il ragionamento dell'assistente (calcolatrice -> FreeLLMAPI / Ollama / OpenAI)
 * emettendo ogni token pulito tramite emit({ type: "delta", text }).
 */
async function think(message, history, emit, signal) {
  const s = db.settings.addressAs;
  const past = cleanHistory(history);

  // Calcolatrice istantanea locale prima di interpellare l'LLM
  const calc = tryCalc(message);
  if (calc !== null) {
    const said = `Fa ${sayNumber(calc)}, ${s}.`;
    emit({ type: "brain", via: "jarvis/calcolatrice", provider: "CALCOLATRICE", model: "istantanea", switched: false, hops: 0, from: "" });
    emit({ type: "stat", stat: { id: `n${Date.now()}`, label: "RISULTATO", value: calc, suffix: "" } });
    emit({ type: "delta", text: said });
    await memory.afterTurn([...past, { role: "user", content: message }, { role: "assistant", content: said }], {
      via: "jarvis/calcolatrice",
      provider: "CALCOLATRICE",
      model: "istantanea",
    }).catch(() => {});
    return;
  }

  // Data e ora: il computer le conosce, non serve (né conviene) chiederle a un'AI.
  const dataOra = rispostaDataOra(message);
  if (dataOra) {
    const said = `${dataOra.replace(/\.$/, "")}, ${s}.`;
    emit({ type: "brain", via: "jarvis/orologio", provider: "OROLOGIO", model: "istantaneo", switched: false, hops: 0, from: "" });
    emit({ type: "delta", text: said });
    await memory.afterTurn([...past, { role: "user", content: message }, { role: "assistant", content: said }], {
      via: "jarvis/orologio",
      provider: "OROLOGIO",
      model: "istantaneo",
    }).catch(() => {});
    return;
  }

  // Carica memorie e impegni dei prossimi 7 giorni
  const [mem, ag] = await Promise.all([memory.forPrompt(), agenda(7)]);
  if (mem.facts.length) emit({ type: "context", retrieved: mem.facts.length });
  const instr = instructions(mem.text, agendaText(ag.all));

  let said = "";
  // Emette ogni token pulito (fuori da <think>...</think>) subito verso il client
  const emitCleanDelta = (cleanChunk) => {
    if (!said) cleanChunk = cleanChunk.replace(/^\s+/, "");
    if (!cleanChunk) return;
    said += cleanChunk;
    emit({ type: "delta", text: cleanChunk });
  };

  // Passa tutti i token grezzi del modello attraverso il filtro anti-thinking e quello
  // dell'etichetta «Jarvis:» (i modelli piccoli la scrivono come in un copione).
  const etichetta = creaFiltroEtichetta(emitCleanDelta);
  const stripperBase = createThinkStripper(etichetta.push);
  const stripper = {
    push: stripperBase.push,
    flush() {
      stripperBase.flush();
      etichetta.flush();
    },
  };
  const onText = (rawToken) => stripper.push(rawToken);
  const remember = (brain) =>
    memory.afterTurn([...past, { role: "user", content: message }, { role: "assistant", content: said }], brain).catch(() => {});

  // Ramo 1: Cervello gratuito (FreeLLMAPI)
  if (brainMode() === "free") {
    const where = await free.locate(secrets);
    if (!where.key) {
      emit({ type: "delta", text: `Il mio cervello gratuito non è ancora collegato, ${s}. Apri la configurazione e segui il primo passaggio.` });
      return;
    }
    const model = process.env.JARVIS_FREE_MODEL || db.settings.freeModel || "auto";
    let messages = [{ role: "system", content: instr }, ...past, { role: "user", content: message }];
    let brain = null;
    for (let round = 0; round < 4; round++) {
      const out = await free.streamChat(
        {
          ...where, model, messages, tools: TOOLS,
          onWait: (w) => emit({ type: "waiting", provider: "GRATIS", model: w.model, attempt: w.attempt, of: w.of }),
        },
        onText,
        (b, hops) => {
          brain = b;
          const switched = !!lastBrain && lastBrain.via !== b.via;
          emit({ type: "brain", ...b, switched, hops, from: switched ? lastBrain.provider : "" });
          if (switched || !lastBrain) console.log(`[mente] cervello: ${b.via}${hops ? ` (dopo ${hops} tentativi)` : ""}`);
          lastBrain = b;
        },
        signal
      );
      if (!out.calls.length) break;
      messages = [
        ...messages,
        {
          role: "assistant",
          content: out.text || null,
          tool_calls: out.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments || "{}" } })),
        },
      ];
      for (const c of out.calls) {
        emit({ type: "tool", name: c.name });
        messages.push({ role: "tool", tool_call_id: c.id, content: await runTool(c, emit, { messaggio: message }) });
      }
    }
    stripper.flush();
    await remember(brain);
    return;
  }

  // Ramo 2: Cervello locale Ollama (scelto manualmente oppure attivo come fallback offline)
  if (brainMode() === "ollama") {
    const st = await ollama.status();
    if (!st.online) {
      emit({ type: "delta", text: `Non riesco a raggiungere Ollama, ${s}. Verifica che Ollama sia avviato.` });
      return;
    }
    const model = process.env.JARVIS_OLLAMA_MODEL || db.settings.ollamaModel || st.models[0];
    if (!model) {
      emit({ type: "delta", text: `Non trovo modelli installati in Ollama, ${s}. Scarica prima un modello.` });
      return;
    }
    let messages = [{ role: "system", content: instr }, ...past, { role: "user", content: message }];
    let brain = { via: `ollama/${model}`, provider: "OLLAMA LOCALE", model };
    const switched = !!lastBrain && lastBrain.via !== brain.via;
    emit({ type: "brain", ...brain, switched, hops: 0, from: switched ? lastBrain.provider : "" });
    if (switched || !lastBrain) console.log(`[mente] cervello: ${brain.via}`);
    lastBrain = brain;
    for (let round = 0; round < 4; round++) {
      emit({ type: "waiting", provider: "OLLAMA", model, attempt: 1, of: 1 });
      const out = await ollama.streamChat({ model, messages, tools: TOOLS }, onText, signal);
      if (!out.calls.length) break;
      messages = [
        ...messages,
        {
          role: "assistant",
          content: out.text || "",
          tool_calls: out.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })),
        },
      ];
      for (const c of out.calls) {
        emit({ type: "tool", name: c.name });
        messages.push({ role: "tool", tool_call_id: c.id, content: await runTool(c, emit, { messaggio: message }) });
      }
    }
    stripper.flush();
    await remember(brain);
    return;
  }

  // Ramo 3: OpenAI API
  if (!key("OPENAI_API_KEY")) {
    emit({
      type: "delta",
      text: `Per ragionare con OpenAI mi serve la chiave, ${s}. Apri la configurazione e inseriscila, oppure scegli il cervello gratuito.`,
    });
    return;
  }
  const model = await pickModel();
  let input = [...past, { role: "user", content: message }];
  for (let round = 0; round < 4; round++) {
    emit({ type: "waiting", provider: "OPENAI", model, attempt: 1, of: 1 });
    const items = await streamOnce({ model, instructions: instr, input, tools: TOOLS, parallel_tool_calls: true }, onText, signal);
    const calls = items.filter((x) => x.type === "function_call");
    if (!calls.length) break;
    const outputs = [];
    for (const c of calls) {
      emit({ type: "tool", name: c.name });
      outputs.push({ type: "function_call_output", call_id: c.call_id, output: await runTool(c, emit, { messaggio: message }) });
    }
    input = [...input, ...items, ...outputs];
  }
  stripper.flush();
  await remember({ via: `openai/${model}` });
}

// ============================================================================
// 7. SINTESI VOCALE (TTS: VOICESTUDIO / ELEVENLABS / EDGE-TTS GRATUITA)
// ============================================================================

const EL_VOICE = () => key("ELEVENLABS_VOICE_ID") || "onwK4e9ZLuTAKqWW03F9";
const EL_MODEL = (q) => (q === "high" ? "eleven_multilingual_v2" : "eleven_flash_v2_5");
let elevenDown = 0, elevenActive = 0;
const elevenQueue = [];
async function elevenSlot(fast) {
  if (elevenActive < 2) return void elevenActive++;
  await new Promise((r) => (fast ? elevenQueue.unshift(r) : elevenQueue.push(r)));
  elevenActive++;
}
let vsActive = 0;
const vsQueue = [];
async function vsSlot() {
  if (vsActive < 1) {
    vsActive++;
    return;
  }
  await new Promise((resolve) => vsQueue.push(resolve));
  vsActive++;
}
function vsRelease() {
  vsActive--;
  vsQueue.shift()?.();
}

async function voiceStudioTTS(text) {
  await vsSlot();
  try {
    const apiKey = key("OMNIVOICE_API_KEY") || key("VOICESTUDIO_API_KEY");
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    for (let attempt = 0; attempt < 5; attempt++) {
      const vsVoice = currentVoiceStudioVoice();
      const r = await fetch(`${VOICESTUDIO_URL}/v1/audio/speech`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: VOICESTUDIO_MODEL,
          input: text,
          voice: vsVoice,
          response_format: "mp3",
          language: "it",
        }),
        signal: AbortSignal.timeout(120000),
      });

      if (r.status === 429) {
        await new Promise((ok) => setTimeout(ok, 2500));
        continue;
      }

      if (!r.ok) {
        const detail = (await r.text()).slice(0, 300);
        throw new Error(`HTTP ${r.status}: ${detail}`);
      }

      return Buffer.from(await r.arrayBuffer());
    }

    throw new Error("VoiceStudio GPU rimasta satura dopo più tentativi");
  } finally {
    vsRelease();
  }
}

function elevenRelease() {
  elevenActive--;
  elevenQueue.shift()?.();
}
async function elevenTTS(text, quality, apiKey = key("ELEVENLABS_API_KEY")) {
  await elevenSlot(quality !== "high");
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${EL_VOICE()}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          model_id: EL_MODEL(quality),
          language_code: "it",
          voice_settings: { stability: 0.5, similarity_boost: 0.85, style: 0.12, use_speaker_boost: true },
        }),
        signal: AbortSignal.timeout(20000),
      }).catch(() => null);
      if (r?.status === 429) {
        await new Promise((ok) => setTimeout(ok, 800 * (attempt + 1)));
        continue;
      }
      if (r?.ok) return Buffer.from(await r.arrayBuffer());
      const detail = r ? (await r.text()).slice(0, 200) : "rete";
      throw Object.assign(new Error(`ElevenLabs ${r?.status || ""} ${detail}`), { status: r?.status });
    }
    throw new Error("ElevenLabs occupato");
  } finally {
    elevenRelease();
  }
}

// Il servizio vocale gratuito (Microsoft) rifiuta o rallenta quando riceve troppe richieste
// insieme: le frasi di una risposta partivano tutte in parallelo. Ora al massimo 2 alla volta,
// in ordine di arrivo, così la prima frase non resta indietro e i rifiuti diminuiscono.
const FREE_TTS_PARALLELE = 2;
let freeTtsAttive = 0;
const freeTtsCoda = [];
function freeTtsSlot() {
  if (freeTtsAttive < FREE_TTS_PARALLELE) {
    freeTtsAttive++;
    return Promise.resolve();
  }
  return new Promise((ok) => freeTtsCoda.push(ok));
}
function freeTtsLibera() {
  const prossimo = freeTtsCoda.shift();
  if (prossimo) prossimo(); // il posto passa direttamente al successivo
  else freeTtsAttive--;
}

async function freeTTS(text) {
  const s = db.settings;
  const cfg = { voice: s.ttsVoice, rate: s.ttsRate, pitch: s.ttsPitch };
  await freeTtsSlot();
  try {
    let ultimo;
    for (let tentativo = 0; tentativo < 2; tentativo++) {
      try {
        const r = await fetch(`${VOICE_URL}/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, voice: cfg.voice, rate: cfg.rate, pitch: cfg.pitch }),
          signal: AbortSignal.timeout(20000),
        });
        if (!r.ok) throw new Error(`voce neurale non disponibile (${r.status})`);
        return Buffer.from(await r.arrayBuffer());
      } catch (e) {
        ultimo = e;
      }
    }
    throw ultimo;
  } finally {
    freeTtsLibera();
  }
}

// Voce locale attiva? Con `--veloce` (npm run start:veloce) o JARVIS_VOICE=locale.
const VOCE_LOCALE = () =>
  process.argv.includes("--veloce") || ["locale", "mac"].includes(process.env.JARVIS_VOICE) || ["locale", "mac"].includes(secrets.VOICE_ENGINE);

// ---------------------------------------------------------------------------
// Telefono e rubrica
// ---------------------------------------------------------------------------
// Il collegamento si sceglie da solo (Mac → iPhone, Linux → Bluetooth/oFono). Per forzarlo:
// JARVIS_PHONE=mac|ofono|simulato|nessuno (o PHONE_BACKEND in data/secrets.json).
let telefonoObj = null;
const telefono = () => (telefonoObj ??= creaTelefono(creaBackend(process.env.JARVIS_PHONE || secrets.PHONE_BACKEND || "auto")));

// La rubrica sta sul computer: file .vcf in data/ (esportato dall'iPhone/iCloud/Google) e,
// su Mac, l'app Contatti. Non viene mai mandata a nessuna AI.
let contattiVcf = { t: 0, lista: [] };
let contattiMac = [];
// Alexa: configurazione (data/alexa.json) e collegamento con Home Assistant
async function configAlexa() {
  try {
    return { ...leggiConfigurazioneAlexa(await readFile(join(dataDir, "alexa.json"), "utf8")), presente: true };
  } catch {
    return { ...leggiConfigurazioneAlexa('{"comandi":[]}'), errori: [], presente: false };
  }
}
let _ha = null;
function clienteHA() {
  const url = key("HA_URL");
  if (!url) return null;
  if (!_ha || _ha.url !== url) {
    _ha = { url, c: creaClienteHA({ url, token: key("HA_TOKEN"), refreshToken: key("HA_REFRESH_TOKEN"), clientId: key("HA_CLIENT_ID") }) };
  }
  return _ha.c;
}
async function contatti() {
  if (Date.now() - contattiVcf.t > 30_000) {
    const file = [join(dataDir, "contatti.vcf")];
    try {
      for (const f of await readdir(join(dataDir, "contatti"))) if (/\.vcf$/i.test(f)) file.push(join(dataDir, "contatti", f));
    } catch {}
    const liste = [];
    for (const f of file) {
      try {
        liste.push(leggiVcf(await readFile(f, "utf8"), db.settings.phoneCountry || "+39"));
      } catch {}
    }
    contattiVcf = { t: Date.now(), lista: unisciContatti(...liste) };
  }
  return unisciContatti(contattiVcf.lista, contattiMac);
}
async function aggiornaContattiMac() {
  try {
    contattiMac = await leggiContattiMac({ normalizza: (n) => normalizzaNumero(n, db.settings.phoneCountry || "+39") });
    console.log(`[telefono] contatti del Mac letti: ${contattiMac.length}`);
  } catch (e) {
    console.warn(`[telefono] contatti del Mac non letti (${e.message}). Si usa solo data/contatti.vcf`);
  }
}

const ricercheYoutube = new Map(); // ricerca → { t, results }: 10 minuti di memoria
const ttsCache = new Map();
function tts(text, quality = "fast") {
  const useStudio = process.env.JARVIS_VOICE === "voicestudio" || secrets.VOICE_ENGINE === "voicestudio";
  // Voce locale: istantanea e senza internet (opzione `npm run start:veloce`).
  const useMac = !useStudio && VOCE_LOCALE();
  const useEleven = !useStudio && !useMac && key("ELEVENLABS_API_KEY") && Date.now() > elevenDown;

  const tag = useMac
    ? `locale|${process.env.JARVIS_LOCAL_ENGINE || "auto"}|${process.env.JARVIS_MAC_VOICE || ""}|${process.env.JARVIS_MAC_RATE || ""}`
    : useStudio
    ? `vs|${VOICESTUDIO_URL}|${VOICESTUDIO_MODEL}|${currentVoiceStudioVoice()}`
    : useEleven
    ? `el|${EL_VOICE()}|${EL_MODEL(quality)}`
    : `edge|${db.settings.ttsVoice}|${db.settings.ttsRate}|${db.settings.ttsPitch}`;

  const id = createHash("sha1").update(`${tag}|${text}`).digest("hex");
  if (ttsCache.has(id)) return ttsCache.get(id);
  const file = join(ttsDir, `${id}.mp3`);
  const p = readFile(file).catch(async () => {
    let audio;
    const t0 = Date.now();
    if (useMac) {
      audio = await localeTTS(text).catch((e) => {
        console.warn(`[voce] voce locale non disponibile (${e.message}) -> voce gratuita`);
        return freeTTS(text);
      });
    } else if (useStudio) {
      try {
        audio = await voiceStudioTTS(text);
      } catch (e) {
        console.warn(`[voce] VoiceStudio non disponibile (${e.message}) -> fallback`);
        audio =
          key("ELEVENLABS_API_KEY") && Date.now() > elevenDown
            ? await elevenTTS(text, quality).catch(() => freeTTS(text))
            : await freeTTS(text);
      }
    } else if (useEleven) {
      try {
        audio = await elevenTTS(text, quality);
      } catch (e) {
        console.warn(`[voce] ${e.message} -> uso la voce gratuita`);
        if ([401, 402].includes(e.status) || /quota|credit/i.test(e.message)) elevenDown = Date.now() + 10 * 60_000;
        audio = await freeTTS(text);
      }
    } else {
      audio = await freeTTS(text);
    }
    // Tempo di sintesi di ogni frase (solo quelle non già in cache): serve a capire dove si perde tempo.
    console.log(`[voce] ${useMac ? "locale" : useStudio ? "voicestudio" : useEleven ? "elevenlabs" : "gratuita"} ${Date.now() - t0} ms · "${text.slice(0, 40)}"`);
    await mkdir(ttsDir, { recursive: true }).then(() => scriviFileSicuro(file, audio)).catch(() => {});
    return audio;
  });
  ttsCache.set(id, p);
  p.catch(() => ttsCache.delete(id));
  if (ttsCache.size > 300) ttsCache.delete(ttsCache.keys().next().value);
  return p;
}

async function warmBriefing(attempt = 0) {
  // Con la voce locale ogni frase è pronta in un istante: non serve preparare nulla in anticipo.
  if (VOCE_LOCALE() && (await motoreLocale())) return;
  if (process.env.JARVIS_VOICE === "voicestudio" || secrets.VOICE_ENGINE === "voicestudio") return;
  try {
    const lines = (await briefing()).lines;
    for (const l of lines) {
      await tts(l.text, "high");
    }
  } catch {
    if (attempt < 20) setTimeout(() => warmBriefing(attempt + 1), 1500);
  }
}

// ============================================================================
// 8. CONFIGURAZIONE CHIAVI, MODELLI E SETUP
// ============================================================================

const mask = (v) => (v ? `${v.slice(0, 5)}…${v.slice(-4)}` : "");

async function voiceStudioOnline() {
  try {
    const r = await fetch(`${VOICESTUDIO_URL}/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function setupStatus() {
  const cal = key("CALENDAR_ICS_URL") ? await loadCalendar(key("CALENDAR_ICS_URL")) : null;
  const ollamaStatus = await ollama.status();
  const voiceEngine =
    process.env.JARVIS_VOICE === "voicestudio" || secrets.VOICE_ENGINE === "voicestudio"
      ? "voicestudio"
      : key("ELEVENLABS_API_KEY")
      ? "eleven"
      : "free";

  const freeStatus = await free.status(secrets);
  return {
    links: linkServizi(process.env, secrets, process.env.FREELLM_DASHBOARD || secrets.FREELLM_DASHBOARD || freeStatus.online ? freeStatus.dashboard : ""),
    openai: !!key("OPENAI_API_KEY"),
    openaiMasked: mask(key("OPENAI_API_KEY")),
    elevenlabs: !!key("ELEVENLABS_API_KEY"),
    elevenlabsMasked: mask(key("ELEVENLABS_API_KEY")),
    voiceEngine,
    voiceStudioOnline: await voiceStudioOnline(),
    voiceStudioVoice: currentVoiceStudioVoice(),
    calendar: !!key("CALENDAR_ICS_URL"),
    calendarEvents: cal?.events.length || 0,
    calendarError: cal?.error || null,
    model: chosenModel,
    brain: brainMode(),
    free: freeStatus,
    lastBrain,
    ollama: ollamaStatus,
    ollamaModel: db.settings.ollamaModel || ollamaStatus.models[0] || "",
  };
}

/**
 * Salva la configurazione ricevuta da POST /api/setup.
 *
 * Principio: PRIMA si verifica, POI si salva. Ogni gruppo (cervello, voce,
 * calendario) raccoglie le sue modifiche e le scrive nei segreti solo se la sua
 * verifica è andata bene. Così un valore sbagliato non finisce mai in
 * data/secrets.json (dove avrebbe la precedenza su quello giusto), e un
 * salvataggio parziale non cancella ciò che non è stato toccato.
 *
 * @param {object} b - Corpo della richiesta (scelte dell'utente).
 * @returns {Promise<{ ok: boolean, errors: object, status: object, briefing: object }>}
 */
async function applySetup(b) {
  const errors = {};
  const cervello = { set: {}, remove: [] };
  const voce = { set: {}, remove: [] };
  const calendario = { set: {}, remove: [] };

  // ---- 1. Cervello AI -------------------------------------------------------
  const scelta = ["free", "openai", "ollama"].includes(b.brain) ? b.brain : null;
  if (scelta) cervello.set.BRAIN = scelta;
  let nuovaChiaveOpenai = false;
  let modelloOllama = "";

  if (scelta === "free") {
    const chiave = typeof b.freeKey === "string" ? b.freeKey.trim() : "";
    const indirizzo = typeof b.freeUrl === "string" ? b.freeUrl.trim() : "";
    if (indirizzo && !urlValido(indirizzo)) {
      errors.free = "L'indirizzo di FreeLLMAPI non è valido: deve iniziare con http:// o https://.";
    } else {
      // Si prova con i valori nuovi SENZA salvarli: li si salva solo se funzionano.
      const prova = { ...secrets };
      if (chiave) prova.FREELLM_API_KEY = chiave;
      if (indirizzo) prova.FREELLM_URL = indirizzo;
      const st = await free.status(prova);
      if (!st.online) errors.free = "FreeLLMAPI non risponde: è acceso? Cerca la sua icona vicino all'orologio.";
      else if (!st.keyOk) errors.free = "Chiave di FreeLLMAPI non valida: copiala di nuovo dall'icona (Copy Key).";
      else if (!st.ready) errors.free = "FreeLLMAPI è acceso ma non ha ancora nessuna AI pronta: aggiungi almeno una chiave gratuita.";
      else {
        if (chiave) cervello.set.FREELLM_API_KEY = chiave;
        if (indirizzo) cervello.set.FREELLM_URL = indirizzo;
      }
    }
  }

  const chiaveOpenai = typeof b.openaiKey === "string" ? b.openaiKey.trim() : "";
  if (scelta !== "free" && chiaveOpenai) {
    const r = await fetch(`${OPENAI_URL}/models`, {
      headers: { Authorization: `Bearer ${chiaveOpenai}` },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (r?.ok) {
      cervello.set.OPENAI_API_KEY = chiaveOpenai;
      nuovaChiaveOpenai = true;
    } else {
      errors.openai = r?.status === 401 ? "Chiave non valida." : "Non riesco a verificare la chiave (controlla la connessione).";
    }
  }
  if (scelta === "openai" && !errors.openai && !chiaveOpenai && !key("OPENAI_API_KEY")) {
    errors.openai = "Per usare OpenAI serve la chiave: incollala nel campo qui sopra.";
  }

  if (scelta === "ollama") {
    const st = await ollama.status();
    if (!st.online) {
      errors.ollama = "Ollama non risponde. Verifica che sia avviato.";
    } else if (!st.models.length) {
      errors.ollama = "Ollama è attivo ma non ha modelli installati. Esegui `ollama pull <modello>`.";
    } else {
      const model = String(b.ollamaModel || "").trim();
      if (model && !st.models.includes(model)) errors.ollama = "Il modello selezionato non è installato in Ollama.";
      else modelloOllama = model || st.models[0];
    }
  }

  if (!errors.free && !errors.openai && !errors.ollama) {
    applicaModifiche(secrets, cervello);
    if (nuovaChiaveOpenai) {
      chosenModel = null;
      reasoningEffort = undefined;
    }
    if (modelloOllama) {
      db.settings.ollamaModel = modelloOllama;
      await saveData();
    }
  }

  // ---- 2. Voce (se la richiesta non ne parla, resta com'è) -------------------
  const motore = motoreVoce(b);
  let nuovaChiaveEleven = false;

  if (motore === "voicestudio") {
    if (!(await voiceStudioOnline())) {
      errors.voicestudio = "VoiceStudio non risponde su http://127.0.0.1:3900. Avvialo prima di attivare.";
    } else {
      const nome = typeof b.voiceStudioVoice === "string" && b.voiceStudioVoice.trim() ? b.voiceStudioVoice.trim() : "default";
      voce.set.VOICE_ENGINE = "voicestudio";
      voce.set.VOICESTUDIO_VOICE = nome;
    }
  } else if (motore === "eleven") {
    voce.remove = ["VOICE_ENGINE", "VOICESTUDIO_VOICE"];
    const rawElKey = b.elevenlabsKey ?? b.elevenKey;
    if (typeof rawElKey === "string" && rawElKey.trim()) {
      const k = rawElKey.trim();
      try {
        await elevenTTS("Ok.", "fast", k); // prova reale: si salva solo se funziona
        voce.set.ELEVENLABS_API_KEY = k;
        nuovaChiaveEleven = true;
      } catch (e) {
        errors.elevenlabs = e.status === 401 ? "Chiave non valida." : `ElevenLabs non risponde: ${e.message.slice(0, 120)}`;
      }
    }
  } else if (motore === "free") {
    voce.remove = ["VOICE_ENGINE", "VOICESTUDIO_VOICE", "ELEVENLABS_API_KEY"];
  }

  if (motore && !errors.voicestudio && !errors.elevenlabs) {
    applicaModifiche(secrets, voce);
    if (nuovaChiaveEleven) elevenDown = 0;
    if (motore !== "eleven" || nuovaChiaveEleven) ttsCache.clear();
  }

  // ---- 3. Calendario (un campo vuoto NON lo cancella: serve "calendarUnlink") ----
  const cal = azioneCalendario(b);
  if (cal.tipo === "scollega") {
    calendario.remove.push("CALENDAR_ICS_URL");
  } else if (cal.tipo === "collega") {
    if (!urlValido(cal.url, ["http:", "https:", "webcal:"])) {
      errors.calendar = "Link non valido: deve iniziare con https:// o webcal://.";
    } else {
      const caricato = await loadCalendar(cal.url, { maxAgeMs: 0 });
      if (caricato.error) errors.calendar = `Link non valido: ${caricato.error}`;
      else calendario.set.CALENDAR_ICS_URL = cal.url;
    }
  }
  if (!errors.calendar) applicaModifiche(secrets, calendario);

  await saveSecrets();
  if (!Object.keys(errors).length) warmBriefing();
  return { ok: !Object.keys(errors).length, errors, status: await setupStatus(), briefing: await briefing() };
}

// ============================================================================
// 9. SERVER HTTP, ROTTE API E FILE STATICI
// ============================================================================

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function rawBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

async function json(req) {
  const s = (await rawBody(req)).toString("utf8");
  return s ? JSON.parse(s) : {};
}

// ============================================================================
// AGENTI: Jarvis coordina una squadra (lib/agenti.mjs). Girano qui nel server, non nel browser.
// ============================================================================
let modelliAgenti = { t: 0, lista: [] };
async function ragionaAgente({ brain, system, user, sessione, signal, segnala }) {
  let testo = "";
  const onText = (t) => { testo += t; };
  const mode = brainMode();
  if (mode === "free") {
    const where = await free.locate(secrets);
    if (!where.key) throw new Error("il cervello gratuito non è collegato");
    const messages = [{ role: "system", content: system }, { role: "user", content: user }];
    const scelti = [...new Set([brain?.model || "auto:fast", "auto:fast"])]; // se l'AI fissata è piena si ripiega su una qualsiasi
    let ultimo;
    for (const model of scelti) {
      testo = "";
      try {
        await free.streamChat({ ...where, model, messages, tools: [], session: sessione }, onText, () => {}, signal);
        if (testo.trim()) return testo;
      } catch (e) {
        ultimo = e;
        if (signal?.aborted) throw e;
        if (eQuota(e) && model !== "auto:fast") segnala?.({ tipo: "esaurita", model }); // l'AI fissata è senza crediti: si passerà a un'altra
      }
    }
    throw ultimo || new Error("risposta vuota");
  }
  if (mode === "ollama") {
    const st = await ollama.status();
    const model = process.env.JARVIS_OLLAMA_MODEL || db.settings.ollamaModel || st.models?.[0];
    if (!st.online || !model) throw new Error("Ollama non raggiungibile");
    await ollama.streamChat({ model, messages: [{ role: "system", content: system }, { role: "user", content: user }] }, onText, signal);
    return testo;
  }
  if (!key("OPENAI_API_KEY")) throw new Error("manca la chiave OpenAI");
  const model = await pickModel();
  await streamOnce({ model, instructions: system, input: [{ role: "user", content: user }] }, onText, signal);
  return testo;
}
const agenti = creaGestoreAgenti({
  ragiona: ragionaAgente,
  carica: async () => (await leggiJsonSicuro(agentiFile, null, { etichetta: "data/agenti.json" })).valore,
  salva: (stato) => scriviJsonSicuro(agentiFile, stato),
  modelli: async () => {
    if (brainMode() !== "free") return [];
    if (Date.now() - modelliAgenti.t > 60_000) modelliAgenti = { t: Date.now(), lista: await free.modelliPronti(secrets) };
    return modelliAgenti.lista;
  },
  limiti: Number(process.env.JARVIS_AGENTI_MAX) > 0 ? { maxAgenti: Math.min(Number(process.env.JARVIS_AGENTI_MAX), 16) } : {},
});

// Inizializzazione dati, memoria e controllo rete all'avvio
await loadData();
await agenti.avvia(); // riprende i compiti rimasti a metà
await memory.init(db.memories);
await checkInternetAndFallback({ force: true });
setTimeout(warmBriefing, 800);
// Rubrica del Mac: si legge una volta all'avvio e poi ogni 10 minuti (può richiedere qualche secondo).
if (telefono().backend.nome === "mac") {
  setTimeout(aggiornaContattiMac, 1500);
  setInterval(aggiornaContattiMac, 10 * 60_000);
}
setTimeout(() => brainMode() === "openai" && key("OPENAI_API_KEY") && pickModel(), 1200);
// Controlla la connessione Internet ogni 60 secondi anche lato server
setInterval(() => {
  checkInternetAndFallback({ force: true }).catch(() => {});
}, 60_000);

createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://localhost");
    const p = u.pathname;

    // Stato iniziale per il client
    if (p === "/api/bootstrap") {
      const [b, setup] = await Promise.all([briefing(), setupStatus()]);
      return send(res, 200, {
        settings: { addressAs: db.settings.addressAs, idleSeconds: db.settings.idleSeconds },
        setup,
        briefing: b,
        memories: (await memory.forPrompt()).facts.slice(-5).reverse().map((text) => ({ text })),
      });
    }

    // Stato connessione Internet e fallback Ollama
    if (p === "/api/net/health" && req.method === "GET") {
      const force = u.searchParams.get("force") === "1";
      const net = await checkInternetAndFallback({ force });
      const ol = await ollama.status();
      return send(res, 200, {
        online: net.online,
        fallbackOllama: net.overrideBrain === "ollama",
        activeBrain: brainMode(),
        configuredBrain: process.env.JARVIS_BRAIN || secrets.BRAIN || (key("OPENAI_API_KEY") ? "openai" : "free"),
        ollamaOnline: !!ol.online,
        ollamaModels: ol.models || [],
      });
    }

    // Lettura/salvataggio persistente delle finestre su data/windows.json
    if (p === "/api/windows" && req.method === "GET") {
      return send(res, 200, { windows: await loadSavedWindows() });
    }
    if (p === "/api/windows" && req.method === "POST") {
      const b = await json(req);
      const saved = await saveWindows(b.windows);
      return send(res, 200, { ok: true, windows: saved });
    }

    if (p === "/api/setup" && req.method === "GET") return send(res, 200, await setupStatus());
    if (p === "/api/setup" && req.method === "POST") return send(res, 200, await applySetup(await json(req)));
    if (p === "/api/briefing") return send(res, 200, await briefing());
    if (p === "/api/agenda") return send(res, 200, await todayAgenda());

    // Ricerca video YouTube: restituisce fino a 6 candidati, il primo è il più adatto.
    if (p === "/api/youtube/search" && req.method === "GET") {
      const q = (u.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 120);
      if (!q) return send(res, 400, { error: "richiesta vuota" });
      const chiave = q.toLowerCase();
      const dallaCache = ricercheYoutube.get(chiave);
      if (dallaCache && Date.now() - dallaCache.t < 10 * 60_000) return send(res, 200, { results: dallaCache.results });
      try {
        const results = await cercaVideo(q, { apiKey: key("YOUTUBE_API_KEY") });
        if (results.length) {
          ricercheYoutube.set(chiave, { t: Date.now(), results });
          if (ricercheYoutube.size > 100) ricercheYoutube.delete(ricercheYoutube.keys().next().value);
        }
        console.log(`[youtube] «${q}» → ${results.length} risultati${results[0] ? ` · ${results[0].title}` : ""}`);
        return send(res, 200, { results });
      } catch (e) {
        console.warn(`[youtube] ricerca non riuscita: ${e.message}`);
        return send(res, 502, { error: "YouTube non raggiungibile" });
      }
    }

    // Agenti: stato per la finestra AGENTI e per le domande da fare all'utente
    if (p === "/api/agenti" && req.method === "GET") return send(res, 200, agenti.stato());
    if (p === "/api/agenti/modelli" && req.method === "GET") return send(res, 200, { modelli: await free.modelliPronti(secrets) });
    if (p === "/api/agenti/missione" && req.method === "POST") {
      const b = await json(req);
      try { return send(res, 200, await agenti.creaMissione({ obiettivo: b.obiettivo, n: b.n })); }
      catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === "/api/agenti/agente" && req.method === "POST") {
      const b = await json(req);
      try { return send(res, 200, await agenti.creaAgente({ nome: b.nome, ruolo: b.ruolo, compito: b.compito, modello: b.modello })); }
      catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === "/api/agenti/azione" && req.method === "POST") {
      const b = await json(req);
      const az = String(b.azione || "");
      let esito = null;
      if (az === "ferma") esito = agenti.ferma(b.agente);
      else if (az === "riprendi") esito = agenti.riprendi(b.agente);
      else if (az === "elimina") esito = agenti.elimina(b.agente);
      else if (az === "fermaTutti") esito = agenti.fermaTutti().length;
      else if (az === "eliminaTutti") esito = agenti.eliminaTutti();
      else if (az === "annulla") esito = agenti.annullaMissione(b.missione);
      else return send(res, 400, { error: "azione sconosciuta" });
      if (esito === null) return send(res, 404, { error: "agente non trovato" });
      return send(res, 200, { ok: true, esito });
    }
    if (p === "/api/agenti/risposta" && req.method === "POST") {
      const b = await json(req);
      try { return send(res, 200, { ok: true, agente: agenti.rispondi(String(b.domanda || ""), b.testo) }); }
      catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === "/api/agenti/letti" && req.method === "POST") {
      const b = await json(req);
      agenti.segnaLetti(Array.isArray(b.ids) ? b.ids.map(String).slice(0, 100) : []);
      return send(res, 200, { ok: true });
    }

    // Alexa: le frasi che Jarvis può girare ad Alexa (data/alexa.json, riletto a ogni richiesta: è piccolo)
    if (p === "/api/alexa" && req.method === "GET") {
      const c = await configAlexa();
      return send(res, 200, { ...c, homeassistant: !!key("HA_URL") });
    }
    // Alexa: Home Assistant è collegato? quali altoparlanti vede?
    if (p === "/api/alexa/stato" && req.method === "GET") {
      const ha = clienteHA();
      if (!ha) return send(res, 200, { collegato: false, motivo: "Home Assistant non è collegato a Jarvis (HA_URL mancante in data/secrets.json)." });
      try {
        await ha.stato();
        const altoparlanti = await ha.altoparlanti();
        const c = await configAlexa();
        return send(res, 200, { collegato: true, altoparlanti, scelto: c.echo || key("HA_ALEXA_ENTITY") || (altoparlanti.length === 1 ? altoparlanti[0].entity : "") });
      } catch (e) {
        return send(res, 200, { collegato: false, motivo: e.message });
      }
    }
    // Alexa: manda un comando. SOLO frasi dell'elenco (data/alexa.json), salvo "libero": true.
    if (p === "/api/alexa/esegui" && req.method === "POST") {
      const b = await json(req);
      const comando = String(b.comando || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
      const c = await configAlexa();
      if (!comando) return send(res, 400, { error: "comando vuoto" });
      if (!c.libero && !c.comandi.some((x) => x.alexa === comando)) return send(res, 403, { error: "frase non presente nell'elenco per Alexa" });
      if (c.metodo === "voce") return send(res, 200, { via: "voce" });
      const ha = clienteHA();
      if (!ha) return send(res, 200, { via: "errore", errore: "Home Assistant non è collegato." });
      try {
        let entity = c.echo || key("HA_ALEXA_ENTITY");
        if (!entity) {
          const lista = await ha.altoparlanti();
          if (lista.length !== 1) return send(res, 200, { via: "errore", errore: lista.length ? `Ho trovato ${lista.length} altoparlanti: scrivi "echo" in data/alexa.json (${lista.map((a) => a.entity).slice(0, 4).join(", ")}).` : "Home Assistant non vede nessun Echo: collega Alexa Media Player." });
          entity = lista[0].entity;
        }
        await ha.comandoAlexa(entity, comando);
        console.log(`[alexa] → ${entity}: ${comando}`);
        return send(res, 200, { via: "homeassistant", entity });
      } catch (e) {
        return send(res, 200, { via: "errore", errore: e.message });
      }
    }
    // Telefono: cerca un contatto per nome (esito: nessuno / sicuro / conferma / scelta)
    if (p === "/api/telefono/cerca" && req.method === "GET") {
      const t = telefono();
      const disp = await t.disponibile();
      const rubrica = await contatti();
      const r = cercaContatto(rubrica, (u.searchParams.get("q") || "").slice(0, 80));
      return send(res, 200, { disponibile: disp.ok, motivo: disp.motivo || "", backend: t.backend.nome, contatti: rubrica.length, ...r });
    }
    // Telefono: avvia la chiamata. Si può chiamare SOLO un numero che sta in rubrica.
    if (p === "/api/telefono/chiama" && req.method === "POST") {
      const b = await json(req);
      const numero = normalizzaNumero(String(b.numero || ""), db.settings.phoneCountry || "+39");
      if (!numero || !numeroInRubrica(await contatti(), numero)) return send(res, 400, { error: "numero non presente in rubrica" });
      try {
        const stato = await telefono().chiama(String(b.nome || "").slice(0, 80), numero);
        console.log(`[telefono] chiamata avviata (${stato.backend}) → ${stato.nome}`);
        return send(res, 200, stato);
      } catch (e) {
        console.warn(`[telefono] chiamata non riuscita: ${e.message}`);
        return send(res, 502, { error: e.message });
      }
    }
    if (p === "/api/telefono/stato" && req.method === "GET") return send(res, 200, await telefono().stato());
    if (p === "/api/telefono/termina" && req.method === "POST") {
      const s = await telefono().termina();
      console.log(`[telefono] chiamata terminata${s.errore ? ` (${s.errore})` : ""}`);
      return send(res, 200, s);
    }

    // Endpoint sintesi vocale MP3
    if (p === "/api/tts" && req.method === "POST") {
      const { text, quality } = await json(req);
      if (!text?.trim()) return send(res, 400, { error: "testo vuoto" });
      try {
        const audio = await tts(text.trim().slice(0, 1200), quality === "high" ? "high" : "fast");
        res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": audio.length, "Cache-Control": "no-store" });
        return res.end(audio);
      } catch (e) {
        return send(res, 503, { error: e.message });
      }
    }

    // Stato servizio vocale locale
    if (p === "/api/voice/health") {
      try {
        const r = await fetch(`${VOICE_URL}/health`, { signal: AbortSignal.timeout(1500) });
        return send(res, 200, { ...(await r.json()), elevenlabs: !!key("ELEVENLABS_API_KEY") });
      } catch {
        return send(res, 200, { ok: false, tts: false, whisper: false, elevenlabs: !!key("ELEVENLABS_API_KEY") });
      }
    }

    // Trascrizione vocale Whisper
    if (p === "/api/stt" && req.method === "POST") {
      const body = await rawBody(req);
      try {
        const r = await fetch(`${VOICE_URL}/transcribe`, {
          method: "POST",
          body,
          headers: { "Content-Type": req.headers["content-type"] || "audio/webm" },
        });
        return send(res, r.status, await r.json());
      } catch {
        return send(res, 503, { error: "servizio vocale offline" });
      }
    }

    // Streaming SSE token per token verso il client
    if (p === "/api/chat/stream" && req.method === "POST") {
      const b = await json(req);
      const abort = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) abort.abort();
      });
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
      });
      const emit = (o) => !res.writableEnded && res.write(`data: ${JSON.stringify(o)}\n\n`);
      let spoke = false;
      try {
        await think(
          String(b.message || ""),
          b.history,
          (o) => {
            if (o.type === "delta") spoke = true;
            emit(o);
          },
          abort.signal
        );
      } catch (e) {
        if (!abort.signal.aborted) {
          console.warn(`[mente] ${e.message}`);
          const s = db.settings.addressAs;
          const msg = e.slow
            ? `Le intelligenze gratuite stanno rispondendo molto lentamente in questo momento, ${s}. Riprova tra poco: con una chiave gratuita di Groq o Google vado molto più veloce.`
            : e.free
            ? e.status === 401 || e.status === 403
              ? `FreeLLMAPI non riconosce più la chiave, ${s}. Ricollegalo dalla configurazione.`
              : `In questo momento tutte le intelligenze gratuite che ho a disposizione sono occupate o hanno finito i limiti, ${s}. Riprova tra un minuto, oppure aggiungi un altro servizio gratuito.`
            : e.cause?.code === "ECONNREFUSED" && brainMode() === "free"
            ? `Il mio cervello gratuito è spento, ${s}. Avvia FreeLLMAPI e riprova.`
            : e.status === 401
            ? `La chiave OpenAI non è più valida, ${s}. Aggiornala dalla configurazione.`
            : e.status === 429
            ? `Il mio account OpenAI ha esaurito il credito o è sovraccarico, ${s}. Controlla la fatturazione e riprova.`
            : `La connessione con la mia mente si è interrotta, ${s}. Riprova tra un istante.`;
          if (!spoke) emit({ type: "delta", text: msg });
        }
      }
      emit({ type: "done" });
      return res.end();
    }

    if (p.startsWith("/api/")) return send(res, 404, { error: "Endpoint non trovato" });

    // Serve i file statici consentiti (incluso node_modules/three per --lan)
    const wanted = p === "/" ? "index.html" : decodeURIComponent(p.slice(1));
    const file = normalize(join(root, wanted));
    const rel = file.slice(normalize(root).length).split(sep).join("/");
    const allowed = /^(index\.html|[a-z]+\.js|styles\.css|assets\/[\w./-]+|music\/[^/]+\.mp3|node_modules\/three\/(build|examples)\/[\w./-]+\.js)$/i;
    if (!file.startsWith(normalize(root)) || rel.includes("..") || !allowed.test(rel)) {
      return send(res, 403, { error: "Vietato" });
    }
    const content = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(content);
  } catch (e) {
    if (!res.headersSent) send(res, e.code === "ENOENT" ? 404 : 500, { error: e.message });
    else res.end();
  }
})
  .on("error", (e) => {
    if (e.code === "EADDRINUSE") {
      console.error(`\nLa porta ${PORT} è già occupata: probabilmente JARVIS è già acceso. Aprilo su http://localhost:${PORT}\n`);
    } else {
      console.error(e);
    }
    process.exit(1);
  })
  .listen(PORT, HOST, () => {
    console.log(`\n  J.A.R.V.I.S. online  →  http://localhost:${PORT}\n`);
    if (HOST === "0.0.0.0") {
      for (const list of Object.values(networkInterfaces())) {
        for (const a of list || []) {
          if (a.family === "IPv4" && !a.internal) console.log(`  dalla rete di casa  →  http://${a.address}:${PORT}`);
        }
      }
    }
    console.log(`  Cervello: ${brainMode().toUpperCase()}  ·  memoria: data/JARVIS-MEMORIA.md\n`);
  });
