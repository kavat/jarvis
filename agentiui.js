// ============================================================================
// agentiui.js — il contenuto della finestra olografica «AGENTI»
// ============================================================================
// Disegna la squadra: per ogni agente nome, ruolo, AI usata, stato, compito attuale, avanzamento e
// ultime azioni; le domande che aspettano una risposta; la bacheca condivisa e il riepilogo della missione.
// Tutto il testo che arriva dal server passa da textContent (mai innerHTML).
// ============================================================================

const ETICHETTE = {
  lavora: "AL LAVORO",
  "attesa-utente": "ASPETTA TE",
  finito: "FINITO",
  errore: "ERRORE",
  "attesa-crediti": "ATTESA CREDITI",
  fermo: "IN PAUSA",
  inattivo: "FERMO",
};

const el = (tag, cls, testo) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (testo !== undefined) e.textContent = testo;
  return e;
};

const oraBreve = (t) => (t ? new Date(t).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "");
const nomeModello = (b) => {
  const m = String(b?.model || "");
  return m ? m.split("/").pop().slice(0, 28) : "auto";
};

/** Contenuto statico della finestra (form «nuova missione» + lista che si ridisegna). */
export function preparaFinestraAgenti(radice, azioni) {
  radice.classList.add("agenti-corpo");
  radice.replaceChildren();

  const form = el("form", "ag-form");
  const campo = el("input", "ag-input");
  campo.type = "text";
  campo.placeholder = "Obiettivo della squadra… (o di' «crea una squadra di 3 agenti per…»)";
  campo.maxLength = 600;
  const n = el("input", "ag-n");
  n.type = "number"; n.min = "1"; n.max = "8"; n.value = "3"; n.title = "Quanti agenti";
  const vai = el("button", "ag-btn", "AVVIA");
  vai.type = "submit";
  form.append(campo, n, vai);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const ob = campo.value.trim();
    if (!ob) return;
    vai.disabled = true;
    try { await azioni.nuovaMissione(ob, Number(n.value) || 3); campo.value = ""; }
    finally { vai.disabled = false; }
  });

  const msg = el("div", "ag-msg");
  const lista = el("div", "ag-lista");
  radice.append(form, msg, lista);
  // I tasti non devono far partire i comandi da tastiera dell'interfaccia
  radice.addEventListener("keydown", (e) => e.stopPropagation());

  return {
    messaggio(t) { msg.textContent = t || ""; },
    /** Ridisegna la lista. Se l'utente sta scrivendo in un campo, si aspetta il prossimo giro. */
    aggiorna(stato) {
      if (lista.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
      lista.replaceChildren(...disegna(stato, azioni));
    },
  };
}

function disegna(stato, azioni) {
  const out = [];
  const agenti = stato?.agenti || [];
  const missioni = (stato?.missioni || []).slice(-3).reverse();

  for (const m of missioni) {
    const box = el("div", `ag-missione m-${m.stato}`);
    box.append(el("div", "ag-m-titolo", `MISSIONE · ${String(m.stato).toUpperCase()}`));
    box.append(el("div", "ag-m-testo", m.obiettivo));
    if (m.riepilogo) box.append(el("div", "ag-m-riep", m.riepilogo));
    if (m.stato === "attiva") {
      const b = el("button", "ag-btn small", "ANNULLA MISSIONE");
      b.type = "button";
      b.addEventListener("click", () => azioni.annullaMissione(m.id));
      box.append(b);
    }
    if (m.bacheca?.length) {
      const d = el("details", "ag-bacheca");
      d.append(el("summary", "", `BACHECA (${m.bacheca.length})`));
      for (const n of m.bacheca) d.append(el("div", "ag-nota", `${n.da}: ${n.testo}`));
      box.append(d);
    }
    out.push(box);
  }

  if (!agenti.length) {
    out.push(el("div", "ag-vuoto", "Nessun agente. Dichiara un obiettivo qui sopra, oppure di': «Jarvis, crea una squadra di 3 agenti per…»."));
    return out;
  }

  for (const a of agenti) {
    const card = el("div", `ag-card s-${a.stato}`);
    const testa = el("div", "ag-testa");
    testa.append(el("span", "ag-nome", a.nome), el("span", "ag-stato", ETICHETTE[a.stato] || a.stato));
    card.append(testa);
    card.append(el("div", "ag-ruolo", `${a.ruolo} · AI: ${nomeModello(a.brain)}`));

    const barra = el("div", "ag-barra");
    const riempi = el("span");
    riempi.style.width = `${a.totale ? Math.round((a.fatti / a.totale) * 100) : 0}%`;
    barra.append(riempi);
    card.append(barra);
    if (a.errore) {
      const box = el("div", "ag-errore");
      box.append(el("div", "ag-err-titolo", `ERRORE${a.errore.tentativi ? ` · DOPO ${a.errore.tentativi} TENTATIVI` : ""} · ${oraBreve(a.errore.t).slice(0, 5)}`));
      box.append(el("div", "ag-err-testo", a.errore.testo));
      if (a.errore.compito) box.append(el("div", "ag-err-compito", `Compito fermo: ${a.errore.compito}`));
      card.append(box);
    }
    if (a.stato === "attesa-crediti" && a.riprovaAlle) card.append(el("div", "ag-compito", `Crediti finiti: riprovo alle ${oraBreve(a.riprovaAlle).slice(0, 5)} (o premi RIPRENDI)`));
    card.append(el("div", "ag-compito", a.compitoAttuale ? `${a.fatti}/${a.totale} · ${a.compitoAttuale}` : `${a.fatti}/${a.totale} compiti completati`));

    if (a.domanda) {
      const q = el("form", "ag-domanda");
      q.append(el("div", "ag-q", `Domanda: ${a.domanda.testo}`));
      const i = el("input", "ag-input");
      i.type = "text"; i.placeholder = "La tua risposta…"; i.maxLength = 600;
      const b = el("button", "ag-btn small", "INVIA");
      b.type = "submit";
      q.append(i, b);
      q.addEventListener("submit", (e) => {
        e.preventDefault();
        if (i.value.trim()) azioni.rispondi(a.domanda.id, i.value.trim());
      });
      card.append(q);
    }

    const fatti = a.compiti.filter((c) => c.stato === "fatto" && c.risultato);
    if (fatti.length) {
      const d = el("details", "ag-risultati");
      d.append(el("summary", "", `RISULTATI (${fatti.length})`));
      for (const c of fatti) d.append(el("div", "ag-nota", `${c.titolo}: ${c.risultato}`));
      card.append(d);
    }

    const log = el("div", "ag-log");
    for (const r of a.log.slice(-3)) log.append(el("div", "ag-riga", `${oraBreve(r.t)}  ${r.testo}`));
    card.append(log);

    const tasti = el("div", "ag-tasti");
    const bottone = (testo, fn) => {
      const b = el("button", "ag-btn small", testo);
      b.type = "button";
      b.addEventListener("click", fn);
      tasti.append(b);
    };
    if (["lavora", "attesa-utente", "attesa-crediti"].includes(a.stato)) bottone("PAUSA", () => azioni.ferma(a.id));
    if (["fermo", "errore", "inattivo", "attesa-crediti"].includes(a.stato)) bottone("RIPRENDI", () => azioni.riprendi(a.id));
    bottone("ELIMINA", () => azioni.elimina(a.id));
    card.append(tasti);
    out.push(card);
  }
  return out;
}
