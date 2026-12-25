import { test } from "node:test";
import assert from "node:assert/strict";
import { creaClienteHA, primoAvvio, clientIdPer } from "../lib/homeassistant.mjs";
import { leggiConfigurazioneAlexa } from "../lib/alexa.mjs";

const risposta = (corpo, stato = 200) => ({ ok: stato >= 200 && stato < 300, status: stato, json: async () => corpo });

test("clientIdPer: indirizzo con barra finale", () => {
  assert.equal(clientIdPer("http://192.168.1.2:8123"), "http://192.168.1.2:8123/");
  assert.equal(clientIdPer("http://x:8123//"), "http://x:8123/");
});

test("comandoAlexa: play_media «custom», senza la parola Alexa, con token rinnovato dal refresh token", async () => {
  const chiamate = [];
  let adesso = 0;
  const fetchFn = async (url, opt) => {
    chiamate.push({ url, opt });
    if (url.endsWith("/auth/token")) return risposta({ access_token: "ACC1", expires_in: 1800 });
    return risposta([]);
  };
  const ha = creaClienteHA({ url: "http://127.0.0.1:8123/", refreshToken: "R", clientId: "http://x:8123/", fetchFn, ora: () => adesso });
  await ha.comandoAlexa("media_player.salotto", "Alexa, accendi le luci del salotto");
  const servizio = chiamate.find((c) => c.url.includes("/api/services/media_player/play_media"));
  assert.ok(servizio);
  assert.equal(servizio.opt.headers.Authorization, "Bearer ACC1");
  assert.deepEqual(JSON.parse(servizio.opt.body), { entity_id: "media_player.salotto", media_content_type: "custom", media_content_id: "accendi le luci del salotto" });
  assert.match(chiamate[0].opt.body, /grant_type=refresh_token/);
  // seconda chiamata: il token vale ancora, niente nuovo scambio
  await ha.comandoAlexa("media_player.salotto", "spegni tutto");
  assert.equal(chiamate.filter((c) => c.url.endsWith("/auth/token")).length, 1);
  // dopo la scadenza se ne chiede uno nuovo
  adesso = 2_000_000;
  await ha.comandoAlexa("media_player.salotto", "spegni tutto");
  assert.equal(chiamate.filter((c) => c.url.endsWith("/auth/token")).length, 2);
});

test("token di lunga durata: nessun refresh; entità o servizi strani rifiutati", async () => {
  const fetchFn = async () => risposta({});
  const ha = creaClienteHA({ url: "http://h", token: "LL", fetchFn });
  await ha.stato();
  await assert.rejects(() => ha.comandoAlexa("light.cucina", "x"), /Altoparlante/);
  await assert.rejects(() => ha.comandoAlexa("media_player.a", "   "), /vuota/);
  await assert.rejects(() => ha.chiamaServizio("../x", "y", {}), /non valido/);
  await assert.rejects(() => creaClienteHA({ url: "http://h", fetchFn }).stato(), /non è collegato/);
});

test("altoparlanti: solo i media_player", async () => {
  const fetchFn = async () => risposta([
    { entity_id: "media_player.echo_cucina", state: "idle", attributes: { friendly_name: "Echo cucina" } },
    { entity_id: "light.cucina", state: "on", attributes: {} },
  ]);
  const ha = creaClienteHA({ url: "http://h", token: "T", fetchFn });
  assert.deepEqual(await ha.altoparlanti(), [{ entity: "media_player.echo_cucina", nome: "Echo cucina", stato: "idle" }]);
});

test("primoAvvio: crea l'utente, scambia il codice e completa i passi", async () => {
  const visti = [];
  const fetchFn = async (url, opt = {}) => {
    visti.push(`${opt.method || "GET"} ${new URL(url).pathname}`);
    const p = new URL(url).pathname;
    if (p === "/api/onboarding" && (!opt.method || opt.method === "GET")) return risposta([{ step: "user", done: false }, { step: "core_config", done: false }]);
    if (p === "/api/onboarding/users") return risposta({ auth_code: "CODICE" });
    if (p === "/auth/token") return risposta({ access_token: "A", refresh_token: "REFRESH", expires_in: 1800 });
    if (p === "/api/onboarding/analytics") return risposta({}, 400);
    return risposta({});
  };
  const r = await primoAvvio({ url: "http://192.168.1.5:8123", utente: "jarvis", password: "pw", fetchFn });
  assert.equal(r.fatto, true);
  assert.equal(r.refreshToken, "REFRESH");
  assert.equal(r.clientId, "http://192.168.1.5:8123/");
  assert.ok(visti.includes("POST /api/onboarding/users"));
  assert.ok(visti.includes("POST /api/onboarding/core_config"));
  assert.match(r.passi.join(" "), /analytics: HTTP 400/); // un passo fallito non ferma tutto
});

test("primoAvvio: parla all'indirizzo interno, l'identificativo viene da clientUrl", async () => {
  const host = [];
  const fetchFn = async (url, opt = {}) => {
    host.push(new URL(url).host);
    const p = new URL(url).pathname;
    if (p === "/api/onboarding" && (!opt.method || opt.method === "GET")) return risposta([{ step: "user", done: false }]);
    if (p === "/api/onboarding/users") return risposta({ auth_code: "C" });
    if (p === "/auth/token") return risposta({ access_token: "A", refresh_token: "R" });
    return risposta({});
  };
  const r = await primoAvvio({ url: "http://homeassistant:8123", clientUrl: "https://casa.local:8443", utente: "j", password: "p", fetchFn });
  assert.equal(r.clientId, "https://casa.local:8443/");
  assert.deepEqual([...new Set(host)], ["homeassistant:8123"]);
});

test("primoAvvio: già configurato → non tocca niente", async () => {
  const r404 = await primoAvvio({ url: "http://h:8123", utente: "j", password: "p", fetchFn: async () => risposta({}, 404) });
  assert.equal(r404.fatto, false);
  const rGia = await primoAvvio({ url: "http://h:8123", utente: "j", password: "p", fetchFn: async () => risposta([{ step: "user", done: true }]) });
  assert.equal(rGia.fatto, false);
  assert.equal(rGia.giaConfigurato, true);
});

test("configurazione Alexa: metodo ed echo", () => {
  const c = leggiConfigurazioneAlexa(JSON.stringify({ metodo: "voce", echo: "media_player.salotto", comandi: [] }));
  assert.equal(c.metodo, "voce");
  assert.equal(c.echo, "media_player.salotto");
  const d = leggiConfigurazioneAlexa(JSON.stringify({ metodo: "boh", echo: "light.x", comandi: [] }));
  assert.equal(d.metodo, "homeassistant");
  assert.equal(d.echo, "");
  assert.equal(d.errori.length, 2);
  assert.equal(leggiConfigurazioneAlexa('{"comandi":[]}').metodo, "homeassistant");
});
