// Test di lib/telefono.mjs: lettura delle risposte di oFono, stato della chiamata, backend simulato.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiOggettiOfono, scegliModem, statoDaChiamate, creaTelefono, creaBackendSimulato, creaBackendOfono, creaBackendMac, creaBackend, diagnosi } from "../lib/telefono.mjs";

const MODEM_JSON = JSON.stringify({
  type: "a(oa{sv})",
  data: [[
    ["/phonesim", { Online: { type: "b", data: false }, Type: { type: "s", data: "hardware" } }],
    ["/hfp/org/bluez/hci0/dev_AA_BB", { Online: { type: "b", data: true }, Powered: { type: "b", data: true }, Type: { type: "s", data: "hfp" }, Name: { type: "s", data: "iPhone di Andrea" } }],
  ]],
});
const CHIAMATE = (stato) => JSON.stringify({ type: "a(oa{sv})", data: [[["/hfp/x/voicecall01", { State: { type: "s", data: stato } }]]] });

test("leggiOggettiOfono + scegliModem: trova il telefono Bluetooth", () => {
  const lista = leggiOggettiOfono(MODEM_JSON);
  assert.equal(lista.length, 2);
  assert.equal(lista[1].proprieta.Online, true);
  assert.equal(scegliModem(lista).percorso, "/hfp/org/bluez/hci0/dev_AA_BB");
  assert.equal(scegliModem([]), null);
});

test("leggiOggettiOfono: risposte vuote o rovinate → nessun oggetto", () => {
  assert.deepEqual(leggiOggettiOfono(""), []);
  assert.deepEqual(leggiOggettiOfono("non json"), []);
  assert.deepEqual(leggiOggettiOfono(JSON.stringify({ type: "a(oa{sv})", data: [[]] })), []);
});

test("statoDaChiamate", () => {
  assert.equal(statoDaChiamate([]), "terminata");
  assert.equal(statoDaChiamate(leggiOggettiOfono(CHIAMATE("dialing"))), "composizione");
  assert.equal(statoDaChiamate(leggiOggettiOfono(CHIAMATE("alerting"))), "composizione");
  assert.equal(statoDaChiamate(leggiOggettiOfono(CHIAMATE("active"))), "attiva");
  assert.equal(statoDaChiamate(leggiOggettiOfono(CHIAMATE("disconnected"))), "terminata");
});

test("backend oFono: manda i comandi giusti a busctl", async () => {
  const chiamate = [];
  const eseguiFalso = async (cmd, args) => {
    chiamate.push([cmd, ...args]);
    if (args.includes("GetModems")) return { ok: true, out: MODEM_JSON, err: "" };
    if (args.includes("GetCalls")) return { ok: true, out: CHIAMATE("active"), err: "" };
    return { ok: true, out: "", err: "" };
  };
  const b = creaBackendOfono({ eseguiFn: eseguiFalso });
  assert.equal((await b.disponibile()).ok, true);
  await b.chiama("+393331112222");
  const dial = chiamate.find((c) => c.includes("Dial"));
  assert.deepEqual(dial.slice(-3), ["ss", "+393331112222", ""]);
  assert.ok(dial.includes("/hfp/org/bluez/hci0/dev_AA_BB"));
  assert.equal(await b.stato(), "attiva");
  await b.termina();
  assert.ok(chiamate.some((c) => c.includes("HangupAll")));
  await assert.rejects(() => b.chiama("333; rm -rf /"), /non valido/);
});

test("backend oFono: senza telefono dice perché", async () => {
  const b = creaBackendOfono({ eseguiFn: async (c, a) => (a.includes("GetModems") ? { ok: true, out: JSON.stringify({ type: "a(oa{sv})", data: [[]] }), err: "" } : { ok: true, out: "", err: "" }) });
  const d = await b.disponibile();
  assert.equal(d.ok, false);
  assert.match(d.motivo, /Bluetooth/);
});

test("backend Mac: apre tel: e rifiuta numeri strani", async () => {
  const chiamate = [];
  const b = creaBackendMac({ piattaforma: "darwin", eseguiFn: async (c, a) => (chiamate.push([c, ...a]), { ok: true, out: "ok", err: "" }) });
  await b.chiama("+393331112222");
  assert.deepEqual(chiamate[0], ["open", "tel:+393331112222"]);
  await assert.rejects(() => b.chiama("+39 333; osascript"), /non valido/);
  assert.equal(await b.stato(), null);
  assert.equal((await creaBackendMac({ piattaforma: "linux" }).disponibile()).ok, false);
});

test("backend Mac: se «Termina» non si trova, lo dice", async () => {
  const b = creaBackendMac({ piattaforma: "darwin", eseguiFn: async () => ({ ok: true, out: "non trovato", err: "" }) });
  await assert.rejects(() => b.termina(), /Termina/);
});

test("creaBackend: scelta automatica per sistema", () => {
  assert.equal(creaBackend("auto", "darwin").nome, "mac");
  assert.equal(creaBackend("auto", "linux").nome, "ofono");
  assert.equal(creaBackend("auto", "win32").nome, "nessuno");
  assert.equal(creaBackend("simulato", "linux").nome, "simulato");
});

test("creaTelefono: ciclo di una chiamata (simulato)", async () => {
  let t = 1_000_000;
  const tel = creaTelefono(creaBackendSimulato({ ora: () => t }), { ora: () => t });
  assert.equal((await tel.stato()).attiva, false);

  const avvio = await tel.chiama("Mario Rossi", "+393331112222");
  assert.equal(avvio.attiva, true);
  assert.equal(avvio.nome, "Mario Rossi");
  await assert.rejects(() => tel.chiama("Altro", "+393330000000"), /già una chiamata/);

  assert.equal((await tel.stato()).fase, "composizione");
  t += 5000;
  const s = await tel.stato();
  assert.equal(s.fase, "attiva");
  assert.equal(s.secondi, 5);

  const fine = await tel.termina();
  assert.equal(fine.fase, "terminata");
  assert.equal((await tel.stato()).attiva, false);
  await tel.chiama("Mario Rossi", "+393331112222"); // ora si può richiamare
});

test("creaTelefono: se il telefono chiude, lo stato lo rileva una volta sola", async () => {
  const b = creaBackendSimulato();
  const tel = creaTelefono(b);
  await tel.chiama("A", "+393331112222");
  await b.termina(); // chiude l'altro
  const s = await tel.stato();
  assert.equal(s.attiva, false);
  assert.equal(s.fase, "terminata");
});

test("creaTelefono: backend che non sa lo stato (Mac) → fase sconosciuta, resta attiva", async () => {
  const tel = creaTelefono({ nome: "x", chiama: async () => {}, termina: async () => {}, stato: async () => null });
  await tel.chiama("A", "+393331112222");
  const s = await tel.stato();
  assert.equal(s.attiva, true);
  assert.equal(s.fase, "sconosciuta");
});

test("creaTelefono: «termina» non fallisce anche se il backend sbaglia, e segnala l'errore", async () => {
  const tel = creaTelefono({ nome: "x", chiama: async () => {}, termina: async () => { throw new Error("boh"); }, stato: async () => null });
  await tel.chiama("A", "+393331112222");
  const f = await tel.termina();
  assert.equal(f.attiva, false);
  assert.equal(f.errore, "boh");
});

test("diagnosi: scrive qualcosa di leggibile anche senza strumenti", async () => {
  const testo = await diagnosi("ofono", { piattaforma: "linux", eseguiFn: async () => ({ ok: false, out: "", err: "no" }) });
  assert.match(testo, /busctl/);
  assert.match(testo, /ofono/i);
});
