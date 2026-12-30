// ============================================================================
// comandiagenti.js — i comandi vocali per la squadra di agenti
// ============================================================================
// Funzioni pure (si provano con tests/comandiagenti.test.mjs). Esempi:
//   «crea una squadra di 3 agenti per preparare un piano di studio»  → { tipo: "missione", n: 3, obiettivo }
//   «crea un agente chiamato Luca per riassumere la storia di Roma»  → { tipo: "agente", nome, compito }
//   «ferma l'agente 2» · «riprendi l'agente Luca» · «elimina l'agente Luca» · «elimina tutti gli agenti»
//   «a che punto sono gli agenti» · «apri gli agenti» · «chiudi gli agenti» · «annulla la missione»
// ============================================================================

const NUMERI = { un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8 };

const pulisciFine = (t) => String(t || "").replace(/[\s.!?,;:]+$/, "").trim();
const norm = (t) =>
  String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

const numero = (t) => {
  const s = String(t || "").toLowerCase();
  return /^\d+$/.test(s) ? Number(s) : NUMERI[s] || 0;
};

const NUM = "(\\d{1,2}|un|uno|una|due|tre|quattro|cinque|sei|sette|otto)";
const VERBO_CREA = "(?:crea|creami|forma|formami|prepara|metti\\s+insieme|avvia|lancia|organizza|coordina)";
const PER = "(?:per|che\\s+(?:possano|debbano|devono)|con\\s+l[' ]?obiettivo\\s+di|con\\s+obiettivo|con\\s+lo\\s+scopo\\s+di|per\\s+riuscire\\s+a)";

const RE_SQUADRA = new RegExp(`^(?:jarvis[ ,]+)?${VERBO_CREA}\\s+(?:una\\s+|un\\s+|la\\s+|il\\s+)?(?:squadra|team|gruppo)\\s+(?:di\\s+)?${NUM}?\\s*agent[ei]?\\s+${PER}\\s+(.+)$`, "i");
const RE_N_AGENTI = new RegExp(`^(?:jarvis[ ,]+)?${VERBO_CREA}\\s+${NUM}\\s+agent[ei]\\s+${PER}\\s+(.+)$`, "i");
const RE_MISSIONE = /^(?:jarvis[ ,]+)?(?:nuova\s+missione|missione|il\s+nostro\s+obiettivo\s+e|obiettivo\s+della\s+squadra|obiettivo)\s*[:,-]?\s+(.+)$/i;
const RE_AGENTE = new RegExp(`^(?:jarvis[ ,]+)?(?:crea|creami|aggiungi|nuovo|fai\\s+partire|avvia)\\s+(?:un\\s+|l[' ]?)?(?:nuovo\\s+)?agente(?:\\s+(?:chiamato|di\\s+nome|detto))?\\s*([a-zàèéìòù0-9]+)?\\s+(?:${PER}|con\\s+il\\s+compito\\s+di|con\\s+compito|incaricato\\s+di|che\\s+(?:si\\s+occupi\\s+di|faccia))\\s+(.+)$`, "i");

const RIF = "(?:(?:l[' ]?|lo\\s+|il\\s+)?agente\\s+)([a-zàèéìòù0-9]+(?:\\s+[0-9]+)?)";
const RE_ELIMINA = new RegExp(`^(?:jarvis[ ,]+)?(?:elimina|cancella|rimuovi|licenzia|togli)\\s+${RIF}$`, "i");
const RE_FERMA = new RegExp(`^(?:jarvis[ ,]+)?(?:ferma|sospendi|metti\\s+in\\s+pausa|blocca)\\s+${RIF}$`, "i");
const RE_RIPRENDI = new RegExp(`^(?:jarvis[ ,]+)?(?:riprendi|riattiva|fai\\s+ripartire|rimetti\\s+al\\s+lavoro)\\s+${RIF}$`, "i");

const TUTTI = "(?:tutti\\s+gli\\s+agenti|tutta\\s+la\\s+squadra|la\\s+squadra|gli\\s+agenti)";
const RE_ELIMINA_TUTTI = new RegExp(`^(?:jarvis[ ,]+)?(?:elimina|cancella|rimuovi|licenzia)\\s+${TUTTI}$`, "i");
const RE_FERMA_TUTTI = new RegExp(`^(?:jarvis[ ,]+)?(?:ferma|sospendi|metti\\s+in\\s+pausa|blocca)\\s+${TUTTI}$`, "i");
const RE_RIPRENDI_TUTTI = new RegExp(`^(?:jarvis[ ,]+)?(?:riprendi|riattiva|fai\\s+ripartire|rimetti\\s+al\\s+lavoro)\\s+${TUTTI}$`, "i");

const RE_ANNULLA = /^(?:jarvis[ ,]+)?(?:annulla|interrompi|abbandona|chiudi)\s+(?:la\s+|l[' ]?)?missione$/i;
const RE_STATO = /^(?:jarvis[ ,]+)?(?:come\s+stanno|a\s+che\s+punto\s+(?:sono|e|siamo\s+con)|cosa\s+stanno\s+facendo|stato\s+d(?:egli|ella)|che\s+fanno|novita\s+(?:dagli|sugli|dalla))\s+(?:(?:gli\s+)?agenti|(?:la\s+)?(?:missione|squadra))$/i;
const RE_APRI = /^(?:jarvis[ ,]+)?(?:apri|mostra|fammi\s+vedere|visualizza)\s+(?:la\s+finestra\s+(?:degli\s+|della\s+)?)?(?:(?:gli\s+)?agenti|(?:la\s+)?squadra)$/i;
const RE_CHIUDI = /^(?:jarvis[ ,]+)?(?:chiudi|nascondi)\s+(?:la\s+finestra\s+(?:degli\s+|della\s+)?)?(?:(?:gli\s+)?agenti|(?:la\s+)?squadra)$/i;

// Le frasi dell'utente arrivano dal microfono: tolgo gli accenti solo per confrontare, ma l'obiettivo resta com'è stato detto.
const senzaAccenti = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * @param {string} testo  frase dell'utente
 * @returns {null | {tipo:string, ...}}  il comando riconosciuto, o null se non riguarda gli agenti
 */
export function leggiComandoAgenti(testo) {
  const originale = pulisciFine(testo);
  if (!originale) return null;
  const t = senzaAccenti(originale).replace(/\s+/g, " ");
  const taglia = (m, i) => pulisciFine(originale.slice(originale.length - (t.length - t.indexOf(m[i], m.index ?? 0)))) || pulisciFine(m[i]);
  let m;

  if ((m = RE_ELIMINA_TUTTI.exec(t))) return { tipo: "eliminaTutti" };
  if ((m = RE_FERMA_TUTTI.exec(t))) return { tipo: "fermaTutti" };
  if ((m = RE_RIPRENDI_TUTTI.exec(t))) return { tipo: "riprendiTutti" };
  if (RE_ANNULLA.test(t)) return { tipo: "annullaMissione" };
  if (RE_APRI.test(t)) return { tipo: "apri" };
  if (RE_CHIUDI.test(t)) return { tipo: "chiudi" };
  if (RE_STATO.test(t)) return { tipo: "stato" };

  if ((m = RE_AGENTE.exec(t))) {
    const nome = m[1] && !/^(?:per|che|con|incaricato)$/i.test(m[1]) ? m[1] : "";
    return { tipo: "agente", nome: nome ? nome[0].toUpperCase() + nome.slice(1) : "", compito: taglia(m, 2) };
  }
  if ((m = RE_SQUADRA.exec(t)) || (m = RE_N_AGENTI.exec(t))) {
    const n = numero(m[1]) || 3;
    return { tipo: "missione", n: Math.max(1, Math.min(n, 8)), obiettivo: taglia(m, 2) };
  }
  if ((m = RE_ELIMINA.exec(t))) return { tipo: "elimina", agente: m[1] };
  if ((m = RE_FERMA.exec(t))) return { tipo: "ferma", agente: m[1] };
  if ((m = RE_RIPRENDI.exec(t))) return { tipo: "riprendi", agente: m[1] };
  if ((m = RE_MISSIONE.exec(t))) return { tipo: "missione", n: 3, obiettivo: taglia(m, 1) };
  return null;
}

/** «sì» / «no» per le conferme (eliminare tutti gli agenti, annullare la missione). */
export function siNo(testo) {
  const t = norm(testo);
  if (/^(?:no|annulla|lascia stare|lascia perdere|ferma|stop|non farlo|negativo)\b/.test(t)) return "no";
  if (/^(?:si|certo|ok|okay|conferma|confermo|procedi|fallo|va bene|elimina|cancella|esatto)\b/.test(t)) return "si";
  return null;
}

/**
 * Risposta dell'utente a una domanda di un agente.
 * «più tardi», «non ora», «salta» → rimanda (la domanda resta nella finestra); «rispondi X» / «la risposta è X» → X; altro → il testo intero.
 */
export function leggiRispostaAgente(testo) {
  const originale = pulisciFine(testo);
  const t = norm(originale);
  if (!t) return { tipo: "vuota" };
  if (/^(?:piu tardi|dopo|non ora|ora no|salta|rimanda|lascia stare|non lo so|ne parliamo dopo)$/.test(t)) return { tipo: "rimanda" };
  const m = /^(?:rispondi(?:gli|le)?|la\s+risposta\s+e|rispondigli\s+che|di(?:gli|ci)?\s+che|digli)\s*[:,-]?\s+(.+)$/i.exec(senzaAccenti(originale));
  if (m) return { tipo: "risposta", testo: pulisciFine(originale.slice(originale.length - m[1].length)) };
  return { tipo: "risposta", testo: originale };
}

/** La riga AGENTI del pannello diagnostico: «NON ESISTONO» oppure «3 · 2 AL LAVORO · 1 ASPETTA TE · 1 ERRORE». */
export function rigaAgenti(stato) {
  const ag = stato?.agenti || [];
  if (!ag.length) return "NON ESISTONO";
  const etichette = [["lavora", "AL LAVORO"], ["attesa-utente", "ASPETTA TE"], ["attesa-crediti", "ATTESA CREDITI"], ["fermo", "IN PAUSA"], ["inattivo", "FERMI"], ["finito", "FINITI"], ["errore", "IN ERRORE"]];
  const parti = etichette.map(([s, e]) => [ag.filter((a) => a.stato === s).length, e]).filter(([n]) => n).map(([n, e]) => `${n} ${e}`);
  return [String(ag.length), ...parti].join(" · ");
}

const STATI_PAROLE = { lavora: "sta lavorando", "attesa-utente": "aspetta una tua risposta", "attesa-crediti": "aspetta che tornino i crediti", finito: "ha finito", errore: "si è fermato per un errore", fermo: "è in pausa", inattivo: "è fermo" };

/** Frase da dire a voce sullo stato della squadra. `stato` è la risposta di GET /api/agenti. */
export function riepilogoVocale(stato, chi = "") {
  const ag = stato?.agenti || [];
  if (!ag.length) return `Non ci sono agenti al lavoro${chi ? `, ${chi}` : ""}.`;
  const conta = (s) => ag.filter((a) => a.stato === s).length;
  const parti = [];
  if (conta("lavora")) parti.push(`${conta("lavora")} al lavoro`);
  if (conta("attesa-utente")) parti.push(`${conta("attesa-utente")} in attesa di una tua risposta`);
  if (conta("finito")) parti.push(`${conta("finito")} ${conta("finito") === 1 ? "ha finito" : "hanno finito"}`);
  if (conta("attesa-crediti")) parti.push(`${conta("attesa-crediti")} in attesa perché i crediti delle AI sono finiti`);
  if (conta("fermo")) parti.push(`${conta("fermo")} in pausa`);
  if (conta("errore")) parti.push(`${conta("errore")} fermi per un errore`);
  const m = (stato.missioni || []).filter((x) => x.stato === "attiva").at(-1);
  const dettaglio = ag.filter((a) => a.stato === "lavora" && a.compitoAttuale).slice(0, 3).map((a) => `${a.nome}: ${a.compitoAttuale}`).join(". ");
  const guasti = ag.filter((a) => a.stato === "errore" && a.errore).slice(0, 3).map((a) => `${a.nome} è fermo per un errore: ${a.errore.testo}`).join(". ");
  return [`Ho ${ag.length} ${ag.length === 1 ? "agente" : "agenti"}: ${parti.join(", ")}.`, m ? `Missione: ${m.obiettivo}.` : "", dettaglio, guasti].filter(Boolean).join(" ");
}

export { STATI_PAROLE };
