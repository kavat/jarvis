#!/usr/bin/env bash
# deploy/compose/update.sh — aggiorna Jarvis e i servizi, tenendo i dati.
#   sudo ./update.sh            (se la cartella è un clone git fa prima git pull)
# Immagini dei servizi (nginx, FreeLLMAPI, Home Assistant, VoiceStudio): riscaricate; Jarvis: ricostruito dal codice.
set -eu
. "$(dirname "${BASH_SOURCE[0]}")/environment.sh"
case "${1:-}" in --dry-run|--prova) echo "[dry-run] git pull; $DCF build; pull; up -d (backup first)"; exit 0 ;; esac
"$QUI/backup.sh" || echo "  ! backup non riuscito: continuo comunque"
if [ -d "$QUI/../../.git" ]; then git -C "$QUI/../.." pull --ff-only || echo "  ! git pull non riuscito: uso il codice che c'è"; fi
$DCF build
$DCF pull --ignore-buildable || true
$DCF up -d --remove-orphans
docker image prune -f >/dev/null 2>&1 || true
echo "  ✓ aggiornato. Controllo:  $QUI/check.sh"
