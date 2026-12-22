// ============================================================================
// interfaccia.js — Disegno sicuro di liste nella pagina (browser e test)
// ============================================================================
// Perché esiste: scrivere dati esterni (il titolo di un impegno del calendario,
// il nome di un modello Ollama) dentro la pagina con `innerHTML` è pericoloso:
// se il testo contiene del codice HTML, il browser lo ESEGUE (attacco "XSS").
// Un invito di calendario chiamato `<img src=x onerror=...>` farebbe partire
// codice dentro la pagina di Jarvis.
//
// Regola del progetto: i dati esterni si inseriscono SOLO con `textContent`
// (che tratta tutto come semplice testo) e `createElement`. Mai con `innerHTML`.
//
// Le funzioni ricevono `doc` (di solito `document`) come parametro: così i test
// possono passare un "finto documento" e verificare cosa viene creato.
// ============================================================================

/**
 * Disegna la lista degli impegni di oggi dentro un elemento <ol>.
 * @param {HTMLElement} lista - L'elemento che contiene gli impegni (#agenda).
 * @param {{ time?: string, title?: string }[]} voci - Gli impegni da mostrare.
 * @param {Document} [doc] - Il documento usato per creare gli elementi.
 */
export function disegnaAgenda(lista, voci, doc = document) {
  if (!lista) return;
  if (!Array.isArray(voci) || !voci.length) {
    const vuoto = doc.createElement("li");
    vuoto.className = "empty";
    vuoto.textContent = "Nessun impegno registrato per oggi.";
    lista.replaceChildren(vuoto);
    return;
  }
  const righe = voci.map((ev) => {
    const riga = doc.createElement("li");
    const ora = doc.createElement("time");
    ora.textContent = String(ev?.time || "Giorno");
    const titolo = doc.createElement("span");
    titolo.textContent = String(ev?.title ?? "");
    riga.append(ora, titolo);
    return riga;
  });
  lista.replaceChildren(...righe);
}

/**
 * Riempie il menu a tendina dei modelli Ollama.
 * @param {HTMLSelectElement} menu - L'elemento <select> (#ollamaModel).
 * @param {string[]} modelli - Nomi dei modelli installati (vengono da Ollama: non fidati).
 * @param {string} [corrente] - Il modello da preselezionare.
 * @param {Document} [doc] - Il documento usato per creare gli elementi.
 */
export function riempiModelli(menu, modelli, corrente = "", doc = document) {
  if (!menu) return;
  if (!Array.isArray(modelli) || !modelli.length) {
    const nessuno = doc.createElement("option");
    nessuno.value = "";
    nessuno.textContent = "Nessun modello Ollama trovato";
    menu.replaceChildren(nessuno);
    return;
  }
  const opzioni = modelli.map((nome) => {
    const opzione = doc.createElement("option");
    opzione.value = String(nome);
    opzione.textContent = String(nome);
    opzione.selected = String(nome) === corrente;
    return opzione;
  });
  menu.replaceChildren(...opzioni);
}
