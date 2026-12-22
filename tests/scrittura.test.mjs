// Test di lib/scrittura.mjs: scritture atomiche e lettura che non perde dati.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scriviJsonSicuro, scriviFileSicuro, leggiJsonSicuro } from "../lib/scrittura.mjs";

// Crea una cartella temporanea vuota per ogni test e la cancella alla fine.
async function cartella(t) {
  const dir = await mkdtemp(join(tmpdir(), "jarvis-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("scrive un JSON leggibile e non lascia file temporanei", async (t) => {
  const dir = await cartella(t);
  const file = join(dir, "dati.json");
  await scriviJsonSicuro(file, { nome: "Mario", n: 3 });
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { nome: "Mario", n: 3 });
  assert.deepEqual(await readdir(dir), ["dati.json"]);
});

test("un file riservato ha permessi 0o600 (solo il proprietario)", async (t) => {
  if (process.platform === "win32") return t.skip("i permessi unix non si applicano su Windows");
  const dir = await cartella(t);
  const file = join(dir, "segreti.json");
  await writeFile(file, "{}", { mode: 0o644 }); // un file vecchio con permessi larghi
  await scriviJsonSicuro(file, { chiave: "x" }, { riservato: true });
  assert.equal((await stat(file)).mode & 0o777, 0o600);
});

test("scritture ravvicinate sullo stesso file: vince l'ultima", async (t) => {
  const dir = await cartella(t);
  const file = join(dir, "dati.json");
  await Promise.all(Array.from({ length: 20 }, (_, i) => scriviJsonSicuro(file, { i })));
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { i: 19 });
  assert.deepEqual(await readdir(dir), ["dati.json"]);
});

test("scriviFileSicuro accetta anche dati binari", async (t) => {
  const dir = await cartella(t);
  const file = join(dir, "audio.mp3");
  const dati = Buffer.from([0, 1, 2, 250, 255]);
  await scriviFileSicuro(file, dati);
  assert.deepEqual(await readFile(file), dati);
});

test("file assente: restituisce il predefinito senza creare copie", async (t) => {
  const dir = await cartella(t);
  const r = await leggiJsonSicuro(join(dir, "manca.json"), { x: 1 });
  assert.deepEqual(r.valore, { x: 1 });
  assert.equal(r.danneggiato, false);
  assert.deepEqual(await readdir(dir), []);
});

test("file con JSON valido: lo legge", async (t) => {
  const dir = await cartella(t);
  const file = join(dir, "ok.json");
  await writeFile(file, '{"a":2}');
  const r = await leggiJsonSicuro(file, {});
  assert.deepEqual(r.valore, { a: 2 });
  assert.equal(r.danneggiato, false);
});

test("file troncato: salva una copia .bak e riparte dal predefinito", async (t) => {
  t.mock.method(console, "warn", () => {}); // il messaggio nel log è voluto: lo zittiamo nel test
  const dir = await cartella(t);
  const file = join(dir, "jarvis.json");
  await writeFile(file, '{"events": [{"title": "Denti');
  const r = await leggiJsonSicuro(file, {}, { etichetta: "prova" });
  assert.equal(r.danneggiato, true);
  assert.deepEqual(r.valore, {});
  assert.ok(r.copia && r.copia.endsWith(".bak"));
  assert.equal(await readFile(r.copia, "utf8"), '{"events": [{"title": "Denti'); // i dati vecchi restano recuperabili
});

test("forma sbagliata (lista invece di oggetto): trattato come danneggiato", async (t) => {
  t.mock.method(console, "warn", () => {});
  const dir = await cartella(t);
  const file = join(dir, "x.json");
  await writeFile(file, "[1,2,3]");
  const r = await leggiJsonSicuro(file, {});
  assert.equal(r.danneggiato, true);
  assert.deepEqual(r.valore, {});
});

test("tipo lista: accetta una lista", async (t) => {
  const dir = await cartella(t);
  const file = join(dir, "finestre.json");
  await writeFile(file, "[1,2]");
  const r = await leggiJsonSicuro(file, [], { tipo: "lista" });
  assert.deepEqual(r.valore, [1, 2]);
  assert.equal(r.danneggiato, false);
});
