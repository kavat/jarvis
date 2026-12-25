#!/usr/bin/env bash
# ============================================================================
# deploy/standalone/backup.sh — copia i dati di Jarvis (memoria, impostazioni, chiavi, rubrica)
# ============================================================================
# Parte da solo ogni notte (jarvis-backup.timer). A mano:  sudo /opt/jarvis/deploy/standalone/backup.sh
# Salva in /var/backups/jarvis/jarvis-dati-AAAAMMGG-HHMM.tar.gz e tiene le ultime 14 copie.
# NON salva la cache delle voci e i modelli scaricati (si rigenerano): il file resta piccolo.
# ATTENZIONE: contiene anche le chiavi segrete (data/secrets.json): per questo il file è leggibile solo da root.
# ============================================================================
set -eu
CARTELLA="${CARTELLA:-/opt/jarvis}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/jarvis}"
TENERE="${TENERE:-14}"

[ -d "$CARTELLA/data" ] || { echo "Non trovo $CARTELLA/data" >&2; exit 1; }
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
DEST="$BACKUP_DIR/jarvis-dati-$(date +%Y%m%d-%H%M).tar.gz"
umask 077
tar -czf "$DEST" -C "$CARTELLA" --exclude='data/tts-cache' --exclude='data/models' data
echo "Backup creato: $DEST ($(du -h "$DEST" | cut -f1))"

# FreeLLMAPI (se installato): database + chiave di cifratura, in un file a parte.
FLD="$CARTELLA/.config/FreeLLMAPI"
if [ -f /etc/jarvis/freellmapi.env ]; then
  FL="$BACKUP_DIR/jarvis-freellmapi-$(date +%Y%m%d-%H%M).tar.gz"
  if [ -d "$FLD" ]; then
    tar -czf "$FL" -C "$FLD" . -C /etc/jarvis freellmapi.env && echo "Backup FreeLLMAPI creato: $FL"
  else
    tar -czf "$FL" -C /etc/jarvis freellmapi.env && echo "Salvata solo la chiave di cifratura di FreeLLMAPI: $FL"
  fi
  ls -1t "$BACKUP_DIR"/jarvis-freellmapi-*.tar.gz 2>/dev/null | tail -n +"$((TENERE + 1))" | while read -r vecchio; do rm -f "$vecchio"; done
fi

# Home Assistant (se installato): configurazione, login Amazon e dati (senza il database storico, che è grande).
if [ -d /var/lib/homeassistant ]; then
  HA="$BACKUP_DIR/jarvis-homeassistant-$(date +%Y%m%d-%H%M).tar.gz"
  tar -czf "$HA" --exclude='home-assistant_v2.db*' --exclude='*.log*' -C /var/lib/homeassistant . && echo "Backup Home Assistant creato: $HA"
  ls -1t "$BACKUP_DIR"/jarvis-homeassistant-*.tar.gz 2>/dev/null | tail -n +"$((TENERE + 1))" | while read -r vecchio; do rm -f "$vecchio"; done
fi

# Elimina le copie più vecchie, tenendo le ultime $TENERE.
ls -1t "$BACKUP_DIR"/jarvis-dati-*.tar.gz 2>/dev/null | tail -n +"$((TENERE + 1))" | while read -r vecchio; do
  rm -f "$vecchio"
done
