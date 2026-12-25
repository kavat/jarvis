#!/usr/bin/env bash
# deploy/compose/backup.sh — copia dei dati (senza modelli e cache) in /var/backups/jarvis-stack, ne tiene 14.
set -eu
. "$(dirname "${BASH_SOURCE[0]}")/environment.sh"
DEST_DIR="${BACKUP_DIR:-/var/backups/jarvis-stack}"; TENERE="${TENERE:-14}"
mkdir -p "$DEST_DIR"; chmod 700 "$DEST_DIR"
DEST="$DEST_DIR/jarvis-stato-$(date +%Y%m%d-%H%M).tar.gz"
# Esclusi: modelli di VoiceStudio e di Ollama (si riscaricano), cache voce, database storico di Home Assistant.
tar -czf "$DEST" -C "$QUI" \
  --exclude='stato/voicestudio' --exclude='stato/ollama' --exclude='stato/jarvis/tts-cache' --exclude='stato/jarvis/models' \
  --exclude='home-assistant_v2.db*' --exclude='*.log*' stato .env
chmod 600 "$DEST"
echo "Backup creato: $DEST ($(du -h "$DEST" | cut -f1))  — contiene chiavi e login: custodiscilo."
ls -1t "$DEST_DIR"/jarvis-stato-*.tar.gz 2>/dev/null | tail -n +"$((TENERE + 1))" | while read -r vecchio; do rm -f "$vecchio"; done
