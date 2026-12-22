// ============================================================================
// comandimedia.js — Comandi vocali per i video («riproduci …», «pausa», «volume su»…)
// ============================================================================
// Funzioni pure: ricevono il testo detto e restituiscono che comando è. Non toccano
// la pagina né la rete, quindi si provano con tests/comandimedia.test.mjs.
// (Nome di sole lettere minuscole: il server serve solo i file `[a-z]+.js`.)
// ============================================================================

// Un articolo è una parola intera seguita da spazio («il», «la»…) oppure l'/un' attaccati: così «Imagine» non perde la «I».
const ARTICOLI = "(?:(?:il|lo|la|i|gli|le|un|uno|una)\\s+|l'|un')";
const SOGGETTO = "(?:video|musica|canzone|brano|pezzo|clip|youtube|player|riproduzione)";

// «riproduci …», «play …», «fai partire …», «suona …», «fammi sentire …», «metti la canzone …»
const PLAY = new RegExp(
  `^(?:riproduci(?:mi)?|play|fai\\s+partire|fammi\\s+(?:sentire|vedere)|suona(?:mi)?|metti(?:mi)?(?:\\s+su)?(?=\\s+(?:la\\s+)?(?:canzone|brano|musica|video|pezzo|clip)\\b))\\s+(?:${ARTICOLI})?(?:${SOGGETTO}\\s+(?:di\\s+|su\\s+|dei\\s+|degli\\s+)?)?(.+)$`,
  "i"
);

const PAUSA = new RegExp(`^(?:metti\\s+in\\s+pausa|pausa|ferma|stoppa|stop|metti\\s+in\\s+pausa)(?:\\s+${ARTICOLI}?${SOGGETTO})?$`, "i");
const RIPRENDI = new RegExp(`^(?:riprendi|riparti|continua|riavvia|riprendi\\s+a\\s+suonare)(?:\\s+${ARTICOLI}?${SOGGETTO})?$`, "i");
const CHIUDI = new RegExp(`^(?:chiudi|spegni|togli|elimina)\\s+${ARTICOLI}?${SOGGETTO}$|^basta\\s+(?:con\\s+)?(?:la\\s+)?(?:musica|canzone)$`, "i");
const VOLUME_SU = /^(?:alza|aumenta|metti\s+più\s+alto|più\s+forte)(?:\s+(?:il\s+)?volume)?$/i;
const VOLUME_GIU = /^(?:abbassa|diminuisci|riduci|più\s+piano|meno\s+forte)(?:\s+(?:il\s+)?volume)?$/i;
const PROSSIMO = new RegExp(`^(?:prossim[oa]|salta|cambia|un\\s+altro|altro\\s+risultato)(?:\\s+${SOGGETTO})?$`, "i");

/** Toglie gli articoli iniziali e le code inutili da una richiesta («la canzone X su youtube» → «X»). */
function pulisciRichiesta(testo) {
  return String(testo || "")
    .replace(/\s+(?:su|da|con)\s+youtube$/i, "")
    .replace(/^(?:per\s+favore|per\s+piacere)\s+/i, "")
    .replace(/\s+(?:per\s+favore|per\s+piacere|grazie)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Capisce se la frase è un comando per i video.
 * @param {string} testo
 * @returns {{tipo:"play", richiesta:string}
 *   | {tipo:"pausa"|"riprendi"|"chiudi"|"volume-su"|"volume-giu"|"prossimo"}
 *   | null}
 */
export function leggiComandoMedia(testo) {
  const t = String(testo || "")
    .replace(/[?!.,;]+$/g, "")
    .replace(/^(?:per\s+favore|ehi|ok)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;

  if (PAUSA.test(t)) return { tipo: "pausa" };
  if (RIPRENDI.test(t)) return { tipo: "riprendi" };
  if (CHIUDI.test(t)) return { tipo: "chiudi" };
  if (VOLUME_SU.test(t)) return { tipo: "volume-su" };
  if (VOLUME_GIU.test(t)) return { tipo: "volume-giu" };
  if (PROSSIMO.test(t)) return { tipo: "prossimo" };

  const m = PLAY.exec(t);
  if (m) {
    const richiesta = pulisciRichiesta(m[1]);
    if (richiesta.length >= 2) return { tipo: "play", richiesta };
  }
  return null;
}

/** Comandi che si possono dire anche senza «Jarvis» mentre un video suona (il resto serve il nome). */
export const COMANDI_SENZA_NOME = ["pausa", "riprendi", "chiudi", "volume-su", "volume-giu", "prossimo"];

/**
 * Accorcia un titolo YouTube per dirlo a voce: via «(Official Video)», «[HD]», «Lyrics»…
 * @param {string} titolo
 * @returns {string}
 */
export function titoloBreve(titolo) {
  let t = String(titolo || "")
    .replace(/\s*[(\[][^)\]]*(?:official|ufficiale|video|audio|lyrics|testo|hd|4k|remaster|visualizer|clip)[^)\]]*[)\]]/gi, "")
    .replace(/\s*\|.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length > 70) t = t.slice(0, 70).replace(/\s+\S*$/, "") + "…";
  return t || "il video";
}
