// La documentazione è sempre doppia (italiano + inglese): questo test si accorge se una delle due versioni resta indietro.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const radice = fileURLToPath(new URL("../", import.meta.url));
const COPPIE = ["README", "AGENTS", "ARCHITECTURE", "PROGETTO-CLAUDE", "COMANDI"];
const leggi = (f) => readFileSync(radice + f, "utf8");
// Numerazione dei titoli: «## 16.», «### 16.3», «#### 16.6.2» (i titoli senza numero si ignorano).
const numeri = (t) => [...t.matchAll(/^#{2,4} (\d+(?:\.\d+)*)\.? /gm)].map((m) => m[1]);

for (const nome of COPPIE) {
  test(`${nome}: esistono la versione italiana e quella inglese, collegate tra loro`, () => {
    assert.ok(existsSync(`${radice}${nome}.md`), `${nome}.md manca`);
    assert.ok(existsSync(`${radice}${nome}.en.md`), `${nome}.en.md manca`);
    assert.match(leggi(`${nome}.md`), new RegExp(`${nome}\\.en\\.md`));
    assert.match(leggi(`${nome}.en.md`), new RegExp(`${nome}\\.md`));
  });
  test(`${nome}: stesse sezioni numerate nelle due lingue`, () => {
    assert.deepEqual(numeri(leggi(`${nome}.en.md`)), numeri(leggi(`${nome}.md`)));
  });
}

test("ARCHITECTURE: stesse tabelle e blocchi di codice nelle due lingue", () => {
  const conta = (t, re) => (t.match(re) || []).length;
  const it = leggi("ARCHITECTURE.md"), en = leggi("ARCHITECTURE.en.md");
  assert.equal(conta(en, /^```/gm), conta(it, /^```/gm));
  assert.equal(conta(en, /^\|---/gm), conta(it, /^\|---/gm));
});
