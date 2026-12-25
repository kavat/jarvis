// ============================================================================
// comandialexa.js — «Jarvis, dì ad Alexa …»: capisce la frase e sceglie cosa dire ad Alexa
// ============================================================================
// Funzioni pure (si provano con tests/comandialexa.test.mjs). La configurazione arriva dal server
// (data/alexa.json, già controllata da lib/alexa.mjs):
//   { libero: false, comandi: [ { quando: ["luci salotto"], alexa: "accendi le luci del salotto", risposta: "…" } ] }
//
// Regole di sicurezza:
//  - di serie Jarvis gira ad Alexa SOLO le frasi dell'elenco (`comandi`);
//  - con `libero: true` può girare qualsiasi frase dopo «dì ad Alexa»: serve fiducia piena (porte, serrature, acquisti…).
// (Nome di sole lettere minuscole: il server serve solo i file `[a-z]+.js`.)
// ============================================================================

export const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// «dì ad Alexa di accendere…», «chiedi ad Alexa …», «manda ad Alexa …»
const ESPLICITO = [
  /^(?:di|dici|chiedi|ordina|manda|gira|inoltra|passa|fai\s+dire|fai\s+fare)\s+(?:ad|a)\s+alexa\s*(?:di\s+|che\s+)?(.+)$/,
];
// Se l'utente parla DIRETTAMENTE ad Alexa («Alexa, accendi la luce»), Alexa ha già sentito: Jarvis non deve ripeterlo
// (si accenderebbe due volte) né portarlo al cervello.
const PER_ALEXA = /^(?:ehi\s+|hey\s+|ok\s+)?alexa\b/;

const tokens = (s) => norm(s).split(" ").filter(Boolean);

/** Quanto la richiesta coincide con una frase dell'elenco: 0 = per niente, più alto = meglio. */
function punteggio(richiesta, frase) {
  const r = tokens(richiesta);
  const f = tokens(frase);
  if (!f.length || !r.length) return 0;
  if (r.join(" ") === f.join(" ")) return 100 + f.length;
  const set = new Set(r);
  if (!f.every((t) => set.has(t))) return 0;
  // contiene tutte le parole della frase, ma non troppe parole in più
  return r.length <= f.length + 3 ? 50 + f.length : 0;
}

function trova(comandi, richiesta, { soloEsatto }) {
  let migliore = null;
  for (const c of comandi || []) {
    const frasi = [...(c.quando || []), c.alexa];
    for (const f of frasi) {
      const p = punteggio(richiesta, f);
      if (soloEsatto && p < 100) continue;
      if (p > 0 && (!migliore || p > migliore.p)) migliore = { p, c };
    }
  }
  return migliore?.c || null;
}

/**
 * @param {string} testo - ciò che ha detto l'utente (senza «Jarvis»)
 * @param {{libero?:boolean, comandi?:Array}} config
 * @returns {{tipo:"alexa", comando:string, risposta:string, origine:"elenco"|"libero"|"diretto"}
 *          |{tipo:"alexa-sconosciuta", richiesta:string}|{tipo:"per-alexa"}|null}
 */
export function leggiComandoAlexa(testo, config = {}) {
  const t = norm(testo);
  if (!t) return null;
  const comandi = config.comandi || [];
  if (PER_ALEXA.test(t)) return { tipo: "per-alexa" };

  for (const re of ESPLICITO) {
    const m = re.exec(t);
    if (!m) continue;
    const richiesta = m[1].trim();
    if (!richiesta) return null;
    const c = trova(comandi, richiesta, { soloEsatto: false });
    if (c) return { tipo: "alexa", comando: c.alexa, risposta: c.risposta || "", origine: "elenco" };
    if (config.libero) return { tipo: "alexa", comando: richiesta, risposta: "", origine: "libero" };
    return { tipo: "alexa-sconosciuta", richiesta };
  }

  // Senza nominare Alexa: solo se la frase è IDENTICA a una dell'elenco.
  const c = trova(comandi, t, { soloEsatto: true });
  if (c) return { tipo: "alexa", comando: c.alexa, risposta: c.risposta || "", origine: "diretto" };
  return null;
}
