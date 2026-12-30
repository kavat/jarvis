// ============================================================================
// lib/agenti.mjs — Jarvis coordinatore di una squadra di agenti
// ============================================================================
// Un AGENTE è un «piccolo Jarvis» con un ruolo, uno o più compiti e un'AI sua (con FreeLLMAPI ogni agente
// può avere un modello diverso). Una MISSIONE è l'obiettivo comune che l'utente dichiara: Jarvis lo spezza
// in compiti, crea gli agenti e li lascia lavorare insieme.
//
// Cosa NON fa (per sicurezza): gli agenti non eseguono comandi, non toccano file, non navigano. Ragionano,
// scrivono sulla BACHECA condivisa, si scrivono tra loro, chiedono all'utente e consegnano un risultato.
//
// Tutto gira nel SERVER (non nel browser): se la pagina di Jarvis si chiude o va in standby i compiti
// proseguono. Lo stato è salvato su disco a ogni passo, così anche un riavvio del server li riprende.
//
// Questo modulo non conosce HTTP né FreeLLMAPI: riceve dall'esterno
//   ragiona({ brain, system, user, sessione, signal }) → testo     (la chiamata all'AI)
//   carica() / salva(stato)                                         (il disco)
//   modelli() → ["id-modello", ...]                                 (le AI disponibili, per assegnarne una a testa)
// così si prova con un'AI finta (tests/agenti.test.mjs).
// ============================================================================

import { randomUUID } from "node:crypto";

export const LIMITI = Object.freeze({
  maxAgenti: 8,             // agenti vivi contemporaneamente
  maxPassiCompito: 8,       // giri di ragionamento per ogni compito, poi si chiude con quello che c'è
  maxChiamateMissione: 160, // tetto di chiamate all'AI per missione (i piani gratuiti hanno limiti giornalieri)
  paralleli: 2,             // chiamate all'AI contemporanee in tutto
  pausaMs: 800,             // pausa tra due passi dello stesso agente
  maxLog: 60,
  esauritaMs: 30 * 60_000,                    // un'AI che ha finito i crediti non si ritenta per 30 minuti
  attesaCreditiMs: [2, 5, 15, 30].map((m) => m * 60_000), // se sono finite TUTTE: si riprova dopo 2, 5, 15, 30 minuti (poi ogni 30)
  maxAttese: 6,                               // dopo 6 attese per i crediti (~2 ore) l'agente si ferma con ERRORE
  avvisoCreditiMs: 15 * 60_000,               // a voce si avvisa al massimo una volta ogni 15 minuti
  maxBacheca: 80,
  maxAnnunci: 60,
  maxDomande: 100,
  testo: { nota: 700, domanda: 400, risultato: 1800, obiettivo: 600, compito: 400, nome: 24 },
});

const STATI_AGENTE = ["inattivo", "lavora", "attesa-utente", "attesa-crediti", "finito", "errore", "fermo"];

/** L'errore dice «crediti/limite finiti»? (429, 402, «quota», «rate limit», «credit»…) */
export function eQuota(e) {
  const st = Number(e?.status);
  if (st === 429 || st === 402) return true;
  return /quota|credit|credito|crediti|rate.?limit|too many requests|exhaust|esaurit|insufficient|billing|limite (?:giornaliero|raggiunto)|all (?:providers|models)|no (?:available|healthy|ready)|nessuna ai/i.test(String(e?.message || e || ""));
}

// -------------------------------------------------------------------- utilità pure

/** Toglie caratteri di controllo e accorcia. */
export function pulisci(t, max) {
  const s = String(t ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const norm = (t) =>
  String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Primo oggetto JSON bilanciato che trova nel testo (i modelli piccoli aggiungono chiacchiere o ```). */
export function estraiJson(testo) {
  const s = String(testo || "");
  for (let i = s.indexOf("{"); i >= 0 && i < s.length; i = s.indexOf("{", i + 1)) {
    let prof = 0, inStr = false, esc = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") prof++;
      else if (c === "}" && --prof === 0) {
        try { return JSON.parse(s.slice(i, j + 1)); } catch { break; }
      }
    }
  }
  return null;
}

/**
 * Capisce cosa ha deciso un agente. Accetta {"azione":"nota|messaggio|domanda|fine", ...}.
 * Se l'AI risponde in testo libero (capita coi modelli piccoli) lo si tratta come consegna del risultato.
 */
export function leggiAzione(testo) {
  const j = estraiJson(testo);
  const az = norm(j?.azione || j?.action || "");
  if (j && ["nota", "messaggio", "domanda", "fine"].includes(az)) {
    return {
      azione: az,
      testo: String(j.testo ?? j.text ?? j.risultato ?? j.result ?? ""),
      a: String(j.a ?? j.to ?? ""),
    };
  }
  // JSON tagliato a metà (i modelli locali hanno poco spazio per rispondere): si recupera quel che c'è
  const az2 = /"azione"\s*:\s*"(nota|messaggio|domanda|fine)"/i.exec(String(testo || ""));
  if (az2) {
    const t = /"(?:testo|text|risultato)"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(String(testo));
    const a = /"a"\s*:\s*"([^"]*)"/.exec(String(testo));
    return { azione: az2[1].toLowerCase(), testo: (t?.[1] || "").replace(/\\n/g, " ").replace(/\\"/g, '"'), a: a?.[1] || "", troncato: true };
  }
  const libero = pulisci(testo, LIMITI.testo.risultato);
  return libero ? { azione: "fine", testo: libero, a: "", libero: true } : null;
}

/** Piano del coordinatore: {"agenti":[{"nome","ruolo","compiti":[...]}]} → lista pulita, mai vuota. */
export function leggiPiano(testo, obiettivo, n) {
  const j = estraiJson(testo);
  const lista = Array.isArray(j?.agenti) ? j.agenti : [];
  const visti = new Set();
  const out = [];
  for (const x of lista) {
    const compiti = (Array.isArray(x?.compiti) ? x.compiti : [x?.compito]).map((c) => pulisci(c, LIMITI.testo.compito)).filter(Boolean).slice(0, 4);
    if (!compiti.length) continue;
    let nome = pulisci(x?.nome, LIMITI.testo.nome) || `Agente ${out.length + 1}`;
    while (visti.has(norm(nome))) nome = pulisci(`${nome} ${out.length + 1}`, LIMITI.testo.nome);
    visti.add(norm(nome));
    out.push({ nome, ruolo: pulisci(x?.ruolo, 120) || "assistente", compiti });
    if (out.length >= n) break;
  }
  if (!out.length) out.push({ nome: "Agente 1", ruolo: "assistente", compiti: [pulisci(obiettivo, LIMITI.testo.compito)] });
  return out;
}

// -------------------------------------------------------------------- il gestore

/**
 * @param {object} o
 * @param {(x:{brain:object,system:string,user:string,sessione:string,signal?:AbortSignal})=>Promise<string>} o.ragiona
 * @param {()=>Promise<object|null>} [o.carica]
 * @param {(stato:object)=>Promise<void>} [o.salva]
 * @param {()=>Promise<string[]>} [o.modelli]
 * @param {()=>number} [o.ora]
 * @param {object} [o.limiti]  sovrascrive LIMITI (nei test: pause a zero)
 */
export function creaGestoreAgenti({ ragiona, carica = async () => null, salva = async () => {}, modelli = async () => [], ora = Date.now, limiti = {} }) {
  const L = { ...LIMITI, ...limiti };
  const S = { versione: 1, missioni: [], agenti: [], domande: [], annunci: [] };
  const corse = new Map(); // idAgente → { ctrl, promessa }
  let inUso = 0; // chiamate all'AI in corso
  const coda = [];
  let timerSalva = null;
  let pronto = false;
  const esaurite = new Map();   // modello → fino a quando non si ritenta
  const timerCrediti = new Map(); // idAgente → timer di ripresa
  let ultimoAvvisoCrediti = 0;

  // ---- disco
  const programmaSalvataggio = () => {
    if (timerSalva) return;
    timerSalva = setTimeout(async () => {
      timerSalva = null;
      await salva(JSON.parse(JSON.stringify(S))).catch(() => {});
    }, 150);
    timerSalva.unref?.();
  };
  const subito = async () => {
    clearTimeout(timerSalva);
    timerSalva = null;
    await salva(JSON.parse(JSON.stringify(S))).catch(() => {});
  };

  // ---- semaforo: i piani gratuiti non reggono troppe chiamate insieme
  const slot = () =>
    new Promise((ok) => {
      const parti = () => { inUso++; ok(); };
      if (inUso < L.paralleli) parti(); else coda.push(parti);
    });
  const libera = () => { inUso--; coda.shift()?.(); };
  async function chiama(args) {
    await slot();
    try { return await ragiona(args); } finally { libera(); }
  }

  const dorme = (ms, signal) =>
    new Promise((ok) => {
      if (!ms) return ok();
      const t = setTimeout(ok, ms);
      signal?.addEventListener("abort", () => { clearTimeout(t); ok(); }, { once: true });
    });

  // ---- ricerche
  const trova = (rif) => {
    const r = String(rif ?? "").trim();
    if (!r) return null;
    const perId = S.agenti.find((a) => a.id === r);
    if (perId) return perId;
    const num = /^(?:agente\s*)?(\d{1,2})$/i.exec(norm(r));
    if (num && S.agenti[Number(num[1]) - 1]) return S.agenti[Number(num[1]) - 1];
    const n = norm(r).replace(/^agente /, "");
    return S.agenti.find((a) => norm(a.nome) === n) || S.agenti.find((a) => norm(a.nome).startsWith(n) && n.length >= 2) || null;
  };
  const missione = (id) => S.missioni.find((m) => m.id === id);
  const annuncia = (tipo, extra) => {
    S.annunci.push({ id: randomUUID().slice(0, 8), tipo, ...extra, t: ora(), letto: false });
    if (S.annunci.length > L.maxAnnunci) S.annunci.splice(0, S.annunci.length - L.maxAnnunci);
  };
  const scrivi = (a, testo) => {
    a.log.push({ t: ora(), testo: pulisci(testo, 240) });
    if (a.log.length > L.maxLog) a.log.splice(0, a.log.length - L.maxLog);
    a.ultimaAttivita = ora();
  };
  /** L'agente si ferma per un errore, finiti i tentativi di ripresa: si salva il MOTIVO vero (lo vede la finestra) e lo si annuncia a voce. */
  function fallisci(a, motivo, tentativi = 0) {
    const m = pulisci(motivo, 220) || "errore sconosciuto";
    a.stato = "errore";
    a.errore = { testo: m, t: ora(), tentativi, compito: a.compiti.find((c) => c.stato !== "fatto")?.titolo || "" };
    annullaRiprova(a);
    scrivi(a, `ERRORE, mi fermo${tentativi ? ` dopo ${tentativi} tentativi` : ""}: ${m}`);
    annuncia("errore", { agenteId: a.id, testo: `l'agente ${a.nome} si è fermato${tentativi ? ` dopo ${tentativi} tentativi` : ""}. Motivo: ${m}. Puoi rimetterlo al lavoro dalla finestra degli agenti, oppure dire: riprendi l'agente ${a.nome}.` });
    programmaSalvataggio();
  }

  // ---- crediti finiti
  const disponibili = async () => {
    const t = ora();
    for (const [m, fino] of esaurite) if (fino <= t) esaurite.delete(m);
    try { return (await modelli()).filter((m) => m && !esaurite.has(m)); } catch { return []; }
  };
  /** Un'AI ha finito i crediti: la si mette da parte e all'agente se ne dà un'altra (preferendo una non usata dai colleghi). */
  async function ruota(a, modello) {
    if (modello) esaurite.set(modello, ora() + L.esauritaMs);
    const liberi = await disponibili();
    const usate = new Set(S.agenti.filter((x) => x.id !== a.id).map((x) => x.brain?.model));
    const nuova = liberi.find((m) => !usate.has(m)) || liberi[0] || "";
    scrivi(a, modello ? `L'AI ${modello} ha finito i crediti: ${nuova ? `passo a ${nuova}` : "uso la scelta automatica"}.` : "Crediti finiti: uso la scelta automatica.");
    a.brain = { ...a.brain, model: nuova };
  }
  const oraBreve = (t) => new Date(t).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  /** Nessuna AI risponde per i crediti: l'agente aspetta e riprova da solo (2, 5, 15, 30 minuti…). */
  function aspettaCrediti(a) {
    a.attese = (a.attese || 0) + 1;
    if (a.attese > L.maxAttese) {
      fallisci(a, `i crediti delle AI sono rimasti finiti per tutti i tentativi (${L.maxAttese} attese, ultima ripresa senza successo)`, L.maxAttese);
      return;
    }
    const scala = L.attesaCreditiMs;
    const attesa = scala[Math.min(a.attese - 1, scala.length - 1)];
    a.stato = "attesa-crediti";
    a.riprovaAlle = ora() + attesa;
    scrivi(a, `Crediti delle AI finiti: riprovo alle ${oraBreve(a.riprovaAlle)}.`);
    if (ora() - ultimoAvvisoCrediti > L.avvisoCreditiMs) {
      ultimoAvvisoCrediti = ora();
      annuncia("crediti", { agenteId: a.id, testo: `i crediti delle intelligenze artificiali sono finiti. Gli agenti aspettano e riprovano da soli alle ${oraBreve(a.riprovaAlle)}; i compiti non vanno persi.` });
    }
    programmaRiprova(a, attesa);
  }
  function programmaRiprova(a, ms) {
    clearTimeout(timerCrediti.get(a.id));
    const t = setTimeout(() => {
      timerCrediti.delete(a.id);
      if (a.stato !== "attesa-crediti" || !S.agenti.includes(a)) return;
      a.stato = "lavora";
      esaurite.clear(); // si riprova da capo con tutte le AI
      scrivi(a, "Riprovo dopo l'attesa per i crediti.");
      avviaAgente(a);
    }, Math.max(0, ms));
    t.unref?.();
    timerCrediti.set(a.id, t);
  }
  const annullaRiprova = (a) => { clearTimeout(timerCrediti.get(a.id)); timerCrediti.delete(a.id); };

  // ---- prompt
  const SISTEMA = (a, m) => `Sei «${a.nome}», un agente di una squadra coordinata da Jarvis. Ruolo: ${a.ruolo}.
Obiettivo comune della squadra: ${m?.obiettivo || "(nessuno: lavoro singolo)"}.
Lavori da solo sul tuo compito, ragionando: non puoi eseguire programmi, aprire file o siti.
A ogni passo rispondi con UN SOLO oggetto JSON su una riga, senza altro testo, in uno di questi modi:
{"azione":"nota","testo":"..."}            scrivi sulla bacheca condivisa un dato utile a tutti
{"azione":"messaggio","a":"NomeAgente","testo":"..."}   scrivi a un altro agente
{"azione":"domanda","testo":"..."}         chiedi all'utente SOLO se senza la sua risposta non puoi proseguire
{"azione":"fine","testo":"..."}            consegna il risultato del compito (completo, in italiano, chiaro)
Quando hai abbastanza per rispondere, consegna con "fine": non girare a vuoto.`;

  const cosaVede = (a, t) => {
    const m = missione(a.missioneId);
    const bacheca = (m?.bacheca || []).slice(-6).map((b) => `- ${b.da}: ${pulisci(b.testo, 280)}`).join("\n") || "(vuota)";
    const posta = (a.posta || []).map((p) => `- da ${p.da}: ${pulisci(p.testo, 280)}`).join("\n");
    const risposte = (a.risposte || []).map((r) => `- alla tua domanda «${pulisci(r.domanda, 120)}» l'utente ha risposto: ${pulisci(r.testo, 300)}`).join("\n");
    const prima = (t.passi || []).slice(-3).map((p) => `- ${p}`).join("\n");
    const colleghi = S.agenti.filter((x) => x.id !== a.id && x.missioneId === a.missioneId).map((x) => x.nome).join(", ");
    return [
      `COMPITO ORA: ${t.titolo}`,
      colleghi ? `Colleghi: ${colleghi}` : "",
      `BACHECA (ultime note):\n${bacheca}`,
      posta ? `MESSAGGI PER TE:\n${posta}` : "",
      risposte ? `RISPOSTE DELL'UTENTE:\n${risposte}` : "",
      prima ? `COSA HAI GIÀ FATTO IN QUESTO COMPITO:\n${prima}` : "",
      `Passo ${(t.passi || []).length + 1} di al massimo ${L.maxPassiCompito}. Rispondi col JSON.`,
    ].filter(Boolean).join("\n\n");
  };

  // ---- ciclo di un agente
  async function ciclo(a, ctrl) {
    try {
      while (a.stato === "lavora" && !ctrl.signal.aborted && S.agenti.includes(a)) {
        const t = a.compiti.find((x) => x.stato !== "fatto");
        if (!t) { chiudiAgente(a); break; }
        const m = missione(a.missioneId);
        if (m && m.chiamate >= L.maxChiamateMissione) {
          fallisci(a, `raggiunto il tetto di ${L.maxChiamateMissione} chiamate all'AI per questa missione`);
          break;
        }
        t.stato = "in corso";
        t.passi ||= [];
        if (t.passi.length >= L.maxPassiCompito) {
          consegna(a, t, "(compito chiuso con quanto raccolto finora: troppi passi) " + (t.passi.at(-1) || ""));
          continue;
        }
        let testo;
        try {
          if (m) m.chiamate++;
          const daRuotare = [];
          testo = await chiama({
            brain: a.brain, system: SISTEMA(a, m), user: cosaVede(a, t), sessione: `agente-${a.id}`, signal: ctrl.signal,
            segnala: (ev) => { if (ev?.tipo === "esaurita") daRuotare.push(ev.model || ""); }, // l'AI fissata ha finito i crediti ma una di ripiego ha risposto
          });
          for (const mod of daRuotare) await ruota(a, mod);
          a.tentativiCrediti = 0;
          a.attese = 0;
        } catch (e) {
          if (ctrl.signal.aborted) break;
          if (eQuota(e)) {
            if (m) m.chiamate--; // un tentativo a vuoto non consuma il tetto della missione
            await ruota(a, a.brain?.model || "");
            if ((await disponibili()).length === 0 || (a.tentativiCrediti || 0) >= 1) { aspettaCrediti(a); break; }
            a.tentativiCrediti = (a.tentativiCrediti || 0) + 1; // un solo giro con un'altra AI prima di mettersi in attesa
            continue;
          }
          a.errori = (a.errori || 0) + 1;
          scrivi(a, `L'AI non ha risposto (${pulisci(e?.message, 90)}), riprovo.`);
          if (a.errori >= 3) fallisci(a, `l'AI non risponde (${pulisci(e?.message, 140) || "nessun dettaglio"})`, a.errori);
          else await dorme(L.pausaMs * 3, ctrl.signal);
          programmaSalvataggio();
          continue;
        }
        if (ctrl.signal.aborted || !S.agenti.includes(a)) break;
        a.errori = 0;
        a.posta = [];
        a.risposte = [];
        const x = leggiAzione(testo);
        if (!x) { t.passi.push("(risposta vuota)"); programmaSalvataggio(); await dorme(L.pausaMs, ctrl.signal); continue; }
        if (x.azione === "nota") {
          const nota = pulisci(x.testo, L.testo.nota);
          if (nota && m) { m.bacheca.push({ da: a.nome, testo: nota, t: ora() }); if (m.bacheca.length > L.maxBacheca) m.bacheca.splice(0, m.bacheca.length - L.maxBacheca); }
          t.passi.push(`nota: ${pulisci(nota, 100)}`);
          scrivi(a, `Nota sulla bacheca: ${nota}`);
        } else if (x.azione === "messaggio") {
          const dest = trova(x.a);
          const msg = pulisci(x.testo, L.testo.nota);
          if (dest && dest.id !== a.id && msg) {
            (dest.posta ||= []).push({ da: a.nome, testo: msg });
            if (["finito", "inattivo"].includes(dest.stato) && dest.compiti.some((c) => c.stato !== "fatto")) avviaAgente(dest);
            scrivi(a, `Messaggio a ${dest.nome}: ${msg}`);
            t.passi.push(`messaggio a ${dest.nome}`);
          } else {
            t.passi.push("messaggio senza destinatario valido: ignorato");
          }
        } else if (x.azione === "domanda") {
          const q = pulisci(x.testo, L.testo.domanda);
          if (!q) { t.passi.push("domanda vuota"); continue; }
          const d = { id: randomUUID().slice(0, 8), agenteId: a.id, testo: q, creata: ora(), stato: "aperta", risposta: "" };
          S.domande.push(d);
          if (S.domande.length > L.maxDomande) S.domande.splice(0, S.domande.length - L.maxDomande);
          a.stato = "attesa-utente";
          a.domandaId = d.id;
          scrivi(a, `Domanda per te: ${q}`);
          annuncia("domanda", { agenteId: a.id, domandaId: d.id, testo: q });
          t.passi.push(`domanda all'utente: ${pulisci(q, 80)}`);
        } else {
          consegna(a, t, pulisci(x.testo, L.testo.risultato));
        }
        programmaSalvataggio();
        if (a.stato === "lavora") await dorme(L.pausaMs, ctrl.signal);
      }
    } catch (e) {
      if (S.agenti.includes(a) && a.stato === "lavora") fallisci(a, `errore imprevisto: ${pulisci(e?.message || e, 160)}`);
    } finally {
      corse.delete(a.id);
      programmaSalvataggio();
      verificaMissione(a.missioneId);
    }
  }

  function consegna(a, t, risultato) {
    t.stato = "fatto";
    t.risultato = risultato || "(nessun risultato)";
    const m = missione(a.missioneId);
    if (m) m.bacheca.push({ da: a.nome, testo: `RISULTATO «${pulisci(t.titolo, 60)}»: ${pulisci(t.risultato, 400)}`, t: ora() });
    scrivi(a, `Compito concluso: ${t.titolo}`);
    if (!a.compiti.some((c) => c.stato !== "fatto")) chiudiAgente(a);
  }
  function chiudiAgente(a) {
    if (a.stato === "lavora") { a.stato = "finito"; scrivi(a, "Ho finito tutti i miei compiti."); }
  }

  /** Quando tutti gli agenti della missione hanno finito (o si sono fermati) il coordinatore scrive il riepilogo. */
  async function verificaMissione(id) {
    const m = missione(id);
    if (!m || m.stato !== "attiva" || m.chiudendo) return;
    const suoi = S.agenti.filter((a) => a.missioneId === id);
    if (!suoi.length || suoi.some((a) => a.stato === "lavora" || a.stato === "attesa-utente" || a.stato === "attesa-crediti" || corse.has(a.id))) return;
    if (suoi.some((a) => a.stato === "fermo" || a.stato === "inattivo")) return; // in pausa: si aspetta l'utente
    m.chiudendo = true;
    const risultati = suoi.flatMap((a) => a.compiti.filter((c) => c.stato === "fatto").map((c) => `${a.nome} — ${c.titolo}: ${pulisci(c.risultato, 500)}`)).join("\n");
    let riepilogo = "";
    try {
      riepilogo = pulisci(await chiama({
        brain: m.coordinatore,
        system: "Sei Jarvis, coordinatore di una squadra di agenti. Scrivi in italiano, in poche frasi chiare, il risultato finale della missione.",
        user: `Obiettivo: ${m.obiettivo}\n\nRisultati degli agenti:\n${risultati || "(nessuno)"}\n\nScrivi il riepilogo finale per l'utente.`,
        sessione: `missione-${m.id}`,
      }), 1500);
    } catch {}
    const problemi = suoi.filter((a) => a.stato === "errore").map((a) => `${a.nome}: ${a.errore?.testo || "errore"}`).join("; ");
    m.riepilogo = (riepilogo || risultati.slice(0, 1500) || "Nessun risultato prodotto.") + (problemi ? ` PROBLEMI: ${problemi}.` : "");
    m.stato = suoi.some((a) => a.stato === "errore") ? "incompleta" : "conclusa";
    m.chiudendo = false;
    m.fine = ora();
    annuncia("missione", { missioneId: m.id, testo: `Missione ${m.stato}: ${pulisci(m.obiettivo, 80)}. ${pulisci(m.riepilogo, 220)}` });
    programmaSalvataggio();
  }

  function avviaAgente(a) {
    if (corse.has(a.id)) return;
    if (!["lavora", "inattivo", "finito"].includes(a.stato)) return;
    if (!a.compiti.some((c) => c.stato !== "fatto")) return;
    a.stato = "lavora";
    const ctrl = new AbortController();
    corse.set(a.id, { ctrl, promessa: ciclo(a, ctrl) });
    programmaSalvataggio();
  }

  // ---- API
  async function scegliModello(indice) {
    try {
      const m = await disponibili();
      return m.length ? m[indice % m.length] : "";
    } catch { return ""; }
  }

  function nuovoAgente({ nome, ruolo, compiti, missioneId, modello, kind }) {
    const a = {
      id: randomUUID().slice(0, 8),
      nome: pulisci(nome, L.testo.nome) || `Agente ${S.agenti.length + 1}`,
      ruolo: pulisci(ruolo, 120) || "assistente",
      brain: { kind: kind || "free", model: modello || "" },
      missioneId: missioneId || "",
      stato: "inattivo",
      compiti: compiti.map((c) => ({ id: randomUUID().slice(0, 6), titolo: pulisci(c, L.testo.compito), stato: "da fare", passi: [] })),
      log: [],
      posta: [],
      risposte: [],
      errori: 0,
      creato: ora(),
      ultimaAttivita: ora(),
    };
    scrivi(a, `Creato. Ruolo: ${a.ruolo}.`);
    S.agenti.push(a);
    return a;
  }

  const api = {
    /** Pronto dopo aver riletto il disco; riprende i compiti rimasti a metà. */
    async avvia() {
      const salvato = await carica().catch(() => null);
      if (salvato && Array.isArray(salvato.agenti)) {
        Object.assign(S, { missioni: salvato.missioni || [], agenti: salvato.agenti, domande: salvato.domande || [], annunci: salvato.annunci || [] });
        for (const a of S.agenti) {
          if (!STATI_AGENTE.includes(a.stato)) a.stato = "fermo";
          a.posta ||= []; a.risposte ||= []; a.log ||= [];
        }
        for (const m of S.missioni) m.chiudendo = false;
      }
      pronto = true;
      for (const a of S.agenti) {
        if (a.stato === "lavora") { scrivi(a, "Il server è ripartito: riprendo da dove ero."); avviaAgente(a); }
        else if (a.stato === "attesa-crediti") programmaRiprova(a, (a.riprovaAlle || 0) - ora());
      }
      for (const m of S.missioni.filter((x) => x.stato === "attiva")) verificaMissione(m.id);
      return api;
    },

    limiti: L,

    /** Foto per l'interfaccia (niente segreti). */
    stato() {
      return {
        agenti: S.agenti.map((a) => ({
          id: a.id, nome: a.nome, ruolo: a.ruolo, stato: a.stato, brain: a.brain, missioneId: a.missioneId,
          compiti: a.compiti.map((c) => ({ id: c.id, titolo: c.titolo, stato: c.stato, passi: (c.passi || []).length, risultato: c.risultato || "" })),
          compitoAttuale: a.compiti.find((c) => c.stato !== "fatto")?.titolo || "",
          fatti: a.compiti.filter((c) => c.stato === "fatto").length,
          totale: a.compiti.length,
          log: a.log.slice(-8),
          ultimaAttivita: a.ultimaAttivita,
          riprovaAlle: a.stato === "attesa-crediti" ? a.riprovaAlle : 0,
          errore: a.stato === "errore" ? a.errore || { testo: "errore sconosciuto", t: a.ultimaAttivita, tentativi: 0 } : null,
          domanda: a.stato === "attesa-utente" ? S.domande.find((d) => d.id === a.domandaId && d.stato === "aperta") || null : null,
        })),
        missioni: S.missioni.map((m) => ({ id: m.id, obiettivo: m.obiettivo, stato: m.stato, riepilogo: m.riepilogo || "", creata: m.creata, bacheca: m.bacheca.slice(-6), chiamate: m.chiamate })),
        domandeAperte: S.domande.filter((d) => d.stato === "aperta"),
        annunci: S.annunci.filter((x) => !x.letto),
        limiti: { maxAgenti: L.maxAgenti, maxChiamateMissione: L.maxChiamateMissione },
      };
    },

    /** Dichiara l'obiettivo: il coordinatore lo spezza, crea gli agenti e li avvia. */
    async creaMissione({ obiettivo, n = 3, coordinatore = { kind: "free", model: "auto:fast" } } = {}) {
      const ob = pulisci(obiettivo, L.testo.obiettivo);
      if (!ob) throw new Error("manca l'obiettivo");
      const liberi = L.maxAgenti - S.agenti.length;
      if (liberi <= 0) throw new Error(`ci sono già ${L.maxAgenti} agenti: eliminane qualcuno`);
      const quanti = Math.max(1, Math.min(Number(n) || 3, liberi));
      let piano;
      const m = { id: randomUUID().slice(0, 8), obiettivo: ob, stato: "attiva", creata: ora(), bacheca: [], chiamate: 0, coordinatore };
      S.missioni.push(m);
      try {
        m.chiamate++;
        const testo = await chiama({
          brain: coordinatore,
          system: `Sei Jarvis, coordinatore di una squadra di agenti AI. Spezzi un obiettivo in compiti per al massimo ${quanti} agenti che lavorano in parallelo e collaborano.
Rispondi SOLO con JSON: {"agenti":[{"nome":"NomeBreve","ruolo":"cosa fa","compiti":["compito 1","compito 2"]}]}
Compiti concreti e piccoli (1-3 per agente). Se l'obiettivo è semplice usa meno agenti. Gli agenti ragionano e scrivono, non eseguono programmi.`,
          user: `Obiettivo: ${ob}`,
          sessione: `missione-${m.id}`,
        });
        piano = leggiPiano(testo, ob, quanti);
      } catch {
        piano = leggiPiano("", ob, quanti);
      }
      const creati = [];
      const base = S.agenti.length; // un'AI diversa per ogni agente: si parte da dove era arrivata la squadra
      for (const [i, p] of piano.entries()) {
        creati.push(nuovoAgente({ ...p, missioneId: m.id, modello: await scegliModello(base + i) }));
      }
      for (const a of creati) { a.stato = "lavora"; avviaAgente(a); }
      await subito();
      return { missione: m.id, agenti: creati.map((a) => ({ id: a.id, nome: a.nome, ruolo: a.ruolo, modello: a.brain.model })) };
    },

    /** Un agente singolo (con o senza missione). `modello` forza una AI precisa. */
    async creaAgente({ nome, ruolo, compito, modello, missioneId = "" } = {}) {
      if (S.agenti.length >= L.maxAgenti) throw new Error(`ci sono già ${L.maxAgenti} agenti: eliminane qualcuno`);
      const c = pulisci(compito, L.testo.compito);
      if (!c) throw new Error("manca il compito");
      let mid = missioneId;
      if (!mid) {
        const m = { id: randomUUID().slice(0, 8), obiettivo: c, stato: "attiva", creata: ora(), bacheca: [], chiamate: 0, coordinatore: { kind: "free", model: "auto:fast" } };
        S.missioni.push(m);
        mid = m.id;
      }
      const a = nuovoAgente({ nome, ruolo, compiti: [c], missioneId: mid, modello: modello || (await scegliModello(S.agenti.length)) });
      a.stato = "lavora";
      avviaAgente(a);
      await subito();
      return { id: a.id, nome: a.nome, modello: a.brain.model };
    },

    cerca: trova,

    /** Ferma (in pausa, riprendibile). */
    ferma(rif) {
      const a = trova(rif);
      if (!a) return null;
      corse.get(a.id)?.ctrl.abort();
      annullaRiprova(a);
      if (["lavora", "attesa-utente", "attesa-crediti"].includes(a.stato)) { a.stato = "fermo"; scrivi(a, "Fermato dall'utente."); }
      programmaSalvataggio();
      return a.nome;
    },
    riprendi(rif) {
      const a = trova(rif);
      if (!a) return null;
      if (["fermo", "errore", "inattivo", "attesa-crediti"].includes(a.stato)) {
        annullaRiprova(a);
        esaurite.clear();
        a.stato = "lavora"; a.errori = 0; a.tentativiCrediti = 0; a.attese = 0; a.errore = null;
        const m = missione(a.missioneId); if (m && m.stato !== "attiva") m.stato = "attiva";
        scrivi(a, "Ripreso.");
        avviaAgente(a);
      }
      return a.nome;
    },
    elimina(rif) {
      const a = trova(rif);
      if (!a) return null;
      corse.get(a.id)?.ctrl.abort();
      annullaRiprova(a);
      S.agenti.splice(S.agenti.indexOf(a), 1);
      for (const d of S.domande) if (d.agenteId === a.id && d.stato === "aperta") d.stato = "annullata";
      for (const x of S.annunci) if (x.agenteId === a.id) x.letto = true;
      programmaSalvataggio();
      verificaMissione(a.missioneId);
      return a.nome;
    },
    eliminaTutti() {
      const n = S.agenti.length;
      for (const m of S.missioni) if (m.stato === "attiva") { m.stato = "annullata"; m.fine = ora(); }
      for (const a of [...S.agenti]) api.elimina(a.id);
      return n;
    },
    fermaTutti() { return S.agenti.map((a) => api.ferma(a.id)).filter(Boolean); },
    annullaMissione(id) {
      const m = missione(id) || S.missioni.filter((x) => x.stato === "attiva").at(-1);
      if (!m) return null;
      m.stato = "annullata"; m.fine = ora();
      for (const a of S.agenti.filter((x) => x.missioneId === m.id)) api.ferma(a.id);
      programmaSalvataggio();
      return m.obiettivo;
    },

    /** L'utente risponde a una domanda: la risposta va all'agente che la aspetta e lui riparte. */
    rispondi(domandaId, testo) {
      const d = S.domande.find((x) => x.id === domandaId && x.stato === "aperta");
      if (!d) throw new Error("domanda non trovata o già risposta");
      const r = pulisci(testo, 600);
      if (!r) throw new Error("risposta vuota");
      d.stato = "risposta"; d.risposta = r; d.risposta_t = ora();
      for (const x of S.annunci) if (x.domandaId === d.id) x.letto = true;
      const a = S.agenti.find((x) => x.id === d.agenteId);
      if (a) {
        (a.risposte ||= []).push({ domanda: d.testo, testo: r });
        scrivi(a, `Risposta dell'utente: ${r}`);
        if (a.stato === "attesa-utente") { a.stato = "lavora"; avviaAgente(a); }
      }
      programmaSalvataggio();
      return a?.nome || "";
    },
    segnaLetti(ids) {
      const set = new Set(ids || []);
      for (const x of S.annunci) if (set.has(x.id)) x.letto = true;
      programmaSalvataggio();
    },

    /** Per i test e per lo spegnimento ordinato: aspetta che nessun agente sia in corso, poi salva. */
    async attendi() {
      for (let giri = 0; giri < 4; giri++) {
        while (corse.size) await Promise.allSettled([...corse.values()].map((c) => c.promessa));
        await new Promise((r) => setTimeout(r, 10));
      }
      await subito();
    },
    async spegni() {
      for (const t of timerCrediti.values()) clearTimeout(t);
      for (const c of corse.values()) c.ctrl.abort();
      await Promise.allSettled([...corse.values()].map((c) => c.promessa));
      await subito();
    },
    get pronto() { return pronto; },
  };
  return api;
}
