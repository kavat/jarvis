// ============================================================================
// lib/dataora.mjs — Risposte immediate su data e ora (senza interpellare l'AI)
// ============================================================================
// «Quanti ne abbiamo oggi?», «che ore sono?» hanno una risposta certa: il computer
// conosce già la data e l'ora. Chiederlo a un'AI è più lento e, con i modelli piccoli,
// anche sbagliato (è successo: un modello locale rispondeva con l'agenda a caso).
// ============================================================================

const GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

const chiaro = (t) =>
  String(t || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // via gli accenti: «è» e «e» si trattano allo stesso modo
    .replace(/[’']/g, "'")
    .replace(/[?!.,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** «È l'una e 05», «Sono le 10 e 21», «Sono le 15 in punto», «È mezzanotte». */
export function direOra(d) {
  const h = d.getHours();
  const m = d.getMinutes();
  const minuti = m === 0 ? " in punto" : ` e ${String(m).padStart(2, "0")}`;
  if (h === 0) return m === 0 ? "È mezzanotte" : `È mezzanotte e ${String(m).padStart(2, "0")}`;
  if (h === 12 && m === 0) return "È mezzogiorno";
  if (h === 1 || h === 13) return `È l'una${minuti}`;
  return `Sono le ${h}${minuti}`;
}

const direData = (d) => `${GIORNI[d.getDay()]} ${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`;

/**
 * Se la frase è una semplice domanda su data o ora, restituisce la risposta (senza
 * appellativo finale); altrimenti `null` e si usa l'AI.
 * @param {string} testo - Domanda dell'utente.
 * @param {Date} [adesso] - Momento di riferimento (si può passare nei test).
 * @returns {string|null}
 */
export function rispostaDataOra(testo, adesso = new Date()) {
  const t = chiaro(testo);
  if (!t || t.split(" ").length > 9) return null; // frasi lunghe: meglio l'AI

  // Spostamento: ieri / oggi / domani / dopodomani
  const spostamento = /\bdopodomani\b|\bdopo domani\b/.test(t) ? 2 : /\bdomani\b/.test(t) ? 1 : /\bieri\b|\bl'altro ieri\b/.test(t) ? (/\baltro ieri\b/.test(t) ? -2 : -1) : 0;
  const quando = (n) => {
    const d = new Date(adesso);
    d.setDate(d.getDate() + n);
    return d;
  };

  const chiedeGiorno =
    /\bquanti ne abbiamo\b|\bche giorno (e|è|siamo|sara|sarà|era)\b|\bche data (e|è|sara|sarà|era)\b|\bin che giorno siamo\b|\bdata di (oggi|domani|ieri)\b|\bche giorno della settimana\b|\bche giorno e\b/.test(t);
  if (chiedeGiorno) {
    const d = quando(spostamento);
    const verbo = spostamento === 0 ? "Oggi è" : spostamento === 1 ? "Domani sarà" : spostamento === 2 ? "Dopodomani sarà" : "Era";
    return `${verbo} ${direData(d)}.`;
  }

  const chiedeOra = /\bche (ore|ora) (sono|e|è)\b|\bche ore fai\b|\bmi dici l'ora\b|\bmi dai l'ora\b|\bdimmi l'ora\b|\bl'ora esatta\b|\bche ora abbiamo\b/.test(t);
  if (chiedeOra && spostamento === 0) return `${direOra(adesso)}.`;

  return null;
}
