// ============================================================================
// comanditelefono.js — Comandi vocali per telefonare («chiama Mario Rossi»)
// ============================================================================
// Funzioni pure: capiscono la frase e le risposte alle domande di Jarvis
// («intendi Mario Rossi?», «cellulare o casa?»). Si provano con tests/comanditelefono.test.mjs.
// (Nome di sole lettere minuscole: il server serve solo i file `[a-z]+.js`.)
// ============================================================================

const TIPI = { cellulare: /\b(?:cellulare|mobile|portatile|telefonino)\b/i, casa: /\b(?:casa|fisso)\b/i, lavoro: /\b(?:lavoro|ufficio)\b/i };

const CHIAMA = /^(?:(?:per\s+favore\s+)?chiama(?:re)?|telefona(?:\s+a)?|fai\s+(?:una\s+)?telefonata\s+a|metti(?:mi)?\s+in\s+contatto\s+con)\s+(.+)$/i;

/**
 * «chiama Mario Rossi» → { tipo: "chiama", contatto: "Mario Rossi", numero: null }
 * «chiama Mario sul cellulare» → { …, contatto: "Mario", numero: "cellulare" }
 * @param {string} testo
 * @returns {{tipo:"chiama", contatto:string, numero:"cellulare"|"casa"|"lavoro"|null}|null}
 */
export function leggiComandoChiamata(testo) {
  const t = String(testo || "").replace(/[?!.,;]+$/g, "").replace(/\s+/g, " ").trim();
  const m = CHIAMA.exec(t);
  if (!m) return null;
  let contatto = m[1].replace(/\s+(?:per\s+favore|per\s+piacere|grazie)$/i, "").trim();
  let numero = null;
  const coda = /\s+(?:(?:sul|al|a|di|in)\s+)?(?:(?:il|la|lo)\s+)?(cellulare|mobile|portatile|telefonino|casa|fisso|lavoro|ufficio)$/i.exec(contatto);
  if (coda) {
    const parola = coda[1].toLowerCase();
    numero = Object.entries(TIPI).find(([, re]) => re.test(parola))?.[0] || null;
    contatto = contatto.slice(0, coda.index).trim();
  }
  contatto = contatto.replace(/^(?:il|lo|la|l'|mio|mia)\s+/i, "").replace(/^(?:il|lo|la)\s+/i, "").trim();
  return contatto.length >= 2 ? { tipo: "chiama", contatto, numero } : null;
}

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const SI = /^(?:si|sì|certo|ok|okay|esatto|confermo|conferma|va bene|procedi|chiamalo|chiamala|chiama|fallo|giusto|proprio lui|proprio lei|esattamente|assolutamente)\b/;
const NO = /^(?:no|annulla|lascia stare|lascia perdere|niente|ferma|stop|non (?:chiamare|voglio)|sbagliato|nessuno)\b/;
const ORDINALI = [/\b(?:primo|prima|uno|1)\b/, /\b(?:secondo|seconda|due|2)\b/, /\b(?:terzo|terza|tre|3)\b/];

/**
 * Capisce la risposta a una domanda di Jarvis.
 * @param {string} testo - Cosa ha risposto l'utente.
 * @param {string[][]} [opzioni] - Per ogni opzione, le parole che la identificano
 *   (es. [["mario","rossi"],["mario","bianchi"]] o [["cellulare"],["casa"]]).
 * @returns {{tipo:"si"|"no"|"scelta"|"altro", indice?:number}}
 *   `altro`: non c'entra con la domanda (l'utente sta dicendo un altro comando).
 */
export function capisciRisposta(testo, opzioni = []) {
  const t = norm(testo);
  if (!t) return { tipo: "altro" };
  if (NO.test(t)) return { tipo: "no" };

  if (opzioni.length) {
    // 1) «il primo», «la seconda», «due»
    for (let i = 0; i < Math.min(opzioni.length, ORDINALI.length); i++) if (ORDINALI[i].test(t)) return { tipo: "scelta", indice: i };
    // 2) una parola che distingue un'opzione dalle altre («rossi», «casa»)
    const parole = new Set(t.split(" "));
    const norme = opzioni.map((o) => o.map(norm));
    const punti = norme.map((o) => o.filter((p) => p && parole.has(p) && norme.some((altra) => altra !== o && !altra.includes(p))).length);
    const massimo = Math.max(...punti);
    if (massimo > 0 && punti.filter((p) => p === massimo).length === 1) return { tipo: "scelta", indice: punti.indexOf(massimo) };
    if (opzioni.length === 1 && norme[0].some((p) => parole.has(p))) return { tipo: "scelta", indice: 0 };
  }
  if (SI.test(t)) return opzioni.length > 1 ? { tipo: "altro" } : { tipo: "si" };
  return { tipo: "altro" };
}

/** Parole con cui riconoscere un tipo di numero a voce. */
export const PAROLE_TIPO = { cellulare: ["cellulare", "mobile", "telefonino"], casa: ["casa", "fisso"], lavoro: ["lavoro", "ufficio"], altro: ["altro"] };
