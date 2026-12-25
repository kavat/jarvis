#!/usr/bin/env bash
# deploy/compose/info.sh — mostra indirizzi e codici per i PRIMI ACCESSI (una volta sola).   sudo ./info.sh
# Lo lancia anche install.sh in fondo; puoi rilanciarlo quando vuoi (non cambia nulla).
set -u
. "$(dirname "${BASH_SOURCE[0]}")/environment.sh"
leggi() { sed -n "s/^$1=//p" "$QUI/.env" 2>/dev/null | head -n1; }
HOST="$(leggi JARVIS_HOST)"; HOST="${HOST:-$(hostname).local}"
PROFILI="$(leggi COMPOSE_PROFILES)"
ha() { case ",$PROFILI," in *",$1,"*) return 0;; esac; return 1; }

echo
echo "================ PRIMI ACCESSI (una volta sola) ================"
echo "  Jarvis:  https://$HOST   (il browser avvisa del certificato: Avanzate → Procedi)"
if ha freellmapi; then
  echo
  echo "  1) FreeLLMAPI — cervello gratuito:  https://$HOST:3443"
  CODICE="$($DCF logs freellmapi 2>&1 | grep -i 'setup code' | tail -n1)"
  if [ -n "$CODICE" ]; then
    echo "     Alla prima apertura chiede il «setup code». Eccolo:"
    echo "       $CODICE"
  else
    echo "     Il «setup code» non è ancora nei log (o l'account esiste già). Per cercarlo:"
    echo "       cd $QUI && $DC logs freellmapi 2>&1 | grep -i 'setup code'"
  fi
  echo "     Poi crea l'account, vai su Keys e incolla le chiavi gratuite."
fi
if ha voicestudio; then
  echo
  echo "  2) VoiceStudio — voce premium:  https://$HOST:3943"
  echo "     La pagina chiede una «API key»: è questa (la genera l'installazione, sta anche nel file $QUI/.env):"
  echo "       $(leggi OMNIVOICE_API_KEY)"
  echo "     Al primo avvio scarica ~2,4 GB di modelli:  cd $QUI && $DC logs -f voicestudio"
  echo "     Jarvis la usa già da solo (CONFIGURA → voce → VoiceStudio)."
fi
if ha homeassistant; then
  echo
  echo "  3) Home Assistant — Alexa:  https://$HOST:8443   (dalla rete di casa entra senza password)"
  echo "     Impostazioni → Dispositivi e servizi → Aggiungi integrazione → «Alexa Media Player»,"
  echo "     poi accedi con il tuo account Amazon (il login lo puoi fare solo tu)."
fi
echo "==============================================================="
