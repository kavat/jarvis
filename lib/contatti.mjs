// ============================================================================
// lib/contatti.mjs — La rubrica: lettura dei contatti e ricerca per nome
// ============================================================================
// Funzioni "pure" (nessuna rete, nessun file): leggono il testo di una rubrica vCard
// (.vcf, il formato che esportano iPhone/iCloud, Google Contatti e Android) e cercano
// un contatto a partire da ciò che l'utente ha DETTO a voce (quindi anche scritto in modo
// un po' sbagliato dal riconoscimento vocale: «Rosi» invece di «Rossi»).
//
// I contatti restano sul computer: non vengono mai mandati a nessuna AI.
// ============================================================================

/** Decodifica un valore "quoted-printable" (vCard 2.1: «=C3=A8» → «è»). */
function decodificaQp(valore) {
  const byte = [];
  const testo = String(valore).replace(/=\r?\n/g, "");
  for (let i = 0; i < testo.length; i++) {
    if (testo[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(testo.slice(i + 1, i + 3))) {
      byte.push(parseInt(testo.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      byte.push(...Buffer.from(testo[i], "utf8"));
    }
  }
  return Buffer.from(byte).toString("utf8");
}

/** Toglie le protezioni vCard (\, \; \n) da un valore di testo. */
const sprotegge = (v) => String(v).replace(/\\n/gi, " ").replace(/\\([,;\\:])/g, "$1");

function tipoNumero(parametri) {
  const t = parametri.join(",").toUpperCase();
  if (/CELL|MOBILE|IPHONE/.test(t)) return "cellulare";
  if (/HOME/.test(t)) return "casa";
  if (/WORK/.test(t)) return "lavoro";
  return "altro";
}

/**
 * Normalizza un numero di telefono in forma internazionale («333 123 4567» → «+393331234567»).
 * Restituisce `null` se non sembra un numero (meno di 6 o più di 15 cifre).
 * @param {string} grezzo
 * @param {string} [prefisso] - Prefisso del paese da aggiungere ai numeri senza «+» (predefinito Italia).
 * @returns {string|null}
 */
export function normalizzaNumero(grezzo, prefisso = "+39") {
  let s = String(grezzo || "").replace(/[^\d+]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  s = s.replace(/(?!^)\+/g, ""); // un «+» ha senso solo all'inizio
  if (!s.startsWith("+")) s = prefisso + s;
  const cifre = s.replace(/\D/g, "").length;
  return cifre >= 6 && cifre <= 15 ? s : null;
}

/**
 * Legge il testo di un file .vcf (vCard 2.1, 3.0 o 4.0).
 * @param {string} testo
 * @param {string} [prefisso] - Prefisso paese per i numeri senza «+».
 * @returns {{nome:string, numeri:{tipo:string, numero:string}[]}[]} Solo i contatti con nome e almeno un numero.
 */
export function leggiVcf(testo, prefisso = "+39") {
  // 1. «Spiegare» le righe lunghe: una riga che inizia con spazio continua la precedente;
  //    nei campi quoted-printable una riga che finisce con «=» continua nella successiva.
  const grezze = String(testo || "").replace(/\r\n?/g, "\n").split("\n");
  const righe = [];
  for (const r of grezze) {
    if (/^[ \t]/.test(r) && righe.length) righe[righe.length - 1] += r.slice(1);
    else if (righe.length && /QUOTED-PRINTABLE/i.test(righe[righe.length - 1]) && righe[righe.length - 1].endsWith("=")) {
      righe[righe.length - 1] = righe[righe.length - 1].slice(0, -1) + r;
    } else righe.push(r);
  }

  const contatti = [];
  let c = null;
  for (const riga of righe) {
    if (/^BEGIN:VCARD/i.test(riga)) {
      c = { fn: "", n: "", org: "", numeri: [] };
      continue;
    }
    if (/^END:VCARD/i.test(riga)) {
      if (c) {
        const nome = (c.fn || c.n || c.org).replace(/\s+/g, " ").trim();
        const visti = new Set();
        const numeri = c.numeri.filter((x) => (visti.has(x.numero) ? false : visti.add(x.numero)));
        if (nome && numeri.length) contatti.push({ nome, numeri });
      }
      c = null;
      continue;
    }
    if (!c) continue;
    const m = /^([^:]+):(.*)$/.exec(riga);
    if (!m) continue;
    const [nomeProp, ...parametri] = m[1].replace(/^[\w-]+\./, "").split(";"); // via il prefisso «item1.»
    const prop = nomeProp.toUpperCase();
    let valore = m[2];
    if (parametri.some((p) => /QUOTED-PRINTABLE/i.test(p))) valore = decodificaQp(valore);
    if (prop === "FN") c.fn = sprotegge(valore);
    else if (prop === "N") {
      const [cognome = "", nome = ""] = valore.split(";");
      c.n = `${sprotegge(nome)} ${sprotegge(cognome)}`;
    } else if (prop === "ORG") c.org = sprotegge(valore.split(";")[0]);
    else if (prop === "TEL") {
      const numero = normalizzaNumero(valore.replace(/^tel:/i, ""), prefisso);
      if (numero) c.numeri.push({ tipo: tipoNumero(parametri), numero });
    }
  }
  return contatti;
}

/**
 * Unisce più rubriche (es. file .vcf + Contatti del Mac): lo stesso nome diventa un solo
 * contatto con tutti i suoi numeri, senza doppioni.
 */
export function unisciContatti(...liste) {
  const mappa = new Map();
  for (const lista of liste) {
    for (const c of lista || []) {
      const chiave = normalizzaNome(c.nome);
      if (!chiave) continue;
      const esistente = mappa.get(chiave) || { nome: c.nome, numeri: [] };
      for (const n of c.numeri || []) if (!esistente.numeri.some((x) => x.numero === n.numero)) esistente.numeri.push(n);
      mappa.set(chiave, esistente);
    }
  }
  return [...mappa.values()];
}

// ---------------------------------------------------------------- ricerca
/** Minuscolo, senza accenti né punteggiatura: «Zoë  D'Amico» → «zoe d amico». */
export function normalizzaNome(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const INUTILI = new Set(["il", "lo", "la", "le", "i", "gli", "un", "uno", "una", "mio", "mia", "miei", "mie", "suo", "sua", "di", "a", "al", "alla", "del", "della", "da", "signor", "signora", "sig"]);

function distanza(a, b) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  let prec = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prec[j] + 1, cur[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cur;
  }
  return prec[n];
}

/** «Come suona» una parola in italiano: bianchi e bianki, rossi e rosi diventano uguali. */
function fonetica(parola) {
  return parola
    .replace(/ch/g, "k")
    .replace(/gh/g, "g")
    .replace(/ph/g, "f")
    .replace(/c(?=[aou])/g, "k")
    .replace(/q/g, "k")
    .replace(/h/g, "")
    .replace(/(.)\1+/g, "$1");
}

/** Quanto una parola detta somiglia a una parola del nome: 1 uguale, 0,9 stesso suono, 0,85 inizio uguale, 0,7 quasi uguale, 0 per niente. */
function somiglianza(detta, delNome) {
  if (detta === delNome) return 1;
  if (detta.length >= 3 && delNome.startsWith(detta)) return 0.85;
  const fd = fonetica(detta);
  const fn = fonetica(delNome);
  if (fd.length >= 3 && fd === fn) return 0.9;
  const d = Math.min(distanza(detta, delNome), distanza(fd, fn));
  if (detta.length >= 4 && d <= 1) return 0.7;
  if (detta.length >= 6 && d <= 2) return 0.7;
  return 0;
}

/**
 * Cerca nella rubrica il contatto che l'utente ha nominato.
 * @param {{nome:string, numeri:{tipo:string,numero:string}[]}[]} contatti
 * @param {string} richiesta - Es. «mario rossi», «mamma», «il dottor bianchi».
 * @returns {{
 *   esito: "nessuno"|"sicuro"|"conferma"|"scelta",
 *   risultati: {nome:string, numeri:{tipo:string,numero:string}[], punteggio:number, numeroPreferito:string|null}[]
 * }}
 *   - `sicuro`: un solo contatto convincente → si può chiamare;
 *   - `conferma`: un solo contatto ma il nome è approssimativo → meglio chiedere «intendi…?»;
 *   - `scelta`: più contatti plausibili → chiedere quale;
 *   - `nessuno`: niente.
 */
export function cercaContatto(contatti, richiesta) {
  const q = normalizzaNome(richiesta).split(" ").filter((t) => t && !INUTILI.has(t));
  if (!q.length) return { esito: "nessuno", risultati: [] };
  const intero = q.join(" ");

  const trovati = [];
  for (const c of contatti || []) {
    const nomeNorm = normalizzaNome(c.nome);
    const parole = nomeNorm.split(" ").filter(Boolean);
    let punteggio = 0;
    if (nomeNorm === intero) punteggio = 100;
    else {
      const libere = [...parole];
      const voti = [];
      for (const detta of q) {
        let migliore = 0;
        let indice = -1;
        libere.forEach((p, i) => {
          const s = somiglianza(detta, p);
          if (s > migliore) [migliore, indice] = [s, i];
        });
        if (!migliore) {
          voti.length = 0;
          break;
        }
        libere.splice(indice, 1);
        voti.push(migliore);
      }
      if (voti.length === q.length) {
        const media = voti.reduce((a, b) => a + b, 0) / voti.length;
        punteggio = 50 + 40 * media + (libere.length === 0 ? 5 : 0) - 2 * libere.length;
      }
    }
    if (punteggio > 0) trovati.push({ ...c, punteggio, numeroPreferito: numeroPreferito(c) });
  }
  trovati.sort((a, b) => b.punteggio - a.punteggio || a.nome.localeCompare(b.nome));
  const risultati = trovati.slice(0, 5);
  if (!risultati.length) return { esito: "nessuno", risultati };

  const [primo, secondo] = risultati;
  if (primo.punteggio >= 85 && (!secondo || primo.punteggio - secondo.punteggio >= 12)) return { esito: "sicuro", risultati };
  if (!secondo) return { esito: "conferma", risultati };
  return { esito: "scelta", risultati };
}

/**
 * Il numero da chiamare se non serve chiedere nulla: l'unico numero, oppure l'unico cellulare.
 * @returns {string|null} `null` se ci sono più numeri e bisogna chiedere quale.
 */
export function numeroPreferito(contatto) {
  const numeri = contatto?.numeri || [];
  if (numeri.length === 1) return numeri[0].numero;
  const cellulari = numeri.filter((n) => n.tipo === "cellulare");
  return cellulari.length === 1 ? cellulari[0].numero : null;
}

/** Il numero fa parte della rubrica? (Serve a impedire che qualcuno faccia chiamare numeri a caso.) */
export function numeroInRubrica(contatti, numero) {
  const n = normalizzaNumero(numero);
  return !!n && (contatti || []).some((c) => c.numeri.some((x) => x.numero === n));
}
