// ============================================================================
// lib/scrittura.mjs — Lettura e scrittura "a prova di guasto" dei file di dati
// ============================================================================
// Perché esiste: scrivere un file direttamente (`writeFile`) lo svuota prima di
// riempirlo. Se il programma si ferma a metà (blackout, chiusura del terminale,
// disco pieno) il file resta troncato e i dati sono persi.
//
// Qui si usa il metodo "file temporaneo + rinomina":
//   1. si scrive tutto in un file temporaneo accanto a quello vero;
//   2. solo quando è completo, lo si rinomina sopra al file vero.
// La rinomina è un'operazione "tutto o niente": chi legge vede sempre o la
// versione vecchia intera, o quella nuova intera, mai una via di mezzo.
// ============================================================================

import { readFile, writeFile, rename, copyFile, unlink } from "node:fs/promises";

// Una "coda" per ogni file: le scritture sullo stesso file avvengono una dopo
// l'altra, nell'ordine in cui sono state richieste (così l'ultima vince sempre).
const code = new Map();

/**
 * Scrive un file in modo atomico (vedi spiegazione in cima al file).
 * @param {string} file - Percorso del file da scrivere.
 * @param {string|Buffer} dati - Contenuto (testo oppure dati binari, es. un mp3).
 * @param {{ riservato?: boolean }} [opzioni] - `riservato: true` crea il file
 *   leggibile solo dal proprietario (permessi 0o600): per chiavi e segreti.
 * @returns {Promise<void>}
 */
export function scriviFileSicuro(file, dati, { riservato = false } = {}) {
  const precedente = code.get(file) || Promise.resolve();
  const prossima = precedente
    .catch(() => {}) // un errore precedente non deve bloccare le scritture successive
    .then(async () => {
      const temporaneo = `${file}.${process.pid}.${Date.now()}.tmp`;
      try {
        await writeFile(temporaneo, dati, riservato ? { mode: 0o600 } : undefined);
        await rename(temporaneo, file);
      } catch (errore) {
        await unlink(temporaneo).catch(() => {}); // pulizia del file temporaneo
        throw errore;
      }
    });
  code.set(file, prossima);
  // Quando la coda si svuota, togliamo la voce dalla mappa per non farla crescere.
  prossima
    .finally(() => {
      if (code.get(file) === prossima) code.delete(file);
    })
    .catch(() => {});
  return prossima;
}

/**
 * Scrive un oggetto come JSON leggibile (indentato), in modo atomico.
 * L'oggetto viene "fotografato" subito (JSON.stringify) così le modifiche
 * fatte dopo la chiamata non finiscono per sbaglio nel file.
 * @param {string} file
 * @param {unknown} dati
 * @param {{ riservato?: boolean }} [opzioni]
 */
export function scriviJsonSicuro(file, dati, opzioni) {
  return scriviFileSicuro(file, JSON.stringify(dati, null, 2), opzioni);
}

/**
 * Legge un file JSON senza mai perdere dati in silenzio.
 *
 *  - File assente: restituisce il valore predefinito (è normale al primo avvio).
 *  - File illeggibile o con una forma sbagliata: ne salva una COPIA accanto
 *    all'originale (nome `...danneggiato-<data>.bak`), avvisa nel log, e solo
 *    allora restituisce il valore predefinito. I dati vecchi restano recuperabili.
 *
 * @param {string} file - Percorso del file JSON.
 * @param {unknown} predefinito - Valore da usare se il file manca o è guasto.
 * @param {{ tipo?: "oggetto"|"lista", etichetta?: string }} [opzioni]
 *   `tipo` dice che forma deve avere il JSON; `etichetta` è il nome mostrato nel log.
 * @returns {Promise<{ valore: unknown, danneggiato: boolean, copia: string|null }>}
 */
export async function leggiJsonSicuro(file, predefinito, { tipo = "oggetto", etichetta = file } = {}) {
  let testo;
  try {
    testo = await readFile(file, "utf8");
  } catch (errore) {
    if (errore.code === "ENOENT") return { valore: predefinito, danneggiato: false, copia: null };
    throw errore; // un errore diverso (permessi, ecc.) va mostrato, non nascosto
  }

  let valore;
  let motivo = "";
  try {
    valore = JSON.parse(testo);
    const giusto = tipo === "lista" ? Array.isArray(valore) : valore !== null && typeof valore === "object" && !Array.isArray(valore);
    if (!giusto) motivo = `il contenuto non è ${tipo === "lista" ? "una lista" : "un oggetto"}`;
  } catch (errore) {
    motivo = errore.message;
  }
  if (!motivo) return { valore, danneggiato: false, copia: null };

  // File guasto: lo mettiamo al sicuro prima che qualcuno lo sovrascriva.
  const copia = `${file}.danneggiato-${Date.now()}.bak`;
  await copyFile(file, copia).catch(() => {});
  console.warn(`[dati] ${etichetta} è illeggibile (${motivo}). Ne ho salvato una copia in ${copia} e riparto da valori vuoti.`);
  return { valore: predefinito, danneggiato: true, copia };
}
