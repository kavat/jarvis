// Test di lib/contatti.mjs: lettura rubrica (vCard) e ricerca per nome detto a voce.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiVcf, normalizzaNumero, unisciContatti, cercaContatto, numeroPreferito, numeroInRubrica, normalizzaNome } from "../lib/contatti.mjs";

test("normalizzaNumero", () => {
  assert.equal(normalizzaNumero("333 123 4567"), "+393331234567");
  assert.equal(normalizzaNumero("+39 333-123-4567"), "+393331234567");
  assert.equal(normalizzaNumero("0039 333 1234567"), "+393331234567");
  assert.equal(normalizzaNumero("06 1234 5678"), "+390612345678");
  assert.equal(normalizzaNumero("+44 20 7946 0958"), "+442079460958");
  assert.equal(normalizzaNumero("12"), null);
  assert.equal(normalizzaNumero("abc"), null);
  assert.equal(normalizzaNumero("+123456789012345678"), null);
});

const VCF = [
  "BEGIN:VCARD", "VERSION:3.0", "FN:Mario Rossi", "N:Rossi;Mario;;;",
  "item1.TEL;type=CELL;type=VOICE;type=pref:+39 333 111 2222",
  "TEL;TYPE=HOME,VOICE:06 1234 5678",
  "END:VCARD",
  "BEGIN:VCARD", "VERSION:3.0", "N:Bianchi;Luca;;;", "TEL;TYPE=CELL:3339998888", "END:VCARD", // senza FN
  "BEGIN:VCARD", "VERSION:3.0", "FN:Senza Numero", "EMAIL:x@y.it", "END:VCARD",
  "BEGIN:VCARD", "VERSION:2.1", "FN;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Zo=C3=AB D'Amico", "TEL;CELL:+39 347 000 1111", "END:VCARD",
  "BEGIN:VCARD", "VERSION:3.0", "ORG:Pizzeria Da Gigi;", "TEL;TYPE=WORK:+390551234567", "END:VCARD",
  "BEGIN:VCARD", "VERSION:3.0", "FN:Anna", " Verdi", "TEL:+39 320 555 6666", "TEL:+393205556666", "END:VCARD", // riga spezzata + doppione
].join("\r\n");

test("leggiVcf: nomi, tipi di numero, varianti del formato", () => {
  const c = leggiVcf(VCF);
  assert.deepEqual(c.map((x) => x.nome), ["Mario Rossi", "Luca Bianchi", "Zoë D'Amico", "Pizzeria Da Gigi", "AnnaVerdi"]);
  assert.deepEqual(c[0].numeri, [{ tipo: "cellulare", numero: "+393331112222" }, { tipo: "casa", numero: "+390612345678" }]);
  assert.equal(c[3].numeri[0].tipo, "lavoro");
  assert.equal(c[4].numeri.length, 1); // doppione tolto
});

test("leggiVcf: testo vuoto o rovinato non fa danni", () => {
  assert.deepEqual(leggiVcf(""), []);
  assert.deepEqual(leggiVcf("BEGIN:VCARD\nFN:Rotto\nTEL:12"), []);
  assert.deepEqual(leggiVcf(undefined), []);
});

test("unisciContatti: stesso nome → un contatto con tutti i numeri", () => {
  const a = [{ nome: "Mario Rossi", numeri: [{ tipo: "cellulare", numero: "+393331112222" }] }];
  const b = [{ nome: "mario  rossi", numeri: [{ tipo: "casa", numero: "+390612345678" }, { tipo: "cellulare", numero: "+393331112222" }] }];
  const u = unisciContatti(a, b);
  assert.equal(u.length, 1);
  assert.equal(u[0].numeri.length, 2);
});

const RUBRICA = leggiVcf(VCF).concat([
  { nome: "Mario Bianchi", numeri: [{ tipo: "cellulare", numero: "+393330001111" }] },
  { nome: "Mamma", numeri: [{ tipo: "cellulare", numero: "+393331234000" }] },
  { nome: "Marco Rossetti", numeri: [{ tipo: "cellulare", numero: "+393332223333" }] },
]);

test("cercaContatto: nome completo, anche con articoli e maiuscole", () => {
  for (const q of ["mario rossi", "Mario Rossi", "il mio Mario Rossi", "ROSSI MARIO"]) {
    const r = cercaContatto(RUBRICA, q);
    assert.equal(r.esito, "sicuro", q);
    assert.equal(r.risultati[0].nome, "Mario Rossi");
  }
});

test("cercaContatto: solo il nome, ma più persone → scelta", () => {
  const r = cercaContatto(RUBRICA, "mario");
  assert.equal(r.esito, "scelta");
  assert.deepEqual(r.risultati.slice(0, 2).map((x) => x.nome).sort(), ["Mario Bianchi", "Mario Rossi"]); // Marco Rossetti è il terzo, più lontano
});

test("cercaContatto: nome unico e soprannomi", () => {
  assert.equal(cercaContatto(RUBRICA, "mamma").esito, "sicuro");
  assert.equal(cercaContatto(RUBRICA, "luca").risultati[0].nome, "Luca Bianchi");
  assert.equal(cercaContatto(RUBRICA, "luca").esito, "sicuro");
  assert.equal(cercaContatto(RUBRICA, "pizzeria da gigi").esito, "sicuro");
});

test("cercaContatto: errori del riconoscimento vocale → conferma, non chiamata diretta", () => {
  const r = cercaContatto(RUBRICA, "luka bianki");
  assert.equal(r.risultati[0].nome, "Luca Bianchi");
  assert.notEqual(r.esito, "scelta");
  const z = cercaContatto(RUBRICA, "zoe damico");
  assert.equal(z.risultati[0].nome, "Zoë D'Amico");
});

test("cercaContatto: nessuno / richiesta vuota", () => {
  assert.equal(cercaContatto(RUBRICA, "giovanni").esito, "nessuno");
  assert.equal(cercaContatto(RUBRICA, "il").esito, "nessuno");
  assert.equal(cercaContatto(RUBRICA, "").esito, "nessuno");
  assert.equal(cercaContatto([], "mario").esito, "nessuno");
});

test("numeroPreferito: unico numero o unico cellulare, altrimenti bisogna chiedere", () => {
  assert.equal(numeroPreferito(RUBRICA[0]), "+393331112222"); // un cellulare + un fisso
  assert.equal(numeroPreferito({ numeri: [{ tipo: "casa", numero: "+390611" }, { tipo: "lavoro", numero: "+390622" }] }), null);
  assert.equal(numeroPreferito({ numeri: [] }), null);
});

test("numeroInRubrica: solo numeri presenti", () => {
  assert.equal(numeroInRubrica(RUBRICA, "333 111 2222"), true);
  assert.equal(numeroInRubrica(RUBRICA, "+393331112222"), true);
  assert.equal(numeroInRubrica(RUBRICA, "+39333999"), false);
  assert.equal(numeroInRubrica(RUBRICA, "112"), false);
});

test("normalizzaNome", () => assert.equal(normalizzaNome("  Zoë  D'Amico "), "zoe d amico"));
