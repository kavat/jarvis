#!/usr/bin/env bash
# Caricato da check.sh, update.sh, backup.sh: trova «docker compose» e la cartella dei dati.
QUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATO="$QUI/stato"
if docker compose version >/dev/null 2>&1; then DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then DC="docker-compose"
else echo "  ✗ Docker compose non trovato: lancia prima install.sh" >&2; exit 1; fi
DCF="$DC -f $QUI/docker-compose.yml --project-directory $QUI"
