#!/bin/sh
echo "backup" >> "$CALLS"
[ -n "${FAKE_BACKUP_FAIL:-}" ] && { echo "ERREUR" >&2; exit 1; }
echo "Sauvegarde créée : ./backups/ipam-20261101T080000Z.sql.gz (1,2M)"
