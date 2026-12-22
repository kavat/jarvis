// Test di lib/validazione.mjs: controlli sui dati esterni e sugli strumenti dell'AI.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanHistory,
  sanitizeWindows,
  validaNuovoImpegno,
  cercaImpegno,
  isConferma,
  creaGestoreCancellazione,
} from "../lib/validazione.mjs";

// ---------------------------------------------------------------- cleanHistory
test("cleanHistory: tiene solo user/assistant con testo, ultimi 12, tagliati a 2000", () => {
  const lunga = "x".repeat(5000);
  const input = [
    { role: "system", content: "no" },
    { role: "user", content: "   " },
    { role: "user", content: 42 },
    null,
    ...Array.from({ length: 15 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` })),
    { role: "user", content: lunga },
  ];
  const out = cleanHistory(input);
  assert.equal(out.length, 12);
  assert.equal(out.at(-1).content.length, 2000);
  assert.ok(out.every((m) => m.role === "user" || m.role === "assistant"));
});

test("cleanHistory: input non valido → lista vuota", () => {
  assert.deepEqual(cleanHistory(undefined), []);
  assert.deepEqual(cleanHistory("ciao"), []);
});

// ------------------------------------------------------------- sanitizeWindows
test("sanitizeWindows: limita quantità, testi e dimensioni", () => {
  const molte = Array.from({ length: 100 }, (_, i) => ({ id: `w${i}` }));
  assert.equal(sanitizeWindows(molte).length, 60);

  const [w] = sanitizeWindows([
    { id: "a", title: "T".repeat(500), content: "c".repeat(50000), width: 99999, height: 1, x: "boh", editable: 1 },
  ]);
  assert.equal(w.title.length, 120);
  assert.equal(w.content.length, 20000);
  assert.equal(w.width, 3840);
  assert.equal(w.height, 150);
  assert.equal(w.x, 90); // valore non numerico → predefinito
  assert.equal(w.editable, true);
});

test("sanitizeWindows: non lista → lista vuota", () => {
  assert.deepEqual(sanitizeWindows({}), []);
  assert.deepEqual(sanitizeWindows(null), []);
});

// ----------------------------------------------------------- validaNuovoImpegno
test("validaNuovoImpegno: impegno completo", () => {
  const r = validaNuovoImpegno({ title: "Dentista", date: "2026-12-02", time: "10:30", minutes: 45 });
  assert.equal(r.ok, true);
  assert.equal(r.evento.title, "Dentista");
  assert.equal(r.evento.allDay, false);
  assert.equal(r.evento.minutes, 45);
  assert.equal(r.inizio.getFullYear(), 2026);
  assert.equal(r.inizio.getMonth(), 11);
  assert.equal(r.inizio.getDate(), 2);
  assert.equal(r.inizio.getHours(), 10);
  assert.equal(r.inizio.getMinutes(), 30);
});

test("validaNuovoImpegno: senza ora è tutto il giorno; ora con una cifra accettata", () => {
  assert.equal(validaNuovoImpegno({ title: "Festa", date: "2026-12-25", time: "" }).evento.allDay, true);
  const r = validaNuovoImpegno({ title: "Caffè", date: "2026-12-25", time: "9:05" });
  assert.equal(r.inizio.getHours(), 9);
  assert.equal(r.inizio.getMinutes(), 5);
});

test("validaNuovoImpegno: date impossibili o mancanti sono rifiutate", () => {
  for (const date of ["2026-02-31", "2026-13-01", "26-12-01", "domani", "", undefined, "1999-01-01", "2101-01-01"]) {
    const r = validaNuovoImpegno({ title: "x", date, time: "10:00" });
    assert.equal(r.ok, false, `doveva rifiutare ${date}`);
    assert.match(r.messaggio, /Data non valida/);
  }
});

test("validaNuovoImpegno: ora non valida rifiutata", () => {
  for (const time of ["25:00", "10:60", "dieci", "10", "10:5"]) {
    const r = validaNuovoImpegno({ title: "x", date: "2026-12-02", time });
    assert.equal(r.ok, false, `doveva rifiutare ${time}`);
    assert.match(r.messaggio, /Ora non valida/);
  }
});

test("validaNuovoImpegno: durata limitata tra 1 e 1440, 60 se non ha senso", () => {
  const dur = (minutes) => validaNuovoImpegno({ title: "x", date: "2026-12-02", time: "10:00", minutes }).evento.minutes;
  assert.equal(dur(99999), 1440);
  assert.equal(dur(0), 60);
  assert.equal(dur(-5), 60);
  assert.equal(dur("abc"), 60);
  assert.equal(dur(undefined), 60);
  assert.equal(dur(30.6), 31);
});

test("validaNuovoImpegno: titolo ripulito, limitato e con predefinito", () => {
  const titolo = (title) => validaNuovoImpegno({ title, date: "2026-12-02", time: "10:00" }).evento.title;
  assert.equal(titolo("  Palestra   serale  "), "Palestra serale");
  assert.equal(titolo(""), "Impegno");
  assert.equal(titolo(undefined), "Impegno");
  assert.equal(titolo("t".repeat(300)).length, 140);
});

test("validaNuovoImpegno: argomenti non oggetto non fanno esplodere nulla", () => {
  assert.equal(validaNuovoImpegno(null).ok, false);
  assert.equal(validaNuovoImpegno("ciao").ok, false);
});

// ----------------------------------------------------------------- cercaImpegno
const agenda = [
  { id: "1", title: "Palestra" },
  { id: "2", title: "Dentista" },
  { id: "3", title: "Cena con Anna" },
  { id: "4", title: "Cena con Marco" },
];

test("cercaImpegno: titolo vuoto → mai cancellare il primo a caso", () => {
  assert.deepEqual(cercaImpegno(agenda, ""), { tipo: "vuoto" });
  assert.deepEqual(cercaImpegno(agenda, "   "), { tipo: "vuoto" });
  assert.deepEqual(cercaImpegno(agenda, undefined), { tipo: "vuoto" });
});

test("cercaImpegno: trova per titolo intero o parziale, senza badare alle maiuscole", () => {
  assert.deepEqual(cercaImpegno(agenda, "dentista"), { tipo: "uno", indice: 1 });
  assert.deepEqual(cercaImpegno(agenda, "PALES"), { tipo: "uno", indice: 0 });
});

test("cercaImpegno: nessuno e troppi risultati", () => {
  assert.deepEqual(cercaImpegno(agenda, "yoga"), { tipo: "nessuno" });
  const molti = cercaImpegno(agenda, "cena");
  assert.equal(molti.tipo, "molti");
  assert.deepEqual(molti.titoli, ["Cena con Anna", "Cena con Marco"]);
});

test("cercaImpegno: un titolo identico vince sui simili", () => {
  const lista = [{ title: "Cena" }, { title: "Cena con Anna" }];
  assert.deepEqual(cercaImpegno(lista, "cena"), { tipo: "uno", indice: 0 });
});

// -------------------------------------------------------------------- isConferma
test("isConferma: risposte brevi affermative", () => {
  for (const f of ["sì", "Sì.", "certo", "ok", "va bene", "Confermo", "sì cancella", "cancellalo", "sì, signore", "SÌ!"]) {
    assert.equal(isConferma(f), true, f);
  }
});

test("isConferma: negazioni, frasi lunghe e testi strani non sono conferme", () => {
  for (const f of ["no", "non cancellare", "sì ma aspetta un attimo, forse è meglio di no", "cancella dentista", "", undefined, "annulla"]) {
    assert.equal(isConferma(f), false, String(f));
  }
});

// ------------------------------------------------------- creaGestoreCancellazione
test("gestore: la prima richiesta chiede conferma, la seconda (con un sì) cancella", () => {
  const g = creaGestoreCancellazione();
  const prima = g.gestisci(agenda, "dentista", "cancella il dentista");
  assert.equal(prima.tipo, "chiedi");
  assert.equal(prima.evento.title, "Dentista");

  const seconda = g.gestisci(agenda, "dentista", "sì");
  assert.equal(seconda.tipo, "cancella");
  assert.equal(seconda.indice, 1);
});

test("gestore: senza una richiesta precedente un 'sì' non cancella", () => {
  const g = creaGestoreCancellazione();
  assert.equal(g.gestisci(agenda, "dentista", "sì").tipo, "chiedi");
});

test("gestore: un 'no' o una frase qualsiasi non confermano", () => {
  const g = creaGestoreCancellazione();
  g.gestisci(agenda, "dentista", "cancella il dentista");
  assert.equal(g.gestisci(agenda, "dentista", "no").tipo, "chiedi");
  assert.equal(g.gestisci(agenda, "dentista", "cancella dentista").tipo, "chiedi");
});

test("gestore: la conferma vale solo per lo stesso impegno", () => {
  const g = creaGestoreCancellazione();
  g.gestisci(agenda, "dentista", "cancella il dentista");
  assert.equal(g.gestisci(agenda, "palestra", "sì").tipo, "chiedi");
});

test("gestore: la richiesta scade dopo il tempo previsto", () => {
  let adesso = 1_000_000;
  const g = creaGestoreCancellazione({ durataMs: 60_000, ora: () => adesso });
  g.gestisci(agenda, "dentista", "cancella il dentista");
  adesso += 61_000;
  assert.equal(g.gestisci(agenda, "dentista", "sì").tipo, "chiedi");
});

test("gestore: dopo una cancellazione serve una nuova conferma", () => {
  const g = creaGestoreCancellazione();
  g.gestisci(agenda, "dentista", "cancella");
  assert.equal(g.gestisci(agenda, "dentista", "sì").tipo, "cancella");
  assert.equal(g.gestisci(agenda, "dentista", "sì").tipo, "chiedi");
});

test("gestore: titolo vuoto, inesistente o ambiguo non avviano nessuna cancellazione", () => {
  const g = creaGestoreCancellazione();
  assert.equal(g.gestisci(agenda, "", "sì").tipo, "vuoto");
  assert.equal(g.gestisci(agenda, "yoga", "sì").tipo, "nessuno");
  assert.equal(g.gestisci(agenda, "cena", "sì").tipo, "molti");
});
