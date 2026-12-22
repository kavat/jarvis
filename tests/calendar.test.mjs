// Test di calendar.mjs: lettura dei calendari iCal e degli eventi ripetuti.
// Si usano orari in UTC (finale "Z") così i risultati non dipendono dal fuso del computer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseICS, occurrences } from "../calendar.mjs";

const ICS = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:a1",
  "SUMMARY:Riunione\\, settimanale",
  "LOCATION:Sala 2",
  "DTSTART:20261201T090000Z",
  "DTEND:20261201T100000Z",
  "RRULE:FREQ=WEEKLY;BYDAY=TU",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:b2",
  "SUMMARY:Pranzo",
  "DTSTART:20261203T120000Z",
  "DTEND:20261203T130000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:c3",
  "SUMMARY:Annullato",
  "STATUS:CANCELLED",
  "DTSTART:20261204T120000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

test("parseICS: legge gli eventi, salta quelli annullati e toglie gli a-capo/escape", () => {
  const eventi = parseICS(ICS);
  assert.equal(eventi.length, 2);
  assert.equal(eventi[0].summary, "Riunione, settimanale");
  assert.equal(eventi[0].location, "Sala 2");
});

test("parseICS: gestisce le righe lunghe spezzate (continuazione con spazio)", () => {
  const testo = ["BEGIN:VEVENT", "UID:x", "SUMMARY:Titolo molto", "  lungo", "DTSTART:20261201T090000Z", "END:VEVENT"].join("\r\n");
  const [ev] = parseICS(testo);
  assert.match(ev.summary, /^Titolo molto/);
});

test("occurrences: espande l'evento settimanale e ordina per data", () => {
  const eventi = parseICS(ICS);
  const da = new Date("2026-12-01T00:00:00Z");
  const a = new Date("2026-12-16T00:00:00Z");
  const occ = occurrences(eventi, da, a);
  assert.deepEqual(
    occ.map((o) => `${o.title}@${o.start.toISOString()}`),
    [
      "Riunione, settimanale@2026-12-01T09:00:00.000Z",
      "Pranzo@2026-12-03T12:00:00.000Z",
      "Riunione, settimanale@2026-12-08T09:00:00.000Z",
      "Riunione, settimanale@2026-12-15T09:00:00.000Z",
    ]
  );
});

test("occurrences: fuori dalla finestra richiesta non esce nulla", () => {
  const eventi = parseICS(ICS);
  const occ = occurrences(eventi, new Date("2027-06-01T00:00:00Z"), new Date("2027-06-02T00:00:00Z"));
  assert.equal(occ.filter((o) => o.title === "Pranzo").length, 0);
});

test("occurrences: COUNT limita le ripetizioni", () => {
  const testo = [
    "BEGIN:VEVENT",
    "UID:g",
    "SUMMARY:Giornaliero",
    "DTSTART:20261201T080000Z",
    "DTEND:20261201T083000Z",
    "RRULE:FREQ=DAILY;COUNT=3",
    "END:VEVENT",
  ].join("\r\n");
  const occ = occurrences(parseICS(testo), new Date("2026-11-30T00:00:00Z"), new Date("2026-12-31T00:00:00Z"));
  assert.equal(occ.length, 3);
});

test("occurrences: EXDATE esclude una singola data", () => {
  const testo = [
    "BEGIN:VEVENT",
    "UID:g",
    "SUMMARY:Giornaliero",
    "DTSTART:20261201T080000Z",
    "DTEND:20261201T083000Z",
    "RRULE:FREQ=DAILY;COUNT=3",
    "EXDATE:20261202T080000Z",
    "END:VEVENT",
  ].join("\r\n");
  const occ = occurrences(parseICS(testo), new Date("2026-11-30T00:00:00Z"), new Date("2026-12-31T00:00:00Z"));
  assert.deepEqual(
    occ.map((o) => o.start.toISOString()),
    ["2026-12-01T08:00:00.000Z", "2026-12-03T08:00:00.000Z"]
  );
});

test("parseICS: gli eventi di tutto il giorno sono riconosciuti", () => {
  const testo = ["BEGIN:VEVENT", "UID:d", "SUMMARY:Festa", "DTSTART;VALUE=DATE:20261225", "END:VEVENT"].join("\r\n");
  const [ev] = parseICS(testo);
  assert.equal(ev.start.allDay, true);
});

test("parseICS: testo che non è un calendario → nessun evento", () => {
  assert.deepEqual(parseICS("ciao a tutti"), []);
});
