// ============================================================================
// testo.js — Funzioni "pure" per lavorare sul testo (browser e test)
// ============================================================================
// "Pura" significa: riceve del testo, restituisce un risultato, e basta.
// Non tocca la pagina, non usa la rete, non ha memoria. Per questo si può
// provare con test automatici (vedi tests/testo.test.mjs).
//
// Il nome del file è di sole lettere minuscole di proposito: il server mostra
// al browser solo i file `[a-z]+.js` della cartella principale (vedi ARCHITECTURE.md).
// ============================================================================

/**
 * Rimuove i blocchi di ragionamento <think>...</think> e <thinking>...</thinking>
 * che alcuni modelli AI scrivono, e che non vanno né mostrati né letti a voce.
 * Se il tag di apertura non è ancora stato chiuso (risposta a metà), toglie tutto
 * da lì in poi.
 *
 * Regola del progetto: esiste un filtro gemello sul server (lib/think.mjs).
 * @param {string} text - Testo grezzo ricevuto dal modello.
 * @returns {string} Testo ripulito.
 */
export function stripThinkTags(text) {
  return String(text || "")
    .replace(/<think(?:ing)?\b[^>]*>[\s\S]*?<\/think(?:ing)?\s*>/gi, "")
    .replace(/<think(?:ing)?\b[^>]*>[\s\S]*$/gi, "")
    .trim();
}

/**
 * Estrae dal testo le frasi complete, pronte per essere pronunciate una alla volta.
 *
 * Una frase finisce con . ! ? o … (seguiti da spazio o dalla fine). Quello che
 * resta dopo l'ultima frase completa viene restituito in `rest`, in attesa che
 * arrivi il resto del testo. Se un periodo è lunghissimo e senza punteggiatura
 * (oltre 320 caratteri) lo spezza comunque, ma SEMPRE tra due parole.
 *
 * @param {string} text - Testo pulito accumulato finora.
 * @param {boolean} [flush] - `true` quando il testo è finito: anche il resto va pronunciato.
 * @param {boolean} [primoPezzo] - `true` per la PRIMA frase della risposta: se è lunga, parte già alla
 *   prima virgola (dopo almeno 35 caratteri) invece di aspettare il punto. Jarvis comincia a parlare prima.
 * @returns {{ chunks: string[], rest: string }} `chunks`: frasi da dire; `rest`: avanzo.
 */
export function extractSpeakableSentences(text, flush = false, primoPezzo = false) {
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

  // Prima frase della risposta: non aspettare il punto se c'è già una pausa naturale.
  if (primoPezzo && chunks.length === 0) {
    const pausa = /[,;:](?=\s)/g;
    let m;
    while ((m = pausa.exec(buffer)) !== null) {
      if (m.index >= 35) {
        chunks.push(buffer.slice(0, m.index + 1).trim());
        buffer = buffer.slice(m.index + 1).trimStart();
        break;
      }
    }
  }

  // Per testi senza punteggiatura: mai tagliare dentro una parola.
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

/**
 * Dice se una frase è soltanto un saluto o un richiamo ("ciao jarvis", "ehi",
 * "buongiorno") senza una vera richiesta dietro.
 * @param {string} text - La frase da controllare.
 * @param {string} [wakeWord] - La parola che sveglia Jarvis (predefinita "jarvis").
 * @returns {boolean}
 */
export function isGreetingOnly(text, wakeWord = "jarvis") {
  const wake = String(wakeWord || "jarvis").toLowerCase().trim();
  // Se la parola di risveglio contenesse simboli speciali delle espressioni regolari, li neutralizziamo.
  const wakeSicura = wake.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const clean = String(text || "")
    .toLowerCase()
    .replace(new RegExp(`\\b${wakeSicura}\\b`, "gi"), "")
    .replace(/\b(hey|ehi|ciao|buongiorno|buonasera|salve|eccomi|pronto)\b/gi, "")
    .replace(/[,.\s!?-]+/g, " ")
    .trim();
  return clean.length === 0;
}

/**
 * Riconosce la frase di sveglia "Jarvis, sei in linea?" (anche "sei online").
 * Accetta la frase con o senza la parola di risveglio: sta al chiamante decidere
 * se, in standby, la parola di risveglio è obbligatoria.
 * @param {string} text
 * @param {string} [wakeWord]
 * @returns {boolean}
 */
export function isOnlineCheck(text, wakeWord = "jarvis") {
  const wake = String(wakeWord || "jarvis").toLowerCase().trim();
  const wakeSicura = wake.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const clean = String(text || "")
    .toLowerCase()
    .replace(new RegExp(`\\b${wakeSicura}\\b`, "gi"), " ")
    .replace(/\b(j\W?a\W?r\W?v\W?i\W?s|[gj]iarvis|[gj]arvis|jarvi|jarves|yarvis)\b/gi, " ")
    .replace(/\b(hey|ehi|ciao|scusa)\b/gi, " ")
    .replace(/[,.\s!?-]+/g, " ")
    .trim();
  return /^(ci )?sei (ancora )?(in ?linea|in ?line|on ?line|connesso|collegato)$/.test(clean);
}

/**
 * Il riconoscimento vocale a volte scrive il nome in modo diverso ("Giarvis",
 * "J.A.R.V.I.S.", "Jarvi"). Dice se nel testo c'è la parola di risveglio o una
 * sua variante molto vicina.
 * @param {string} text
 * @param {string} [wakeWord]
 * @returns {boolean}
 */
export function hasWakeWord(text, wakeWord = "jarvis") {
  const t = String(text || "").toLowerCase();
  const wake = String(wakeWord || "jarvis").toLowerCase().trim();
  if (wake && t.includes(wake)) return true;
  if (wake !== "jarvis") return false;
  return /\b(j\W?a\W?r\W?v\W?i\W?s|[gj]iarvis|[gj]arvis|jarvi|jarves|yarvis|giarvi)\b/.test(t);
}

const VARIANTI_WAKE = "j\\W?a\\W?r\\W?v\\W?i\\W?s|[gj]iarvis|[gj]arvis|jarvi|jarves|yarvis";

/**
 * Toglie la parola di risveglio (e le sue varianti) da QUALUNQUE punto della frase,
 * lasciando il resto: «quanti ne abbiamo oggi jarvis» → «quanti ne abbiamo oggi».
 * (Prima si cancellava tutto fino a "jarvis": se il nome era in fondo, non restava niente.)
 * @param {string} text
 * @param {string} [wakeWord]
 * @returns {string}
 */
export function rimuoviWakeWord(text, wakeWord = "jarvis") {
  const wake = String(wakeWord || "jarvis").toLowerCase().trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\b(?:${wake}|${VARIANTI_WAKE})\\b`, "gi");
  return String(text || "")
    .replace(re, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .replace(/^[,.\s!?-]+/, "")
    .replace(/[,\s-]+$/, "")
    .trim();
}

const normalizza = (t) =>
  String(t || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/**
 * Riconosce l'ECO: il microfono ha ricapito ciò che Jarvis ha appena detto con la sua voce.
 * Vero se almeno 3 parole sentite e quasi tutte (75%) compaiono nelle frasi pronunciate di recente.
 * Frasi brevissime («stop», «sì», «no») non vengono mai scambiate per eco.
 * @param {string} sentito - Ciò che ha capito il microfono.
 * @param {string[]} pronunciate - Le frasi dette di recente da Jarvis.
 * @returns {boolean}
 */
export function sembraEco(sentito, pronunciate) {
  const parole = normalizza(sentito);
  if (parole.length < 3) return false;
  const dette = new Set(normalizza((pronunciate || []).join(" ")));
  if (!dette.size) return false;
  const comuni = parole.filter((p) => dette.has(p)).length;
  return comuni / parole.length >= 0.75;
}

// Parole singole che hanno senso da sole come richiesta al cervello.
const SINGOLE_VALIDE = new Set(["grazie", "meteo", "agenda", "calendario", "notizie", "barzelletta", "ricordi", "memoria", "aiuto", "impegni", "ore", "data", "temperatura"]);
const RIEMPITIVI = new Set(["ok", "okay", "ehm", "mh", "uhm", "allora", "ecco", "dunque", "si", "no", "va", "bene", "e", "o", "ah", "eh", "oh", "beh", "poi", "quindi", "ma", "dai", "avvia", "avanti", "vai", "inizia", "parti", "cosa", "che"]);

/**
 * Dice se una frase sentita dal microfono è troppo povera per essere una richiesta
 * (una parola sola come «avvia», o solo parole di riempimento): meglio ignorarla che
 * mandarla al cervello, che si inventerebbe una risposta (di solito sull'agenda).
 * Si usa solo per la voce, e solo dopo i comandi locali: chi scrive a mano è deliberato.
 * @param {string} text
 * @returns {boolean}
 */
export function frammentoDaIgnorare(text) {
  const parole = String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (parole.length === 0) return true;
  if (parole.length === 1) return !SINGOLE_VALIDE.has(parole[0]);
  return parole.length <= 3 && parole.every((p) => RIEMPITIVI.has(p));
}
