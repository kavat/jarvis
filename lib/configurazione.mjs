// ============================================================================
// lib/configurazione.mjs — Piccole regole per salvare la configurazione
// ============================================================================
// Il modulo "Configura" della pagina manda le scelte a `POST /api/setup`.
// Qui ci sono le parti "pure" (senza rete né file) di quel salvataggio, così si
// possono provare con test automatici:
//
//   - urlValido:            un indirizzo scritto a mano ha una forma accettabile?
//   - azioneCalendario:     cosa vuole fare l'utente con il calendario?
//   - motoreVoce:           quale motore vocale ha scelto?
//   - applicaModifiche:     scrive nei segreti solo ciò che è stato verificato.
//
// Principio: PRIMA si verifica, POI si salva. Un valore sbagliato non deve mai
// finire nei segreti (dove poi avrebbe la precedenza su quello giusto).
// ============================================================================

/**
 * Controlla che un indirizzo sia un URL ben formato con uno schema ammesso.
 * Non verifica che il sito risponda: controlla solo la forma.
 * @param {unknown} valore - L'indirizzo scritto dall'utente.
 * @param {string[]} [schemi] - Schemi ammessi (predefinito: http e https).
 * @returns {boolean}
 */
export function urlValido(valore, schemi = ["http:", "https:"]) {
  if (typeof valore !== "string") return false;
  try {
    const u = new URL(valore.trim());
    return schemi.includes(u.protocol) && !!u.hostname;
  } catch {
    return false;
  }
}

/**
 * Capisce cosa fare con il calendario in base ai dati ricevuti.
 *  - `calendarUnlink: true` → scollegare (azione esplicita, unico modo per cancellarlo);
 *  - un link scritto → collegarlo (dopo averlo verificato);
 *  - campo vuoto o assente → NON toccare nulla.
 * Prima un campo vuoto significava "cancella": ogni salvataggio, anche solo per
 * cambiare il tema, faceva sparire il calendario.
 * @param {object} b - Corpo della richiesta.
 * @returns {{ tipo: "nessuna" } | { tipo: "scollega" } | { tipo: "collega", url: string }}
 */
export function azioneCalendario(b) {
  if (b?.calendarUnlink === true) return { tipo: "scollega" };
  const url = typeof b?.calendarUrl === "string" ? b.calendarUrl.trim() : "";
  return url ? { tipo: "collega", url } : { tipo: "nessuna" };
}

/**
 * Sceglie il motore vocale dai dati ricevuti.
 * @param {object} b - Corpo della richiesta.
 * @returns {"free"|"eleven"|"voicestudio"|null} `null` se la richiesta non dice
 *   nulla sulla voce: in quel caso la voce resta com'è.
 */
export function motoreVoce(b) {
  const validi = ["free", "eleven", "voicestudio"];
  if (validi.includes(b?.voiceEngine)) return b.voiceEngine;
  if (validi.includes(b?.voice)) return b.voice;
  if (b?.useFreeVoice === true) return "free";
  return null;
}

/**
 * Applica a `segreti` un gruppo di modifiche già verificate.
 * @param {Record<string, string>} segreti - L'oggetto dei segreti (viene modificato).
 * @param {{ set?: Record<string, string>, remove?: string[] }} modifiche
 *   `set`: valori da scrivere; `remove`: nomi da cancellare.
 * @returns {Record<string, string>} Lo stesso oggetto `segreti`.
 */
export function applicaModifiche(segreti, { set = {}, remove = [] } = {}) {
  for (const nome of remove) delete segreti[nome];
  Object.assign(segreti, set);
  return segreti;
}
