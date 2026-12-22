// ============================================================================
// lib/think.mjs — Filtro per i "pensieri" <think>...</think> dei modelli AI
// ============================================================================
// Alcuni modelli (DeepSeek-R1, Qwen3, QwQ...) scrivono il loro ragionamento
// interno tra i tag <think> e </think>. Quel testo NON va letto ad alta voce.
// Il testo arriva a pezzetti (token) e un tag può essere spezzato a metà
// ("<thi" + "nk>"): per questo serve un filtro che si ricorda cosa ha già visto.
//
// Regola del progetto: lo stesso filtro esiste anche nel browser
// (`stripThinkTags` in testo.js). Se cambi uno, controlla l'altro.
// ============================================================================

/**
 * Crea un filtro che scarta in tempo reale i blocchi <think>...</think> e
 * <thinking>...</thinking>, anche quando i tag arrivano spezzati su più pezzi.
 * @param {function(string): void} onCleanText - Chiamata solo con il testo "pulito"
 *   (quello che si può mostrare e leggere ad alta voce).
 * @returns {{ push: function(string): void, flush: function(): void }}
 *   `push` riceve ogni pezzetto grezzo; `flush` va chiamato a fine risposta.
 */
export function createThinkStripper(onCleanText) {
  let inThink = false; // vero mentre siamo dentro <think>...</think>
  let tagBuf = "";     // pezzo di tag incompleto, tenuto in attesa del pezzo successivo

  const push = (chunk) => {
    if (!chunk) return;
    let data = tagBuf + chunk;
    tagBuf = "";
    let out = "";

    while (data.length > 0) {
      if (!inThink) {
        const lt = data.indexOf("<");
        if (lt === -1) {
          out += data; // nessun '<': è tutto testo normale
          break;
        }
        if (lt > 0) {
          out += data.slice(0, lt);
          data = data.slice(lt);
        }
        const gt = data.indexOf(">");
        if (gt === -1) {
          // Tag non ancora chiuso: se potrebbe diventare <think> lo teniamo da parte.
          if (/^<\/?(?:t(?:h(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?)?)?$/i.test(data)) {
            tagBuf = data;
          } else {
            out += data;
          }
          break;
        }
        const tag = data.slice(0, gt + 1);
        if (/^<think(?:ing)?\b[^>]*>$/i.test(tag)) {
          inThink = true; // da qui in poi si scarta tutto fino a </think>
          data = data.slice(gt + 1);
        } else {
          out += tag; // un tag qualsiasi che non è <think>: passa
          data = data.slice(gt + 1);
        }
      } else {
        const chiusura = data.match(/<\/think(?:ing)?\s*>/i);
        if (chiusura) {
          inThink = false;
          data = data.slice(chiusura.index + chiusura[0].length);
        } else {
          // Teniamo solo gli ultimi 12 caratteri, nel caso "</think>" sia spezzato.
          if (data.length > 12) data = data.slice(-12);
          tagBuf = data;
          break;
        }
      }
    }

    if (out) onCleanText(out);
  };

  // A fine risposta, se è rimasto un pezzo che non era un <think>, lo emettiamo.
  const flush = () => {
    if (!inThink && tagBuf) onCleanText(tagBuf);
    tagBuf = "";
  };

  return { push, flush };
}

/**
 * Toglie l'etichetta "Jarvis:" (o "Assistente:") che i modelli piccoli a volte scrivono
 * all'inizio della risposta, come in un copione. Non va né mostrata né letta a voce.
 * Trattiene i primi caratteri finché non è chiaro se c'è l'etichetta, poi lascia passare tutto.
 * @param {(testo: string) => void} onText - Riceve il testo pulito.
 * @returns {{ push: (pezzo: string) => void, flush: () => void }}
 */
export function creaFiltroEtichetta(onText) {
  let iniziale = "";
  let deciso = false;
  let emesso = false;
  const invia = (t) => {
    if (!emesso) t = t.replace(/^\s+/, ""); // dopo i due punti c'è uno spazio che non serve
    if (!t) return;
    emesso = true;
    onText(t);
  };
  const ETICHETTA = /^\s*(?:j\.?a\.?r\.?v\.?i\.?s\.?|assistente|assistant)\s*:\s*/i;
  const decidi = () => {
    deciso = true;
    const pulito = iniziale.replace(ETICHETTA, "");
    iniziale = "";
    if (pulito) invia(pulito);
  };
  return {
    push(pezzo) {
      if (!pezzo) return;
      if (deciso) return invia(pezzo);
      iniziale += pezzo;
      // L'etichetta, se c'è, sta nei primi ~16 caratteri e finisce con i due punti.
      if (/:/.test(iniziale) || iniziale.length >= 16) decidi();
    },
    flush() {
      if (!deciso) decidi();
    },
  };
}
