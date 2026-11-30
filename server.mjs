// ============================================================================
// server.mjs — Backend locale J.A.R.V.I.S. / Sauron
// ============================================================================

// Importa il server HTTP nativo di Node.js
import { createServer } from "node:http";
// Importa le funzioni asincrone per leggere/scrivere file e creare cartelle
import { readFile, writeFile, mkdir } from "node:fs/promises";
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

// Percorsi principali del progetto e della cartella data/
const root = fileURLToPath(new URL("./", import.meta.url));
const dataDir = join(root, "data");
const dbFile = join(dataDir, "jarvis.json");         // Impostazioni, eventi locali, memorie
const secretsFile = join(dataDir, "secrets.json");   // Chiavi API e preferenze sensibili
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

// Profilo vocale Edge-TTS usato automaticamente quando il tema è "sauron"
const SAURON_VOICE = {
  voice: process.env.SAURON_TTS_VOICE || "it-IT-DiegoNeural",
  rate: process.env.SAURON_TTS_RATE || "-14%",
  pitch: process.env.SAURON_TTS_PITCH || "-18Hz",
};

// ============================================================================
// 1. FILTRO STREAMING PER TAG <think>...</think>
// ============================================================================

/**
 * Crea un filtro a stati che intercetta e scarta in tempo reale i blocchi
 * <think>...</think> e <thinking>...</thinking> emessi dai modelli reasoning
 * (es. DeepSeek-R1, Qwen3, QwQ) anche quando i tag arrivano spezzati su più token.
 * @param {function(string): void} onCleanText - Callback chiamata solo con testo visibile/parlato
 */
function createThinkStripper(onCleanText) {
  let inThink = false; // True mentre stiamo attraversando l'interno di <think>...</think>
  let tagBuf = "";     // Buffer temporaneo per tag parziali a cavallo tra due token

  // Elabora ogni singolo token ricevuto dallo stream LLM
  const push = (chunk) => {
    if (!chunk) return;
    let data = tagBuf + chunk;
    tagBuf = "";
    let out = "";

    while (data.length > 0) {
      if (!inThink) {
        // Cerca il prossimo carattere '<' nel testo
        const lt = data.indexOf("<");
        if (lt === -1) {
          // Nessun '<' presente: tutto il blocco è testo pulito
          out += data;
          break;
        }
        // Emette subito la parte precedente a '<'
        if (lt > 0) {
          out += data.slice(0, lt);
          data = data.slice(lt);
        }
        // Cerca la chiusura '>' del potenziale tag
        const gt = data.indexOf(">");
        if (gt === -1) {
          // Tag non ancora chiuso: se può essere l'inizio di <think> lo trattiene nel buffer
          if (/^<\/?(?:t(?:h(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?)?)?$/i.test(data)) {
            tagBuf = data;
          } else {
            out += data;
          }
          break;
        }
        // Estrae il tag completo <...>
        const tag = data.slice(0, gt + 1);
        if (/^<think(?:ing)?\b[^>]*>$/i.test(tag)) {
          // Entra in modalità "think": scarterà tutto fino a </think>
          inThink = true;
          data = data.slice(gt + 1);
        } else {
          // Tag diverso da <think>: lo lascia passare e continua
          out += tag;
          data = data.slice(gt + 1);
        }
      } else {
        // Siamo dentro <think>: cerca la chiusura </think> o </thinking>
        const closeMatch = data.match(/<\/think(?:ing)?\s*>/i);
        if (closeMatch) {
          // Esce dalla modalità "think" e riprende a emettere ciò che segue
          inThink = false;
          data = data.slice(closeMatch.index + closeMatch[0].length);
        } else {
          // Trattiene solo gli ultimi 12 caratteri nel caso </think> sia spezzato a metà
          if (data.length > 12) data = data.slice(-12);
          tagBuf = data;
          break;
        }
      }
    }

    // Invia al client solo i caratteri puliti fuori dai tag <think>
    if (out) onCleanText(out);
  };

  // Svuota eventuali residui non-think a fine stream
  const flush = () => {
    if (!inThink && tagBuf) onCleanText(tagBuf);
    tagBuf = "";
  };

  return { push, flush };
}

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
  await mkdir(dataDir, { recursive: true });
  try { db = JSON.parse(await readFile(dbFile, "utf8")); } catch { db = {}; }
  db.settings = {
    addressAs: "signore",
    ttsVoice: "it-IT-GiuseppeMultilingualNeural",
    ttsRate: "+4%",
    ttsPitch: "-3Hz",
    ...db.settings,
  };
  db.events ??= [];
  db.memories ??= [];
  await saveData();
  try { secrets = JSON.parse(await readFile(secretsFile, "utf8")); } catch { secrets = {}; }
  if (!existsSync(windowsFile)) {
    await writeFile(windowsFile, JSON.stringify([], null, 2));
  }
}

const saveData = () => writeFile(dbFile, JSON.stringify(db, null, 2));
const saveSecrets = () => writeFile(secretsFile, JSON.stringify(secrets, null, 2));
const key = (name) => process.env[name] || secrets[name] || "";

/**
 * Normalizza e limita i campi delle finestre prima di salvarle su disco.
 */
function sanitizeWindows(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList.slice(0, 60).map((w, i) => ({
    id: String(w?.id || `win-${i}`),
    tag: String(w?.tag || "MODULO OLOGRAFICO").slice(0, 80),
    title: String(w?.title || "PANNELLO DATI").slice(0, 120),
    content: typeof w?.content === "string" ? w.content.slice(0, 20000) : "",
    editable: !!w?.editable,
    x: Number.isFinite(Number(w?.x)) ? Math.round(Number(w.x)) : 90,
    y: Number.isFinite(Number(w?.y)) ? Math.round(Number(w.y)) : 110,
    width: Number.isFinite(Number(w?.width)) ? Math.max(240, Math.min(3840, Math.round(Number(w.width)))) : 340,
    height: Number.isFinite(Number(w?.height)) ? Math.max(150, Math.min(2160, Math.round(Number(w.height)))) : 220,
    zIndex: Number.isFinite(Number(w?.zIndex)) ? Math.round(Number(w.zIndex)) : 61 + i,
  }));
}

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
  await writeFile(windowsFile, JSON.stringify(clean, null, 2));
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
    description: "Cancella un impegno che era stato aggiunto a voce a Jarvis (non quelli del calendario collegato).",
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

STRUMENTI
- Per aggiungere o cancellare impegni e per salvare ricordi usa gli strumenti, poi conferma a voce in una frase ("Fatto ${s}, palestra domani alle 18.").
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

async function runTool(call, emit) {
  let a = {};
  try { a = JSON.parse(call.arguments || "{}"); } catch {}
  if (call.name === "add_event") {
    const start = new Date(`${a.date}T${a.time || "00:00"}:00`);
    if (isNaN(start)) return "Data non valida: chiedi di nuovo giorno e ora.";
    const ev = {
      id: randomUUID(),
      title: String(a.title || "Impegno").slice(0, 140),
      start: start.toISOString(),
      allDay: !a.time,
      minutes: a.minutes || 60,
    };
    db.events.push(ev);
    await saveData();
    emit({ type: "agenda", ...(await todayAgenda()) });
    return `Salvato: ${ev.title}, ${start.toLocaleString("it-IT", {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    })}.`;
  }
  if (call.name === "delete_event") {
    const q = String(a.title || "").toLowerCase();
    const idx = db.events.findIndex((e) => e.title.toLowerCase().includes(q));
    if (idx < 0) return "Nessun impegno aggiunto a voce con quel titolo. Quelli del calendario collegato vanno modificati dal calendario stesso.";
    const [ev] = db.events.splice(idx, 1);
    await saveData();
    emit({ type: "agenda", ...(await todayAgenda()) });
    return `Cancellato: ${ev.title}.`;
  }
  if (call.name === "save_memory") {
    const text = String(a.text || "").trim();
    if (!text) return "Niente da salvare.";
    db.memories.unshift({ id: randomUUID(), text, createdAt: new Date().toISOString() });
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
        suffix: a.suffix || "",
      },
    });
    return "Mostrato.";
  }
  return "Strumento sconosciuto.";
}

function cleanHistory(h) {
  return (Array.isArray(h) ? h : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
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

  // Passa tutti i token grezzi del modello attraverso il filtro anti-thinking
  const stripper = createThinkStripper(emitCleanDelta);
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
        { ...where, model, messages, tools: TOOLS },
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
        messages.push({ role: "tool", tool_call_id: c.id, content: await runTool(c, emit) });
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
        messages.push({ role: "tool", tool_call_id: c.id, content: await runTool(c, emit) });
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
    const items = await streamOnce({ model, instructions: instr, input, tools: TOOLS, parallel_tool_calls: true }, onText, signal);
    const calls = items.filter((x) => x.type === "function_call");
    if (!calls.length) break;
    const outputs = [];
    for (const c of calls) {
      emit({ type: "tool", name: c.name });
      outputs.push({ type: "function_call_output", call_id: c.call_id, output: await runTool(c, emit) });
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

async function freeTTS(text, profile = null) {
  const s = db.settings;
  const cfg = profile || { voice: s.ttsVoice, rate: s.ttsRate, pitch: s.ttsPitch };
  const r = await fetch(`${VOICE_URL}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voice: cfg.voice, rate: cfg.rate, pitch: cfg.pitch }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`voce neurale non disponibile (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
}

const ttsCache = new Map();
function tts(text, quality = "fast", theme = "jarvis") {
  const isSauronFree = theme === "sauron" && process.env.JARVIS_VOICE !== "voicestudio" && secrets.VOICE_ENGINE !== "voicestudio";
  const useStudio = !isSauronFree && (process.env.JARVIS_VOICE === "voicestudio" || secrets.VOICE_ENGINE === "voicestudio");
  const useEleven = !isSauronFree && !useStudio && key("ELEVENLABS_API_KEY") && Date.now() > elevenDown;

  const tag = isSauronFree
    ? `sauron-free|${SAURON_VOICE.voice}|${SAURON_VOICE.rate}|${SAURON_VOICE.pitch}`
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
    if (isSauronFree) {
      audio = await freeTTS(text, SAURON_VOICE);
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
    await mkdir(ttsDir, { recursive: true }).then(() => writeFile(file, audio)).catch(() => {});
    return audio;
  });
  ttsCache.set(id, p);
  p.catch(() => ttsCache.delete(id));
  if (ttsCache.size > 300) ttsCache.delete(ttsCache.keys().next().value);
  return p;
}

async function warmBriefing(attempt = 0) {
  if (process.env.JARVIS_VOICE === "voicestudio" || secrets.VOICE_ENGINE === "voicestudio") return;
  try {
    const lines = (await briefing()).lines;
    for (const l of lines) {
      await tts(l.text, "high", "jarvis");
      await tts(l.text, "high", "sauron").catch(() => {});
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

  return {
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
    free: await free.status(secrets),
    lastBrain,
    ollama: ollamaStatus,
    ollamaModel: db.settings.ollamaModel || ollamaStatus.models[0] || "",
  };
}

async function applySetup(b) {
  const errors = {};
  if (["free", "openai", "ollama"].includes(b.brain)) secrets.BRAIN = b.brain;
  if (typeof b.freeKey === "string" && b.freeKey.trim()) secrets.FREELLM_API_KEY = b.freeKey.trim();
  if (typeof b.freeUrl === "string" && b.freeUrl.trim()) secrets.FREELLM_URL = b.freeUrl.trim();

  if (b.brain === "free") {
    const st = await free.status(secrets);
    if (!st.online) errors.free = "FreeLLMAPI non risponde: è acceso? Cerca la sua icona vicino all'orologio.";
    else if (!st.keyOk) errors.free = "Chiave di FreeLLMAPI non valida: copiala di nuovo dall'icona (Copy Key).";
    else if (!st.ready) errors.free = "FreeLLMAPI è acceso ma non ha ancora nessuna AI pronta: aggiungi almeno una chiave gratuita.";
  }

  if (b.brain !== "free" && typeof b.openaiKey === "string" && b.openaiKey.trim()) {
    const k = b.openaiKey.trim();
    const r = await fetch(`${OPENAI_URL}/models`, {
      headers: { Authorization: `Bearer ${k}` },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (r?.ok) {
      secrets.OPENAI_API_KEY = k;
      chosenModel = null;
      reasoningEffort = undefined;
    } else {
      errors.openai = r?.status === 401 ? "Chiave non valida." : "Non riesco a verificare la chiave (controlla la connessione).";
    }
  }

  if (b.brain === "ollama") {
    const st = await ollama.status();
    if (!st.online) {
      errors.ollama = "Ollama non risponde. Verifica che sia avviato.";
    } else if (!st.models.length) {
      errors.ollama = "Ollama è attivo ma non ha modelli installati. Esegui `ollama pull <modello>`.";
    } else {
      const model = String(b.ollamaModel || "").trim();
      if (model && !st.models.includes(model)) {
        errors.ollama = "Il modello selezionato non è installato in Ollama.";
      } else {
        db.settings.ollamaModel = model || st.models[0];
        await saveData();
      }
    }
  }

  const voiceEngine = ["free", "eleven", "voicestudio"].includes(b.voiceEngine)
    ? b.voiceEngine
    : ["free", "eleven", "voicestudio"].includes(b.voice)
    ? b.voice
    : b.useFreeVoice
    ? "free"
    : "eleven";

  if (voiceEngine === "voicestudio") {
    if (!(await voiceStudioOnline())) {
      errors.voicestudio = "VoiceStudio non risponde su http://127.0.0.1:3900. Avvialo prima di attivare.";
    } else {
      secrets.VOICE_ENGINE = "voicestudio";
      const vsVoice =
        typeof b.voiceStudioVoice === "string" && b.voiceStudioVoice.trim()
          ? b.voiceStudioVoice.trim()
          : "default";
      secrets.VOICESTUDIO_VOICE = vsVoice;
      ttsCache.clear();
    }
  } else if (voiceEngine === "eleven") {
    delete secrets.VOICE_ENGINE;
    delete secrets.VOICESTUDIO_VOICE;
    const rawElKey = b.elevenlabsKey ?? b.elevenKey;
    if (typeof rawElKey === "string" && rawElKey.trim()) {
      const k = rawElKey.trim();
      try {
        await elevenTTS("Ok.", "fast", k);
        secrets.ELEVENLABS_API_KEY = k;
        elevenDown = 0;
        ttsCache.clear();
      } catch (e) {
        errors.elevenlabs = e.status === 401 ? "Chiave non valida." : `ElevenLabs non risponde: ${e.message.slice(0, 120)}`;
      }
    }
  } else {
    delete secrets.VOICE_ENGINE;
    delete secrets.VOICESTUDIO_VOICE;
    delete secrets.ELEVENLABS_API_KEY;
    ttsCache.clear();
  }

  if (typeof b.calendarUrl === "string") {
    const u = b.calendarUrl.trim();
    if (!u) delete secrets.CALENDAR_ICS_URL;
    else {
      const cal = await loadCalendar(u, { maxAgeMs: 0 });
      if (cal.error) errors.calendar = `Link non valido: ${cal.error}`;
      else secrets.CALENDAR_ICS_URL = u;
    }
  }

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

// Inizializzazione dati, memoria e controllo rete all'avvio
await loadData();
await memory.init(db.memories);
await checkInternetAndFallback({ force: true });
setTimeout(warmBriefing, 800);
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
        settings: { addressAs: db.settings.addressAs },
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

    // Endpoint sintesi vocale MP3
    if (p === "/api/tts" && req.method === "POST") {
      const { text, quality, theme } = await json(req);
      if (!text?.trim()) return send(res, 400, { error: "testo vuoto" });
      try {
        const audio = await tts(text.trim().slice(0, 1200), quality === "high" ? "high" : "fast", theme === "sauron" ? "sauron" : "jarvis");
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
