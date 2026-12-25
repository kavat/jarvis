// ============================================================================
// comanditv.js — «modalità televisione»: con la TV accesa Jarvis ascolta solo chi dice il suo nome
// ============================================================================
// Funzioni pure (si provano con tests/comanditv.test.mjs). La modalità si attiva con la voce
// («Jarvis, modalità televisione») o col pulsante TV, e si spegne allo stesso modo.
// ============================================================================

const norm = (t) =>
  String(t || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const TV = "(?:tv|televisione|televisore|tele)";
const SPENTA = new RegExp(
  `\\b(?:(?:disattiva|spegni|togli|esci\\s+da(?:lla)?|fine|basta)\\s+(?:la\\s+)?modalita\\s+${TV}|ho\\s+spento\\s+(?:la\\s+)?${TV}|la\\s+${TV}\\s+e\\s+spenta)\\b`
);
const ACCESA = new RegExp(
  `\\b(?:(?:attiva|metti|avvia|inizia|entra\\s+in|passa\\s+(?:alla|in))\\s+(?:la\\s+)?modalita\\s+${TV}|modalita\\s+${TV}|(?:ho\\s+acceso|sto\\s+guardando|c\\s*e)\\s+(?:la\\s+)?${TV}(?:\\s+accesa)?)\\b`
);

/**
 * @param {string} testo  frase dell'utente (anche col nome di Jarvis dentro)
 * @returns {"on"|"off"|null}  attiva / disattiva / nessun comando per la modalità TV
 */
export function leggiComandoTV(testo) {
  const t = norm(testo);
  if (!t) return null;
  if (SPENTA.test(t)) return "off";
  if (ACCESA.test(t)) return "on";
  return null;
}

/**
 * Con la modalità TV attiva si dà retta solo a una frase che contiene il nome di Jarvis.
 * @param {boolean} tvAttiva
 * @param {boolean} haNome  la frase contiene la parola di risveglio
 * @returns {boolean} true = la frase va ignorata
 */
export function ignoraPerTV(tvAttiva, haNome) {
  return !!tvAttiva && !haNome;
}
