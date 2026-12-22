// Test di memoria.mjs: il file JARVIS-MEMORIA.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemory } from "../memoria.mjs";

async function cartella(t) {
  const dir = await mkdtemp(join(tmpdir(), "jarvis-mem-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("init crea il file con le tre sezioni e riprende i vecchi ricordi", async (t) => {
  const dir = await cartella(t);
  const file = join(dir, "JARVIS-MEMORIA.md");
  const m = createMemory(file);
  await m.init([{ text: "Il secondo" }, { text: "Il primo" }]); // i vecchi ricordi arrivano dal più recente
  const md = await readFile(file, "utf8");
  for (const titolo of ["## Cosa so di te", "## Di cosa stavamo parlando", "## Ultimi cervelli usati"]) {
    assert.ok(md.includes(titolo), `manca ${titolo}`);
  }
  assert.deepEqual((await m.forPrompt()).facts, ["Il primo", "Il secondo"]);
});

test("addFact aggiunge un ricordo senza duplicarlo", async (t) => {
  const dir = await cartella(t);
  const m = createMemory(join(dir, "m.md"));
  await m.init();
  await m.addFact("Ama il caffè");
  await m.addFact("ama il caffè"); // stesso ricordo, maiuscole diverse: resta una sola riga (l'ultima versione)
  assert.deepEqual((await m.forPrompt()).facts, ["ama il caffè"]);
});

test("afterTurn registra le ultime battute e il cervello usato", async (t) => {
  const dir = await cartella(t);
  const file = join(dir, "m.md");
  const m = createMemory(file);
  await m.init();
  await m.afterTurn(
    [
      { role: "user", content: "ciao" },
      { role: "assistant", content: "salve" },
    ],
    { via: "groq/llama" }
  );
  const md = await readFile(file, "utf8");
  assert.match(md, /- Tu: ciao/);
  assert.match(md, /- Jarvis: salve/);
  assert.match(md, /groq\/llama/);
});

test("le modifiche fatte a mano nel file valgono subito", async (t) => {
  const dir = await cartella(t);
  const file = join(dir, "m.md");
  const m = createMemory(file);
  await m.init();
  const md = await readFile(file, "utf8");
  await writeFile(file, md.replace("- (ancora niente: dimmi qualcosa di te e me lo segno)", "- Scritto a mano"));
  assert.deepEqual((await m.forPrompt()).facts, ["Scritto a mano"]);
});

test("il testo per l'AI non supera il limite e la scrittura non lascia file temporanei", async (t) => {
  const dir = await cartella(t);
  const m = createMemory(join(dir, "m.md"));
  await m.init();
  for (let i = 0; i < 40; i++) await m.addFact(`ricordo numero ${i} ${"x".repeat(250)}`);
  assert.ok((await m.forPrompt()).text.length <= 7000);
  assert.deepEqual(await readdir(dir), ["m.md"]);
});
