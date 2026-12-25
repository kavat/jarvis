import { test } from "node:test";
import assert from "node:assert/strict";
import { linkServizi } from "../lib/servizi.mjs";

test("link: solo indirizzi http/https validi, il resto resta vuoto", () => {
  const l = linkServizi({ HA_DASHBOARD: "https://casa.local:8443", VOICESTUDIO_DASHBOARD: "javascript:alert(1)" }, {}, "https://casa.local:3443");
  assert.deepEqual(l, { freellmapi: "https://casa.local:3443", homeassistant: "https://casa.local:8443", voicestudio: "" });
});
test("link: le variabili d'ambiente vincono su secrets.json; senza niente tutto vuoto", () => {
  assert.equal(linkServizi({ HA_DASHBOARD: "http://a:1" }, { HA_DASHBOARD: "http://b:2" }).homeassistant, "http://a:1");
  assert.equal(linkServizi({}, { VOICESTUDIO_DASHBOARD: "http://v:3900" }).voicestudio, "http://v:3900");
  assert.deepEqual(linkServizi(), { freellmapi: "", homeassistant: "", voicestudio: "" });
});
test("link: niente spazi o testo strano", () => {
  assert.equal(linkServizi({ HA_DASHBOARD: "http://a b" }).homeassistant, "");
  assert.equal(linkServizi({ HA_DASHBOARD: "  https://ok.local:8443  " }).homeassistant, "https://ok.local:8443");
});
