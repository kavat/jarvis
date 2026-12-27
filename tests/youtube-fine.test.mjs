import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { YouTubePlayer } from "../youtube.js";

function lettore() {
  const chiuse = [];
  const l = new YouTubePlayer({ windows: { close: (id) => chiuse.push(id), setTitle() {} } });
  l.player = { destroy() {}, getVideoData: () => ({}) , loadVideoById() { chiuse.push("CARICATO"); } };
  l.candidati = [{ id: "a" }, { id: "b" }];
  return { l, chiuse };
}

test("youtube: a fine video la finestra si chiude e non parte il video successivo", async () => {
  const { l, chiuse } = lettore();
  l.suCambioStato(0);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(chiuse, ["video-youtube"]);
});

test("youtube: durante la riproduzione o la pausa la finestra resta aperta", async () => {
  const { l, chiuse } = lettore();
  for (const s of [3, 1, 2]) l.suCambioStato(s);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(chiuse, []);
});

test("youtube: si carica sempre un solo video, mai una playlist", () => {
  const src = readFileSync(new URL("../youtube.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\blist:|loadPlaylist|cuePlaylist/);
});
