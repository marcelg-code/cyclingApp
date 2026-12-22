#!/bin/sh
# Taegliche Sicherung der Community-Daten (14 Tage aufbewahren). Als root per cron:
#   15 3 * * * /opt/rideapp-community/backup.sh
set -eu
SRC=/var/lib/rideapp-community/community.json
DST=/var/backups/rideapp-community
umask 077
mkdir -p "$DST"
[ -f "$SRC" ] && cp "$SRC" "$DST/community-$(date +%F).json"
find "$DST" -name 'community-*.json' -mtime +14 -delete
