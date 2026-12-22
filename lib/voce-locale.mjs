// ============================================================================
// lib/voce-locale.mjs — Voce "locale": nasce e resta sul computer, senza internet
// ============================================================================
// Il servizio vocale gratuito (Microsoft) richiede una connessione a internet
// per OGNI frase: di solito 0,5–2 secondi, a volte molto di più o un errore.
// Una voce locale è pronta in pochi decimi di secondo, sempre, anche offline.
//
// Si attiva con `npm run start:veloce` (cioè `node server.mjs --veloce`).
// Funziona su Mac e su Linux. Motori, in ordine di preferenza:
//
//   macOS : "say"       (già nel sistema, nessuna installazione)
//   ovunque: "piper"    (voce neurale italiana locale: `npm run setup -- --piper`)
//   Linux : "espeak-ng" (leggerissima, più robotica: `sudo apt install espeak-ng`)
//
// Se nessuno è disponibile, o uno fallisce, il server ripiega sulla voce gratuita.
// Si può forzare un motore con JARVIS_LOCAL_ENGINE=say|piper|espeak.
// ============================================================================
import { execFile, spawn } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const radice = fileURLToPath(new URL("../", import.meta.url));
const FEMMINILI = /^(alice|elsa|federica|paola|isabella|carla|silvia|emma|giulia|flo|sandy|shelley|grandma)\b/i;

/**
 * Sceglie la voce italiana maschile dall'elenco stampato da `say -v ?` (macOS).
 * Preferisce "Luca"; scarta i nomi femminili noti. Restituisce null se non c'è.
 * @param {string} elenco - Output di `say -v ?`.
 * @returns {string|null}
 */
export function scegliVoceMac(elenco) {
  // Ogni riga è "Nome della voce   it_IT    # frase di prova". Il nome può contenere spazi e
  // parentesi ("Eddy (Italiano (Italia))") e a volte tra nome e lingua c'è un solo spazio.
  const italiane = String(elenco || "")
    .split("\n")
    .map((riga) => /^(.+?)\s+(it[_-]IT)\s+#/i.exec(riga.trim()))
    .filter(Boolean)
    .map((m) => m[1].trim());
  return (
    italiane.find((v) => /^luca\b/i.test(v)) ||
    italiane.find((v) => /^(eddy|reed)\b/i.test(v)) ||
    italiane.find((v) => !FEMMINILI.test(v) && !/^grandpa|rocko\b/i.test(v)) ||
    italiane.find((v) => !FEMMINILI.test(v)) ||
    null
  );
}

/**
 * Sceglie il file della voce Piper tra i nomi presenti nella cartella dei modelli.
 * Preferisce una voce maschile (riccardo); scarta quelle femminili note.
 * @param {string[]} nomi - Nomi dei file (es. "it_IT-riccardo-x_low.onnx").
 * @returns {string|null}
 */
export function scegliModelloPiper(nomi) {
  const onnx = (nomi || []).filter((n) => /\.onnx$/i.test(n) && /^it[_-]/i.test(n));
  return (
    onnx.find((n) => /riccardo/i.test(n)) ||
    onnx.find((n) => !/paola|female|donna/i.test(n)) ||
    null
  );
}

// ---------------------------------------------------------------- utilità
/** Esegue un programma e restituisce {codice, out, err}; non lancia mai errori. */
function esegui(cmd, args, { input, timeout = 15000, binario = false } = {}) {
  return new Promise((ok) => {
    let p;
    try {
      p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], timeout });
    } catch (e) {
      return ok({ codice: -1, out: Buffer.alloc(0), err: String(e.message || e) });
    }
    const out = [];
    let err = "";
    p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => ok({ codice: -1, out: Buffer.alloc(0), err: String(e.message || e) }));
    p.on("close", (codice) => ok({ codice, out: Buffer.concat(out), err }));
    p.stdin.on("error", () => {}); // il programma può chiudersi prima di leggere tutto
    p.stdin.end(input ?? "");
  });
}

const venvPython = join(radice, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const cartellaPiper = process.env.JARVIS_PIPER_DIR || join(radice, "data", "models", "piper");

// ------------------------------------------------------------ rilevamento
let rilevato; // promessa memorizzata: si cerca una volta sola

/** Trova un motore locale utilizzabile → { nome, ... } oppure null. */
async function cercaMotore() {
  const forzato = (process.env.JARVIS_LOCAL_ENGINE || "").toLowerCase();
  const vuole = (nome) => !forzato || forzato === nome;

  if (vuole("say") && process.platform === "darwin") {
    const r = await esegui("say", ["-v", "?"], { timeout: 5000 });
    const voce = process.env.JARVIS_MAC_VOICE || scegliVoceMac(r.out.toString());
    if (r.codice === 0 && voce) return { nome: "say", voce };
  }

  if (vuole("piper")) {
    let modello = process.env.JARVIS_PIPER_MODEL || null;
    if (!modello && existsSync(cartellaPiper)) {
      const f = scegliModelloPiper(readdirSync(cartellaPiper));
      if (f) modello = join(cartellaPiper, f);
    }
    if (modello && existsSync(modello)) {
      // Prima il Python del progetto (.venv), poi un eventuale comando `piper` di sistema.
      if (existsSync(venvPython)) {
        const r = await esegui(venvPython, ["-c", "import piper"], { timeout: 8000 });
        if (r.codice === 0) return { nome: "piper", cmd: venvPython, argsBase: ["-m", "piper"], modello };
      }
      const r = await esegui("piper", ["--help"], { timeout: 5000 });
      if (r.codice === 0) return { nome: "piper", cmd: "piper", argsBase: [], modello };
    }
  }

  if (vuole("espeak")) {
    for (const cmd of ["espeak-ng", "espeak"]) {
      const r = await esegui(cmd, ["--version"], { timeout: 5000 });
      if (r.codice === 0) return { nome: "espeak", cmd };
    }
  }
  return null;
}

/** Nome del motore locale disponibile ("say", "piper", "espeak") o null. */
export function motoreLocale() {
  rilevato ??= cercaMotore();
  return rilevato;
}

// ------------------------------------------------------------- sintesi
/**
 * Trasforma il testo in audio WAV con il motore locale.
 * @param {string} testo
 * @returns {Promise<Buffer>}
 */
export async function localeTTS(testo) {
  const m = await motoreLocale();
  if (!m) throw new Error("nessuna voce locale installata (vedi lib/voce-locale.mjs)");
  const dir = await mkdtemp(join(tmpdir(), "jarvis-voce-"));
  const file = join(dir, "voce.wav");
  try {
    let r;
    if (m.nome === "say") {
      const velocita = String(Number(process.env.JARVIS_MAC_RATE) || 195);
      // Il testo passa da stdin: così un testo che inizia con "-" non viene scambiato per un'opzione.
      r = await esegui("say", ["-v", m.voce, "-r", velocita, "-o", file, "--file-format=WAVE", "--data-format=LEI16@24000", "-f", "-"], { input: testo });
    } else if (m.nome === "piper") {
      r = await esegui(m.cmd, [...m.argsBase, "-m", m.modello, "-f", file], { input: testo, timeout: 20000 });
    } else {
      const velocita = String(Number(process.env.JARVIS_ESPEAK_RATE) || 165);
      r = await esegui(m.cmd, ["-v", "it+m3", "-s", velocita, "--stdin", "-w", file], { input: testo });
    }
    if (r.codice !== 0) throw new Error(`${m.nome}: ${r.err.trim().slice(0, 200) || `codice ${r.codice}`}`);
    return await readFile(file);
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
