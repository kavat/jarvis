import { test } from "node:test";
import assert from "node:assert/strict";
import { creaGestoreAgenti, estraiJson, leggiAzione, leggiPiano, pulisci } from "../lib/agenti.mjs";

const FAST = { pausaMs: 0 };
const disco = () => {
  let ultimo = null;
  return { carica: async () => (ultimo ? JSON.parse(JSON.stringify(ultimo)) : null), salva: async (s) => { ultimo = JSON.parse(JSON.stringify(s)); }, leggi: () => ultimo };
};
const piano = (...agenti) => JSON.stringify({ agenti });

test("estraiJson: trova l'oggetto anche tra chiacchiere e blocchi di codice", () => {
  assert.deepEqual(estraiJson('Certo!\n```json\n{"azione":"fine","testo":"ok {x}"}\n```'), { azione: "fine", testo: "ok {x}" });
  assert.equal(estraiJson("niente json qui"), null);
  assert.equal(estraiJson('{"rotto": '), null);
});

test("leggiAzione: azioni valide, testo libero come consegna, vuoto = null", () => {
  assert.equal(leggiAzione('{"azione":"domanda","testo":"Quale città?"}').azione, "domanda");
  assert.equal(leggiAzione('{"azione":"messaggio","a":"Ugo","testo":"ciao"}').a, "Ugo");
  const libero = leggiAzione("Ecco il risultato: 42");
  assert.equal(libero.azione, "fine");
  assert.equal(libero.testo, "Ecco il risultato: 42");
  assert.equal(leggiAzione("   "), null);
  assert.equal(leggiAzione('{"azione":"rm -rf /"}').azione, "fine"); // azioni sconosciute: mai eseguite, solo testo
});

test("leggiPiano: nomi unici, limite agenti, mai vuoto", () => {
  const p = leggiPiano(piano({ nome: "Ugo", compiti: ["a"] }, { nome: "ugo", compiti: ["b"] }, { nome: "Zoe", compiti: ["c"] }), "obiettivo", 2);
  assert.equal(p.length, 2);
  assert.notEqual(p[0].nome.toLowerCase(), p[1].nome.toLowerCase());
  const vuoto = leggiPiano("boh", "scrivi un piano", 3);
  assert.equal(vuoto.length, 1);
  assert.equal(vuoto[0].compiti[0], "scrivi un piano");
  assert.equal(pulisci("a\u0000b   c", 10), "ab c");
});

test("missione completa: piano, bacheca, domanda all'utente, risposta inoltrata, riepilogo", async () => {
  const d = disco();
  const viste = [];
  const g = creaGestoreAgenti({
    ...d, limiti: FAST,
    modelli: async () => ["modello-1", "modello-2"],
    ragiona: async ({ brain, system, user }) => {
      viste.push({ brain, system, user });
      if (system.includes("coordinatore di una squadra di agenti AI")) return piano({ nome: "Cerca", ruolo: "ricercatore", compiti: ["trova dati"] }, { nome: "Scrivi", ruolo: "redattore", compiti: ["scrivi il testo"] });
      if (system.includes("poche frasi chiare")) return "Missione riuscita.";
      if (system.includes("«Cerca»")) return user.includes("Passo 1 ") ? '{"azione":"nota","testo":"dato: 42"}' : '{"azione":"fine","testo":"trovato 42"}';
      if (system.includes("«Scrivi»")) {
        if (user.includes("RISPOSTE DELL'UTENTE")) return '{"azione":"fine","testo":"testo finale per Roma"}';
        if (user.includes("Passo 1 ")) return '{"azione":"nota","testo":"aspetto i dati"}';
        return '{"azione":"domanda","testo":"Per quale città?"}';
      }
      return "ok";
    },
  });
  await g.avvia();
  const r = await g.creaMissione({ obiettivo: "Prepara un testo", n: 2 });
  assert.equal(r.agenti.length, 2);
  assert.deepEqual(r.agenti.map((a) => a.modello), ["modello-1", "modello-2"]); // un'AI diversa per agente
  await g.attendi();

  let s = g.stato();
  const scrivi = s.agenti.find((a) => a.nome === "Scrivi");
  assert.equal(scrivi.stato, "attesa-utente");
  assert.equal(scrivi.domanda.testo, "Per quale città?");
  assert.equal(s.domandeAperte.length, 1);
  assert.ok(s.annunci.some((x) => x.tipo === "domanda"));
  assert.equal(s.agenti.find((a) => a.nome === "Cerca").stato, "finito");
  assert.equal(s.missioni[0].stato, "attiva"); // manca ancora Scrivi

  // L'agente Scrivi ha visto la nota di Cerca sulla bacheca
  assert.ok(viste.some((v) => v.system.includes("«Scrivi»") && v.user.includes("dato: 42")));

  g.rispondi(s.domandeAperte[0].id, "Roma");
  await g.attendi();
  s = g.stato();
  assert.equal(s.agenti.find((a) => a.nome === "Scrivi").stato, "finito");
  assert.equal(s.missioni[0].stato, "conclusa");
  assert.equal(s.missioni[0].riepilogo, "Missione riuscita.");
  assert.equal(s.domandeAperte.length, 0);
  assert.ok(s.annunci.some((x) => x.tipo === "missione"));
  assert.throws(() => g.rispondi("inesistente", "x"), /non trovata/);
});

test("dopo un riavvio del server i compiti riprendono da soli (e le domande restano in attesa)", async () => {
  const d = disco();
  let sblocca;
  const bloccata = new Promise((r) => (sblocca = r));
  const g1 = creaGestoreAgenti({
    ...d, limiti: FAST,
    ragiona: async ({ system, signal }) => {
      if (system.includes("coordinatore di una squadra di agenti AI")) return piano({ nome: "Ugo", compiti: ["fai A"] }, { nome: "Zoe", compiti: ["fai B"] });
      await new Promise((_, no) => signal?.addEventListener("abort", () => no(new Error("abort"))));
      await bloccata;
    },
  });
  await g1.avvia();
  await g1.creaMissione({ obiettivo: "x", n: 2 });
  await g1.spegni(); // come un riavvio: gli agenti restano «lavora» sul disco
  const salvato = d.leggi();
  assert.ok(salvato.agenti.every((a) => a.stato === "lavora"));

  const g2 = creaGestoreAgenti({
    ...d, limiti: FAST,
    ragiona: async ({ system }) => (system.includes("poche frasi chiare") ? "fatto" : '{"azione":"fine","testo":"risultato ripreso"}'),
  });
  await g2.avvia();
  await g2.attendi();
  const s = g2.stato();
  assert.ok(s.agenti.every((a) => a.stato === "finito"));
  assert.equal(s.missioni[0].stato, "conclusa");
  assert.ok(s.agenti[0].log.some((l) => /riprendo/.test(l.testo)));
});

test("ferma, riprendi, elimina e riferimenti «agente 2» / per nome", async () => {
  const g = creaGestoreAgenti({
    ...disco(), limiti: { ...FAST, pausaMs: 5 },
    ragiona: async ({ system, signal }) => {
      if (system.includes("coordinatore di una squadra di agenti AI")) return piano({ nome: "Ugo Rossi", compiti: ["a"] }, { nome: "Zoe", compiti: ["b"] });
      await new Promise((r) => setTimeout(r, 20));
      return '{"azione":"nota","testo":"vado avanti"}'; // non finisce mai da solo
    },
  });
  await g.avvia();
  await g.creaMissione({ obiettivo: "x", n: 2 });
  assert.equal(g.cerca("agente 2").nome, "Zoe");
  assert.equal(g.cerca("ugo").nome, "Ugo Rossi");
  assert.equal(g.cerca("nessuno"), null);
  assert.equal(g.ferma("zoe"), "Zoe");
  assert.equal(g.stato().agenti[1].stato, "fermo");
  assert.equal(g.riprendi("zoe"), "Zoe");
  assert.equal(g.stato().agenti[1].stato, "lavora");
  assert.equal(g.elimina("ugo"), "Ugo Rossi");
  assert.equal(g.stato().agenti.length, 1);
  assert.equal(g.annullaMissione(), "x");
  assert.equal(g.stato().missioni[0].stato, "annullata");
  assert.equal(g.eliminaTutti(), 1);
  await g.attendi();
  assert.equal(g.stato().agenti.length, 0);
});

test("limiti: massimo agenti, tetto di passi per compito e di chiamate per missione", async () => {
  const g = creaGestoreAgenti({
    ...disco(), limiti: { ...FAST, maxAgenti: 2, maxPassiCompito: 3 },
    ragiona: async ({ system }) => (system.includes("coordinatore di una squadra di agenti AI") ? piano({ nome: "A", compiti: ["x"] }, { nome: "B", compiti: ["y"] }, { nome: "C", compiti: ["z"] }) : '{"azione":"nota","testo":"ancora"}'),
  });
  await g.avvia();
  const r = await g.creaMissione({ obiettivo: "x", n: 5 });
  assert.equal(r.agenti.length, 2); // mai più di maxAgenti
  await assert.rejects(g.creaAgente({ compito: "altro" }), /già 2 agenti/);
  await g.attendi();
  const s = g.stato();
  assert.ok(s.agenti.every((a) => a.stato === "finito")); // dopo 3 passi il compito si chiude da solo
  assert.ok(s.agenti[0].compiti[0].risultato.includes("troppi passi"));
});

test("se l'AI non risponde: tre errori e l'agente si ferma avvisando; si può riprendere", async () => {
  let rotta = true;
  const g = creaGestoreAgenti({
    ...disco(), limiti: FAST,
    ragiona: async ({ system }) => {
      if (rotta) throw new Error("connessione rifiutata");
      return system.includes("poche frasi chiare") ? "ok" : '{"azione":"fine","testo":"ce l\'ho fatta"}';
    },
  });
  await g.avvia();
  await g.creaAgente({ nome: "Solo", compito: "qualcosa" });
  await g.attendi();
  let s = g.stato();
  assert.equal(s.agenti[0].stato, "errore");
  assert.ok(s.annunci.some((x) => x.tipo === "errore"));
  rotta = false;
  g.riprendi("solo");
  await g.attendi();
  assert.equal(g.stato().agenti[0].stato, "finito");
});

// ---------------------------------------------------------------- crediti finiti
import { eQuota } from "../lib/agenti.mjs";

test("eQuota: riconosce crediti/limiti finiti e non gli errori normali", () => {
  assert.ok(eQuota({ status: 429 }));
  assert.ok(eQuota({ status: 402 }));
  assert.ok(eQuota(new Error("FreeLLMAPI 503: no available providers")));
  assert.ok(eQuota(new Error("You exceeded your current quota")));
  assert.ok(!eQuota(new Error("AI troppo lenta")));
  assert.ok(!eQuota(new Error("fetch failed")));
});

test("crediti finiti su un'AI: l'agente passa a un'altra e lavora, senza contare errori", async () => {
  const usate = [];
  const g = creaGestoreAgenti({
    ...disco(), limiti: FAST,
    modelli: async () => ["ai-1", "ai-2", "ai-3"],
    ragiona: async ({ brain, system }) => {
      if (system.includes("poche frasi chiare")) return "ok";
      usate.push(brain.model);
      if (brain.model === "ai-1") throw Object.assign(new Error("429 quota"), { status: 429 });
      return '{"azione":"fine","testo":"fatto"}';
    },
  });
  await g.avvia();
  await g.creaAgente({ nome: "Solo", compito: "qualcosa" }); // prende ai-1
  await g.attendi();
  const a = g.stato().agenti[0];
  assert.equal(a.stato, "finito");
  assert.equal(a.brain.model, "ai-2"); // ha cambiato AI da solo
  assert.ok(a.log.some((l) => /ai-1 ha finito i crediti/.test(l.testo)));
  assert.deepEqual(usate.slice(0, 2), ["ai-1", "ai-2"]);
  assert.equal(g.stato().missioni[0].chiamate, 1); // il tentativo a vuoto non consuma il tetto della missione
});

test("crediti finiti su TUTTE le AI: l'agente aspetta, avvisa una volta, poi riprova da solo e finisce", async () => {
  let senzaCrediti = true;
  const g = creaGestoreAgenti({
    ...disco(), limiti: { ...FAST, attesaCreditiMs: [30] },
    modelli: async () => ["ai-1"],
    ragiona: async ({ system }) => {
      if (system.includes("poche frasi chiare")) return "ok";
      if (senzaCrediti) throw Object.assign(new Error("429"), { status: 429 });
      return '{"azione":"fine","testo":"fatto dopo l\'attesa"}';
    },
  });
  await g.avvia();
  await g.creaAgente({ nome: "Ugo", compito: "x" });
  await g.attendi();
  let s = g.stato();
  assert.equal(s.agenti[0].stato, "attesa-crediti");
  assert.ok(s.agenti[0].riprovaAlle > 0);
  assert.equal(s.missioni[0].stato, "attiva"); // la missione NON si chiude, i compiti non si perdono
  assert.equal(s.annunci.filter((x) => x.tipo === "crediti").length, 1);
  senzaCrediti = false;
  await new Promise((r) => setTimeout(r, 120)); // passa l'attesa
  await g.attendi();
  s = g.stato();
  assert.equal(s.agenti[0].stato, "finito");
  assert.equal(s.missioni[0].stato, "conclusa");
  assert.equal(s.annunci.filter((x) => x.tipo === "crediti").length, 1); // non si ripete l'avviso
});

test("in attesa crediti: PAUSA e RIPRENDI funzionano, e dopo un riavvio del server l'attesa riparte", async () => {
  const d = disco();
  const g1 = creaGestoreAgenti({ ...d, limiti: { ...FAST, attesaCreditiMs: [60_000] }, ragiona: async () => { throw Object.assign(new Error("429"), { status: 429 }); } });
  await g1.avvia();
  await g1.creaAgente({ nome: "Ugo", compito: "x" });
  await g1.attendi();
  assert.equal(g1.stato().agenti[0].stato, "attesa-crediti");
  await g1.spegni();
  assert.equal(d.leggi().agenti[0].stato, "attesa-crediti"); // salvato così com'è

  const g2 = creaGestoreAgenti({ ...d, limiti: FAST, ragiona: async ({ system }) => (system.includes("poche frasi chiare") ? "ok" : '{"azione":"fine","testo":"ok"}') });
  await g2.avvia(); // l'attesa era già scaduta? no (60 s): resta in attesa finché non la si riprende a mano
  assert.equal(g2.stato().agenti[0].stato, "attesa-crediti");
  assert.equal(g2.ferma("ugo"), "Ugo");
  assert.equal(g2.stato().agenti[0].stato, "fermo");
  assert.equal(g2.riprendi("ugo"), "Ugo");
  await g2.attendi();
  assert.equal(g2.stato().agenti[0].stato, "finito");
});

// ---------------------------------------------------------------- errore finale: motivo vero, in finestra e a voce
test("agente fermo per errore: il motivo vero resta salvato, è nello stato e viene annunciato; RIPRENDI lo azzera", async () => {
  let rotta = true;
  const g = creaGestoreAgenti({
    ...disco(), limiti: FAST,
    ragiona: async ({ system }) => {
      if (rotta) throw new Error("ECONNREFUSED 127.0.0.1:3001");
      return system.includes("poche frasi chiare") ? "ok" : '{"azione":"fine","testo":"ok"}';
    },
  });
  await g.avvia();
  await g.creaAgente({ nome: "Ugo", compito: "scrivere il testo" });
  await g.attendi();
  let s = g.stato();
  const a = s.agenti[0];
  assert.equal(a.stato, "errore");
  assert.match(a.errore.testo, /ECONNREFUSED/);
  assert.equal(a.errore.tentativi, 3);
  assert.equal(a.errore.compito, "scrivere il testo");
  const an = s.annunci.find((x) => x.tipo === "errore");
  assert.match(an.testo, /Ugo si è fermato dopo 3 tentativi/);
  assert.match(an.testo, /Motivo: .*ECONNREFUSED/);
  assert.match(s.missioni[0].riepilogo, /PROBLEMI: Ugo: .*ECONNREFUSED/);
  rotta = false;
  g.riprendi("ugo");
  assert.equal(g.stato().agenti[0].errore, null);
  await g.attendi();
  assert.equal(g.stato().agenti[0].stato, "finito");
});

test("crediti finiti troppe volte: alla fine l'agente si ferma con ERRORE e il motivo", async () => {
  const g = creaGestoreAgenti({
    ...disco(), limiti: { ...FAST, attesaCreditiMs: [5], maxAttese: 2 },
    modelli: async () => ["ai-1"],
    ragiona: async () => { throw Object.assign(new Error("429"), { status: 429 }); },
  });
  await g.avvia();
  await g.creaAgente({ nome: "Zoe", compito: "x" });
  for (let i = 0; i < 12 && g.stato().agenti[0].stato !== "errore"; i++) { await g.attendi(); await new Promise((r) => setTimeout(r, 20)); }
  const a = g.stato().agenti[0];
  assert.equal(a.stato, "errore");
  assert.match(a.errore.testo, /crediti delle AI sono rimasti finiti/);
  assert.equal(a.errore.tentativi, 2);
  assert.ok(g.stato().annunci.some((x) => x.tipo === "errore" && /Zoe/.test(x.testo)));
});

test("tetto di chiamate raggiunto: errore con il motivo scritto", async () => {
  const g = creaGestoreAgenti({
    ...disco(), limiti: { ...FAST, maxChiamateMissione: 2, maxPassiCompito: 50 },
    ragiona: async () => '{"azione":"nota","testo":"giro"}',
  });
  await g.avvia();
  await g.creaAgente({ nome: "Ada", compito: "x" });
  await g.attendi();
  const a = g.stato().agenti[0];
  assert.equal(a.stato, "errore");
  assert.match(a.errore.testo, /tetto di 2 chiamate/);
});
