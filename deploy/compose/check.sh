#!/usr/bin/env bash
# deploy/compose/check.sh — verifica che tutti i contenitori di Jarvis funzionino.   sudo ./check.sh
set -u
. "$(dirname "${BASH_SOURCE[0]}")/environment.sh"
bene() { printf '  ✓ %s\n' "$*"; }
male() { printf '  ✗ %s\n' "$*"; PROBLEMI=1; }
nota() { printf '  · %s\n' "$*"; }
PROBLEMI=0
echo; echo "Contenitori:"; $DCF ps --format 'table {{.Service}}\t{{.Status}}' 2>/dev/null || $DCF ps
attivo() { [ -n "$($DCF ps --status running --services 2>/dev/null | grep -x "$1")" ]; }
codice() { curl -ks -o /dev/null -m 6 -w '%{http_code}' "$1" 2>/dev/null; }

echo; echo "Controlli:"
for s in nginx jarvis; do attivo "$s" && bene "$s in funzione" || male "$s NON è in funzione  →  $DC logs $s"; done
C="$(codice https://127.0.0.1/)"; [ "$C" = 200 ] && bene "Jarvis risponde in HTTPS (443)" || male "Jarvis su 443 dà $C  →  $DC logs jarvis nginx"
if attivo freellmapi; then
  C="$(codice https://127.0.0.1:3443/)"; case "$C" in 2??|3??) bene "FreeLLMAPI risponde (3443)";; *) male "FreeLLMAPI dà $C  →  $DC logs freellmapi";; esac
  ST="$(curl -ks -m 6 https://127.0.0.1/api/setup | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const f=JSON.parse(d).free||{};console.log(`fonte=${f.source||"nessuna"} online=${f.online} chiave_ok=${f.keyOk} ai_pronte=${f.ready}`)}catch{console.log("illeggibile")}})' 2>/dev/null || echo "illeggibile (serve node sul server per questo dettaglio)")"
  nota "Jarvis ↔ FreeLLMAPI: $ST"
else nota "FreeLLMAPI non attivo (cervello gratuito assente)"; fi
if attivo homeassistant; then
  C="$(codice https://127.0.0.1:8443/)"; case "$C" in 2??|3??) bene "Home Assistant risponde (8443)";; *) male "Home Assistant dà $C (il primo avvio dura qualche minuto)  →  $DC logs homeassistant";; esac
  AL="$(curl -ks -m 8 https://127.0.0.1/api/alexa/stato)"
  case "$AL" in *'"collegato":true'*) bene "Jarvis ↔ Home Assistant collegati"
      case "$AL" in *'"altoparlanti":[]'*) nota "Home Assistant non vede ancora nessun Echo: manca il login Amazon (Alexa Media Player)";; esac ;;
    *) male "Jarvis ↔ Home Assistant: $AL" ;; esac
else nota "Home Assistant non attivo (niente Alexa)"; fi
if attivo voicestudio; then
  C="$(codice https://127.0.0.1:3943/health)"; [ "$C" = 200 ] && bene "VoiceStudio pronto" || nota "VoiceStudio non ancora pronto (HTTP $C): al primo avvio scarica i modelli  →  $DC logs -f voicestudio"
else nota "VoiceStudio non attivo (voce premium assente)"; fi
attivo ollama && bene "Ollama in funzione" || nota "Ollama non attivo"
echo; [ "$PROBLEMI" = 0 ] && echo "Tutto a posto." || { echo "Ci sono problemi: leggi le righe con ✗."; exit 1; }
