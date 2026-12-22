// ============================================================================
// lib/validazione.mjs — Controlli sui dati che arrivano da fuori
// ============================================================================
// "Da fuori" significa: la cronologia mandata dalla pagina, le finestre salvate,
// e soprattutto gli argomenti che l'intelligenza artificiale passa agli strumenti
// (aggiungi/cancella impegno). Un'AI può sbagliare, o essere ingannata da un
// testo malevolo (per esempio il titolo di un evento del calendario): per questo
// ogni dato viene controllato e limitato PRIMA di essere usato o salvato.
//
// Tutte le funzioni qui sono "pure": ricevono dati e restituiscono un risultato,
// senza toccare file o rete. Per questo si possono provare con test automatici.
// ============================================================================

// Limiti generali (per non far crescere i file all'infinito)
export const MAX_EVENTI = 500;        // impegni aggiunti a voce
export const MAX_RICORDI = 300;       // ricordi salvati in jarvis.json
export const MAX_TESTO_RICORDO = 500; // caratteri per ogni ricordo

/**
 * Pulisce la cronologia della conversazione mandata dalla pagina:
 * tiene solo i messaggi "user" e "assistant" con testo non vuoto,
 * gli ultimi 12, ciascuno tagliato a 2000 caratteri.
 * @param {unknown} h - Cronologia ricevuta (potrebbe avere qualunque forma).
 * @returns {{ role: string, content: string }[]}
 */
export function cleanHistory(h) {
  return (Array.isArray(h) ? h : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
}

/**
 * Normalizza e limita i campi delle finestre olografiche prima di salvarle:
 * massimo 60 finestre, testi tagliati, numeri riportati in intervalli sensati.
 * @param {unknown} rawList - Lista ricevuta (potrebbe essere sbagliata).
 * @returns {object[]}
 */
export function sanitizeWindows(rawList) {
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

// ----------------------------------------------------------------------------
// Strumento "add_event": aggiungere un impegno
// ----------------------------------------------------------------------------

/**
 * Controlla gli argomenti dello strumento `add_event` scelti dall'AI.
 *  - titolo: pulito, massimo 140 caratteri, "Impegno" se vuoto;
 *  - data: deve essere YYYY-MM-DD, esistere davvero (niente 31 febbraio) e
 *    cadere tra il 2000 e il 2100;
 *  - ora: vuota (tutto il giorno) oppure HH:MM valida;
 *  - durata: da 1 a 1440 minuti, 60 se manca o non ha senso.
 *
 * @param {unknown} argomenti - Gli argomenti già letti dal JSON dell'AI.
 * @returns {{ ok: true, evento: { title: string, start: string, allDay: boolean, minutes: number }, inizio: Date }
 *          | { ok: false, messaggio: string }}
 *   In caso di errore `messaggio` è una frase che l'AI leggerà e userà per
 *   chiedere di nuovo il dato mancante.
 */
export function validaNuovoImpegno(argomenti) {
  const a = argomenti && typeof argomenti === "object" ? argomenti : {};

  const title = String(a.title ?? "").replace(/\s+/g, " ").trim().slice(0, 140) || "Impegno";

  const dataTesto = String(a.date ?? "").trim();
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataTesto);
  if (!d) return { ok: false, messaggio: "Data non valida: chiedi di nuovo il giorno." };
  const anno = Number(d[1]);
  const mese = Number(d[2]);
  const giorno = Number(d[3]);
  const prova = new Date(anno, mese - 1, giorno);
  const esiste = prova.getFullYear() === anno && prova.getMonth() === mese - 1 && prova.getDate() === giorno;
  if (!esiste || anno < 2000 || anno > 2100) {
    return { ok: false, messaggio: "Data non valida: chiedi di nuovo il giorno." };
  }

  const oraTesto = String(a.time ?? "").trim();
  const allDay = oraTesto === "";
  let ore = 0;
  let minuti = 0;
  if (!allDay) {
    const t = /^(\d{1,2}):(\d{2})$/.exec(oraTesto);
    ore = t ? Number(t[1]) : NaN;
    minuti = t ? Number(t[2]) : NaN;
    if (!t || ore > 23 || minuti > 59) {
      return { ok: false, messaggio: "Ora non valida: chiedi di nuovo l'orario." };
    }
  }

  let durata = Number(a.minutes);
  if (!Number.isFinite(durata) || durata <= 0) durata = 60;
  durata = Math.min(1440, Math.max(1, Math.round(durata)));

  const inizio = new Date(anno, mese - 1, giorno, ore, minuti, 0);
  return { ok: true, evento: { title, start: inizio.toISOString(), allDay, minutes: durata }, inizio };
}

// ----------------------------------------------------------------------------
// Strumento "delete_event": cancellare un impegno (con conferma a voce)
// ----------------------------------------------------------------------------

/**
 * Cerca nell'elenco l'impegno che l'utente vuole cancellare.
 *  - titolo vuoto → "vuoto" (prima si cancellava il primo impegno a caso!);
 *  - un solo titolo identico, oppure un solo titolo che lo contiene → "uno";
 *  - nessuno → "nessuno";
 *  - più possibilità → "molti" (con i primi titoli, per chiedere quale).
 * @param {{ title?: string }[]} eventi - Gli impegni aggiunti a voce.
 * @param {unknown} titolo - Il testo cercato.
 * @returns {{ tipo: "vuoto" } | { tipo: "nessuno" } | { tipo: "uno", indice: number } | { tipo: "molti", titoli: string[] }}
 */
export function cercaImpegno(eventi, titolo) {
  const q = String(titolo ?? "").trim().toLowerCase();
  if (!q) return { tipo: "vuoto" };

  const candidati = eventi
    .map((e, indice) => ({ e, indice }))
    .filter((x) => typeof x.e?.title === "string");

  const identici = candidati.filter((x) => x.e.title.toLowerCase() === q);
  if (identici.length === 1) return { tipo: "uno", indice: identici[0].indice };

  const simili = candidati.filter((x) => x.e.title.toLowerCase().includes(q));
  if (simili.length === 1) return { tipo: "uno", indice: simili[0].indice };
  if (simili.length === 0) return { tipo: "nessuno" };
  return { tipo: "molti", titoli: simili.slice(0, 5).map((x) => x.e.title) };
}

/**
 * Dice se una frase dell'utente è una conferma breve ("sì", "certo", "ok",
 * "va bene", "cancellalo"...). Frasi lunghe NON contano: devono essere risposte secche.
 * @param {unknown} testo - Ultima frase detta o scritta dall'utente.
 * @returns {boolean}
 */
export function isConferma(testo) {
  const t = String(testo ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // toglie gli accenti: "sì" diventa "si"
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t || t.length > 40) return false;
  return /^(si|certo|conferma|confermo|ok|okay|va bene|procedi|esatto|assolutamente|cancellalo|cancellala|eliminalo|eliminala|fallo|pure|vai)( (pure|grazie|cancella|cancellalo|elimina|certo|confermo|signore|jarvis))*$/.test(t);
}

/**
 * Crea il "gestore" che impone la conferma a voce prima di cancellare.
 *
 * Come funziona:
 *  1. L'AI chiama `delete_event`: il gestore risponde "chiedi" e si ricorda
 *     quale impegno era in discussione (per 3 minuti).
 *  2. L'AI chiede conferma a voce all'utente.
 *  3. Se l'utente risponde con una conferma breve e l'AI richiama `delete_event`
 *     per lo STESSO impegno, il gestore risponde "cancella".
 *
 * La conferma si legge dal messaggio vero dell'utente, NON da un parametro
 * deciso dall'AI: un testo malevolo nel calendario non può "confermare" al posto tuo.
 *
 * @param {{ durataMs?: number, ora?: () => number }} [opzioni] - `ora` serve ai test.
 */
export function creaGestoreCancellazione({ durataMs = 180_000, ora = () => Date.now() } = {}) {
  let pendente = null; // { chiave, scadenza }
  const chiaveDi = (e) => String(e.id ?? e.title);

  return {
    /**
     * @param {{ id?: string, title: string }[]} eventi - Impegni aggiunti a voce.
     * @param {unknown} titolo - Cosa cancellare, come l'ha scritto l'AI.
     * @param {unknown} messaggioUtente - L'ultima frase dell'utente.
     * @returns {{ tipo: "vuoto" | "nessuno" } | { tipo: "molti", titoli: string[] }
     *          | { tipo: "chiedi", evento: object } | { tipo: "cancella", indice: number, evento: object }}
     */
    gestisci(eventi, titolo, messaggioUtente) {
      const trovato = cercaImpegno(eventi, titolo);
      if (trovato.tipo !== "uno") return trovato;

      const evento = eventi[trovato.indice];
      const chiave = chiaveDi(evento);
      const confermato = pendente && pendente.chiave === chiave && ora() <= pendente.scadenza && isConferma(messaggioUtente);
      if (confermato) {
        pendente = null;
        return { tipo: "cancella", indice: trovato.indice, evento };
      }
      pendente = { chiave, scadenza: ora() + durataMs };
      return { tipo: "chiedi", evento };
    },
  };
}
