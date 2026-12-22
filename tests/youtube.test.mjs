// Test di lib/youtube.mjs: estrazione e ordinamento dei risultati (senza rete).
import { test } from "node:test";
import assert from "node:assert/strict";
import { estraiRisultati, ordinaCandidati, secondiDa, cercaVideo } from "../lib/youtube.mjs";

const video = (id, titolo, canale, durata, extra = {}) => ({
  videoRenderer: {
    videoId: id,
    title: { runs: [{ text: titolo }] },
    ownerText: { runs: [{ text: canale }] },
    ...(durata ? { lengthText: { simpleText: durata } } : {}),
    ...extra,
  },
});

function pagina(items) {
  const dati = { contents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [{ adSlotRenderer: {} }, ...items] } }] } } };
  // Una stringa con graffe e virgolette dentro: il lettore non deve confondersi.
  return `<html><script>var x = {"a": "}{"};</script><script>var ytInitialData = ${JSON.stringify(dati)};</script></html>`;
}

test("secondiDa", () => {
  assert.equal(secondiDa("3:45"), 225);
  assert.equal(secondiDa("1:02:10"), 3730);
  assert.equal(secondiDa(""), null);
  assert.equal(secondiDa("LIVE"), null);
});

test("estraiRisultati: video, canale, durata; salta dirette e duplicati", () => {
  const html = pagina([
    video("aaaaaaaaaaa", "Bohemian Rhapsody (Official Video)", "Queen Official", "5:55"),
    video("bbbbbbbbbbb", "Diretta radio", "Radio", null),
    video("ccccccccccc", "Altro", "Canale", "2:10", { badges: [{ metadataBadgeRenderer: { label: "LIVE" } }] }),
    video("aaaaaaaaaaa", "Duplicato", "Queen Official", "5:55"),
    video("ddddddddddd", "Quarto", "Canale", "1:02:10"),
  ]);
  const r = estraiRisultati(html);
  assert.deepEqual(
    r.map((x) => [x.id, x.title, x.channel, x.secondi]),
    [
      ["aaaaaaaaaaa", "Bohemian Rhapsody (Official Video)", "Queen Official", 355],
      ["ddddddddddd", "Quarto", "Canale", 3730],
    ]
  );
});

test("estraiRisultati: pagina senza dati o rovinata → lista vuota", () => {
  assert.deepEqual(estraiRisultati(""), []);
  assert.deepEqual(estraiRisultati("<html>niente</html>"), []);
  assert.deepEqual(estraiRisultati("var ytInitialData = {rotto"), []);
});

test("ordinaCandidati: cover/karaoke in coda, canali ufficiali e titolo completo avanti", () => {
  const lista = [
    { id: "1", title: "Bohemian Rhapsody karaoke", channel: "KaraokeHits", secondi: 350 },
    { id: "2", title: "Bohemian Rhapsody cover", channel: "Qualcuno", secondi: 340 },
    { id: "3", title: "Queen - Bohemian Rhapsody (Official Video)", channel: "Queen Official", secondi: 355 },
    { id: "4", title: "Breve clip", channel: "X", secondi: 20 },
  ];
  const r = ordinaCandidati("bohemian rhapsody queen", lista);
  assert.equal(r[0].id, "3");
  assert.ok(r.findIndex((x) => x.id === "1") > r.findIndex((x) => x.id === "3"));
  assert.ok(r.length <= 6);
});

test("ordinaCandidati: se chiedi karaoke o un live lungo non si penalizza", () => {
  const lista = [{ id: "1", title: "Canzone karaoke", channel: "K", secondi: 200 }, { id: "2", title: "Canzone", channel: "A", secondi: 200 }];
  assert.equal(ordinaCandidati("canzone karaoke", lista)[0].id, "1");
  const lungo = [{ id: "1", title: "Concerto intero", channel: "A", secondi: 3 * 3600 }, { id: "2", title: "Concerto", channel: "B", secondi: 200 }];
  assert.equal(ordinaCandidati("concerto live", lungo)[0].id, "1");
});

test("cercaVideo: senza chiave legge la pagina dei risultati", async () => {
  let chiesto = "";
  const fetchFalso = async (url) => {
    chiesto = String(url);
    return { ok: true, text: async () => pagina([video("aaaaaaaaaaa", "Titolo", "Canale", "3:00")]) };
  };
  const r = await cercaVideo("  una   canzone ", { fetchFn: fetchFalso });
  assert.match(chiesto, /search_query=una%20canzone/);
  assert.equal(r[0].id, "aaaaaaaaaaa");
});

test("cercaVideo: con la chiave usa l'API; se fallisce ripiega sulla pagina", async () => {
  const chiamate = [];
  const fetchFalso = async (url) => {
    chiamate.push(String(url));
    if (String(url).includes("googleapis")) return { ok: false };
    return { ok: true, text: async () => pagina([video("bbbbbbbbbbb", "Dalla pagina", "C", "2:00")]) };
  };
  const r = await cercaVideo("x canzone", { apiKey: "CHIAVE", fetchFn: fetchFalso });
  assert.equal(chiamate.length, 2);
  assert.equal(r[0].id, "bbbbbbbbbbb");

  const fetchApi = async () => ({ ok: true, json: async () => ({ items: [{ id: { videoId: "zzzzzzzzzzz" }, snippet: { title: "Rock &amp; Roll", channelTitle: "Chan" } }] }) });
  const r2 = await cercaVideo("rock", { apiKey: "CHIAVE", fetchFn: fetchApi });
  assert.equal(r2[0].title, "Rock & Roll");
});

test("cercaVideo: richiesta vuota → nessuna chiamata", async () => {
  assert.deepEqual(await cercaVideo("   ", { fetchFn: async () => assert.fail("non doveva chiamare") }), []);
});
