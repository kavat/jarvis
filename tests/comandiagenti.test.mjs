import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiComandoAgenti as L, siNo, leggiRispostaAgente, riepilogoVocale, rigaAgenti } from "../comandiagenti.js";

test("squadra e missione: numero, obiettivo con maiuscole e accenti conservati", () => {
  assert.deepEqual(L("Crea una squadra di 3 agenti per preparare un piano di studio"), { tipo: "missione", n: 3, obiettivo: "preparare un piano di studio" });
  assert.deepEqual(L("jarvis, forma un team di quattro agenti per studiare la città di Roma."), { tipo: "missione", n: 4, obiettivo: "studiare la città di Roma" });
  assert.deepEqual(L("crea due agenti per scrivere un racconto"), { tipo: "missione", n: 2, obiettivo: "scrivere un racconto" });
  assert.equal(L("crea 20 agenti per tutto").n, 8); // mai più di 8
  assert.deepEqual(L("nuova missione: organizzare una gita a Firenze"), { tipo: "missione", n: 3, obiettivo: "organizzare una gita a Firenze" });
});

test("agente singolo con o senza nome", () => {
  assert.deepEqual(L("crea un agente chiamato Luca per riassumere la storia di Roma"), { tipo: "agente", nome: "Luca", compito: "riassumere la storia di Roma" });
  assert.deepEqual(L("crea un agente per tradurre il testo"), { tipo: "agente", nome: "", compito: "tradurre il testo" });
});

test("gestione: elimina, ferma, riprendi (per nome o numero) e le versioni «tutti»", () => {
  assert.deepEqual(L("elimina l'agente Luca"), { tipo: "elimina", agente: "Luca" });
  assert.deepEqual(L("ferma l'agente 2"), { tipo: "ferma", agente: "2" });
  assert.deepEqual(L("riprendi l'agente luca"), { tipo: "riprendi", agente: "luca" });
  assert.deepEqual(L("elimina tutti gli agenti"), { tipo: "eliminaTutti" });
  assert.deepEqual(L("ferma tutti gli agenti"), { tipo: "fermaTutti" });
  assert.deepEqual(L("riattiva gli agenti"), { tipo: "riprendiTutti" });
  assert.deepEqual(L("annulla la missione"), { tipo: "annullaMissione" });
});

test("stato e finestra", () => {
  for (const f of ["a che punto sono gli agenti", "come stanno gli agenti", "cosa stanno facendo gli agenti", "stato degli agenti"]) assert.equal(L(f)?.tipo, "stato", f);
  assert.equal(L("apri gli agenti").tipo, "apri");
  assert.equal(L("mostra la squadra").tipo, "apri");
  assert.equal(L("chiudi la finestra degli agenti").tipo, "chiudi");
});

test("frasi che non c'entrano restano libere per gli altri comandi", () => {
  for (const f of ["che ore sono", "riproduci musica", "chiama Mario", "apri finestra appunti", "chiudi la finestra", "chi è l'agente 007 nei film", "ferma il video", "crea un evento domani"]) assert.equal(L(f), null, f);
});

test("conferme e risposte alle domande degli agenti", () => {
  assert.equal(siNo("sì, procedi"), "si");
  assert.equal(siNo("no lascia stare"), "no");
  assert.equal(siNo("boh"), null);
  assert.deepEqual(leggiRispostaAgente("più tardi"), { tipo: "rimanda" });
  assert.deepEqual(leggiRispostaAgente("rispondi: a Roma, in primavera"), { tipo: "risposta", testo: "a Roma, in primavera" });
  assert.deepEqual(leggiRispostaAgente("Per Milano"), { tipo: "risposta", testo: "Per Milano" });
  assert.equal(leggiRispostaAgente("  ").tipo, "vuota");
});

test("riepilogo a voce", () => {
  assert.match(riepilogoVocale({ agenti: [] }, "signore"), /Non ci sono agenti/);
  const r = riepilogoVocale({
    agenti: [{ nome: "Ugo", stato: "lavora", compitoAttuale: "cercare dati" }, { nome: "Zoe", stato: "attesa-utente" }, { nome: "Ada", stato: "finito" }],
    missioni: [{ stato: "attiva", obiettivo: "fare il piano" }],
  });
  assert.match(r, /Ho 3 agenti/);
  assert.match(r, /1 in attesa di una tua risposta/);
  assert.match(r, /Missione: fare il piano/);
  assert.match(r, /Ugo: cercare dati/);
  const e = riepilogoVocale({ agenti: [{ nome: "Ada", stato: "errore", errore: { testo: "l'AI non risponde (ECONNREFUSED)" } }], missioni: [] }, "signore");
  assert.match(e, /Ada è fermo per un errore: l'AI non risponde \(ECONNREFUSED\)/);
});

test("riga AGENTI della diagnostica", () => {
  assert.equal(rigaAgenti({ agenti: [] }), "NON ESISTONO");
  assert.equal(rigaAgenti(null), "NON ESISTONO");
  assert.equal(rigaAgenti({ agenti: [{ stato: "lavora" }, { stato: "lavora" }, { stato: "attesa-utente" }, { stato: "errore" }] }), "4 · 2 AL LAVORO · 1 ASPETTA TE · 1 IN ERRORE");
});
