#!/usr/bin/env node
// ============================================================================
// deploy/ha-link.mjs — collega Jarvis a Home Assistant appena installato
// ============================================================================
// Crea l'utente «jarvis» in Home Assistant (password casuale), completa l'avvio guidato e
// salva in data/secrets.json l'accesso per Jarvis (HA_URL, HA_CLIENT_ID, HA_REFRESH_TOKEN).
// Stampa su stdout una riga JSON: { ok, ..., utenteId } per lo script di installazione.
//   node deploy/ha-link.mjs --url http://127.0.0.1:8123 --client-url http://192.168.1.10:8123 --secrets /opt/jarvis/data/secrets.json
// ============================================================================
import { readFile, writeFile, chmod } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { primoAvvio } from "../lib/homeassistant.mjs";

const arg = (n, d = "") => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const url = arg("url", "http://127.0.0.1:8123");
const clientUrl = arg("client-url", url);
const file = arg("secrets");
const accesso = arg("accesso"); // facoltativo: file dove salvare utente e password di Home Assistant (modo 600)
const password = randomBytes(12).toString("base64url");

try {
  if (!file) throw new Error("manca --secrets");
  let secrets = {};
  try { secrets = JSON.parse(await readFile(file, "utf8")); } catch {}
  if (secrets.HA_REFRESH_TOKEN || secrets.HA_TOKEN) {
    console.log(JSON.stringify({ ok: true, saltato: "Jarvis è già collegato a Home Assistant." }));
    process.exit(0);
  }
  const r = await primoAvvio({ url, clientUrl, utente: "jarvis", password });
  if (!r.fatto) {
    console.log(JSON.stringify({ ok: false, motivo: "Home Assistant era già configurato: crea un «token di lunga durata» (profilo → Sicurezza) e scrivilo in data/secrets.json come HA_TOKEN, poi riavvia Jarvis.", passi: r.passi }));
    process.exit(0);
  }
  secrets.HA_URL = url;
  secrets.HA_CLIENT_ID = r.clientId;
  secrets.HA_REFRESH_TOKEN = r.refreshToken;
  await writeFile(file, JSON.stringify(secrets, null, 2));
  await chmod(file, 0o600);
  if (accesso) {
    await writeFile(accesso, `Home Assistant — ${clientUrl}\nUtente:   jarvis\nPassword: ${password}\n`);
    await chmod(accesso, 0o600);
  }
  console.log(JSON.stringify({ ok: true, utente: "jarvis", password: accesso ? undefined : password, passi: r.passi }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, motivo: e.message }));
  process.exit(0);
}
