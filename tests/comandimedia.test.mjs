// Test di comandimedia.js: comandi vocali per i video.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiComandoMedia, titoloBreve } from "../comandimedia.js";

const play = (richiesta) => ({ tipo: "play", richiesta });

test("riproduci titolo / titolo di artista", () => {
  assert.deepEqual(leggiComandoMedia("riproduci Bohemian Rhapsody"), play("Bohemian Rhapsody"));
  assert.deepEqual(leggiComandoMedia("Riproduci Imagine di John Lennon"), play("Imagine di John Lennon"));
  assert.deepEqual(leggiComandoMedia("riproduci la canzone Yesterday dei Beatles"), play("Yesterday dei Beatles"));
  assert.deepEqual(leggiComandoMedia("riproduci il video di Gangnam Style"), play("Gangnam Style"));
});

test("altri modi di chiederlo", () => {
  assert.deepEqual(leggiComandoMedia("fai partire Thunderstruck"), play("Thunderstruck"));
  assert.deepEqual(leggiComandoMedia("suona Hotel California su youtube"), play("Hotel California"));
  assert.deepEqual(leggiComandoMedia("fammi sentire Despacito"), play("Despacito"));
  assert.deepEqual(leggiComandoMedia("metti la canzone Albachiara"), play("Albachiara"));
  assert.deepEqual(leggiComandoMedia("play Back in Black"), play("Back in Black"));
  assert.deepEqual(leggiComandoMedia("riproduci Volare per favore"), play("Volare"));
});

test("«metti» da solo non basta: non deve rubare altre richieste", () => {
  assert.equal(leggiComandoMedia("metti un promemoria alle 5"), null);
  assert.equal(leggiComandoMedia("metti in agenda il dentista"), null);
  assert.equal(leggiComandoMedia("riproduci"), null);
});

test("controlli", () => {
  const casi = {
    pausa: ["pausa", "metti in pausa", "metti in pausa il video", "ferma la musica", "stop video"],
    riprendi: ["riprendi", "continua", "riprendi la musica", "riparti"],
    chiudi: ["chiudi il video", "chiudi youtube", "spegni la musica", "basta musica", "basta con la musica"],
    "volume-su": ["alza il volume", "alza", "aumenta il volume", "più forte"],
    "volume-giu": ["abbassa il volume", "abbassa", "più piano"],
    prossimo: ["prossimo", "salta", "un altro", "prossima canzone", "cambia video"],
  };
  for (const [tipo, frasi] of Object.entries(casi)) for (const f of frasi) assert.deepEqual(leggiComandoMedia(f), { tipo }, f);
});

test("frasi normali non sono comandi video", () => {
  for (const f of ["che ore sono", "chiudi la finestra", "chiudi tutte le finestre", "apri una finestra", "", "quanti ne abbiamo oggi"]) {
    assert.equal(leggiComandoMedia(f), null, f);
  }
});

test("titoloBreve", () => {
  assert.equal(titoloBreve("Queen - Bohemian Rhapsody (Official Video Remastered)"), "Queen - Bohemian Rhapsody");
  assert.equal(titoloBreve("Canzone [HD] | Canale"), "Canzone");
  assert.ok(titoloBreve("x ".repeat(100)).length <= 72);
  assert.equal(titoloBreve(""), "il video");
});
