#!/usr/bin/env bash
# deploy/compose/update.sh — aggiorna Jarvis e i servizi, tenendo i dati e le scelte fatte all'installazione.
#   sudo ./update.sh            (se la cartella è un clone git fa prima git pull)
# Rilancia install.sh con le stesse scelte di prima (servizi e modello letti da .env): così ogni correzione
# del progetto (configurazione, rete, link, avahi, firewall…) si applica da sola anche a un'installazione esistente.
# Jarvis viene ricostruito dal codice nuovo, le immagini degli altri servizi riscaricate.
set -eu
QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
case "${1:-}" in --dry-run|--prova) echo "[dry-run] backup; git pull; install.sh con le scelte salvate in .env (build, pull, up -d, riparazioni)"; exit 0 ;; esac
. "$QUI/environment.sh"
chmod +x "$QUI"/*.sh "$QUI"/../standalone/*.sh 2>/dev/null || true   # se la copia ha perso i permessi di esecuzione
"$QUI/backup.sh" || echo "  ! backup non riuscito: continuo comunque"
if [ -d "$QUI/../../.git" ]; then git -C "$QUI/../.." pull --ff-only || echo "  ! git pull non riuscito: uso il codice che c'è"; fi
leggi() { sed -n "s/^$1=//p" "$QUI/.env" 2>/dev/null | head -n1; }
PROFILI=",$(leggi COMPOSE_PROFILES),"
OPZ=""
if [ -f "$QUI/.env" ]; then
  case "$PROFILI" in *,freellmapi,*) ;; *) OPZ="$OPZ --no-freellmapi" ;; esac
  case "$PROFILI" in *,homeassistant,*) ;; *) OPZ="$OPZ --no-homeassistant" ;; esac
  case "$PROFILI" in *,voicestudio,*) ;; *) OPZ="$OPZ --no-voicestudio" ;; esac
  case "$PROFILI" in *,ollama,*) ;; *) OPZ="$OPZ --no-ollama" ;; esac
  M="$(leggi OLLAMA_MODELLO)"; [ -z "$M" ] || OPZ="$OPZ --model $M"
fi
# shellcheck disable=SC2086
exec "$QUI/install.sh" $OPZ
