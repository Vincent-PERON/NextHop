#!/usr/bin/env bash
# Essais de l'agent avec un « docker » factice : aucun conteneur réel, aucun réseau. Lancer :  updater/test/run.sh
set -uo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PASS=0; FAIL=0

ok()   { PASS=$((PASS+1)); printf '  ✔ %s\n' "$1"; }
ko()   { FAIL=$((FAIL+1)); printf '  ✖ %s\n' "$1"; }
check() { if eval "$2"; then ok "$1"; else ko "$1   [$2]"; fi; }

# Nouvelle « installation » factice ; renvoie son dossier dans $T
setup() {
  T="$(mktemp -d)"
  mkdir -p "$T/inst/updater" "$T/inst/updates" "$T/bin"
  cp "$SRC/nexthop-updater.sh" "$T/inst/updater/"
  printf 'DOMAIN=x\nNEXTHOP_VERSION=1.0.0\nSECRET=ne-pas-journaliser\n' > "$T/inst/.env"; chmod 600 "$T/inst/.env"
  echo 1.0.0 > "$T/running"
  : > "$T/calls.log"
  cp "$SRC/test/fake-backup.sh" "$T/inst/backup.sh"
  chmod +x "$T/inst/backup.sh"
  cp "$SRC/test/fake-docker" "$T/bin/docker"
  chmod +x "$T/bin/docker"
  export T CALLS="$T/calls.log" PATH="$T/bin:$PATH" HEALTH_TIMEOUT=2 HEALTH_INTERVAL=1 PULL_TIMEOUT=10
  unset FAKE_VERIFY FAKE_BACKUP_FAIL FAKE_PULL_FAIL FAKE_UP_FAIL FAKE_BROKEN
}
send() { printf '%s' "${1:-{\"protocol\":1\}}" > "$T/inst/updates/request.json"; }
run()  { bash "$T/inst/updater/nexthop-updater.sh" --once >/dev/null 2>&1; }
st()   { cat "$T/inst/updates/status.json" 2>/dev/null; }
calls(){ cat "$T/calls.log"; }
env_version() { sed -n 's/^NEXTHOP_VERSION=//p' "$T/inst/.env"; }

echo "Succès (sans migration)"
setup; send; run
check "phase finale « done »" 'st | grep -q "\"phase\":\"done\""'
check "version de .env mise à jour" '[ "$(env_version)" = 1.1.0 ]'
line() { calls | grep -n -m1 "$1" | cut -d: -f1; }
check "ordre : vérification, sauvegarde, téléchargement, relance" '[ -n "$(line "docker run")" ] && [ "$(line "docker run")" -lt "$(line "^backup")" ] && [ "$(line "^backup")" -lt "$(line "pull avec")" ] && [ "$(line "pull avec")" -lt "$(line "compose up")" ]'
check "nom de la sauvegarde exposé (sans chemin)" 'st | grep -q "\"backup_file\":\"ipam-20261101T080000Z.sql.gz\""'
check "images tirées avec la version cible" 'calls | grep -q "pull avec NEXTHOP_VERSION=1.1.0"'
check "demande consommée" '[ ! -e "$T/inst/updates/request.json" ] && [ ! -e "$T/inst/updates/.work/request.json" ]'
check "droits de .env conservés (600)" '[ "$(stat -f %Lp "$T/inst/.env" 2>/dev/null || stat -c %a "$T/inst/.env")" = 600 ]'
check "secrets de .env absents du journal et du statut" '! grep -rq "ne-pas-journaliser" "$T/inst/updates"'
check "signe de vie écrit" 'grep -q "\"protocol\":1" "$T/inst/updates/agent.json"'
check "la vérification tourne sans réseau, sans droits, en lecture seule" 'calls | grep "docker run" | grep -q -- "--network none" && calls | grep "docker run" | grep -q -- "--cap-drop ALL" && calls | grep "docker run" | grep -q -- "--read-only"'

echo "Demande refusée par la vérification"
setup; export FAKE_VERIFY=refused; send; run
check "échec sans modification" 'st | grep -q "\"phase\":\"failed\"" && st | grep -q "\"rollback\":\"none\""'
check "motif relayé" 'st | grep -q "pas propos"'
check "ni sauvegarde, ni téléchargement, ni relance" '! calls | grep -qE "^backup|pull|compose.* up"'
check ".env intact" '[ "$(env_version)" = 1.0.0 ]'

echo "Sauvegarde en échec"
setup; export FAKE_BACKUP_FAIL=1; send; run
check "échec, rien de modifié" 'st | grep -q "\"phase\":\"failed\"" && [ "$(env_version)" = 1.0.0 ] && ! calls | grep -q "pull avec"'

echo "Téléchargement en échec"
setup; export FAKE_PULL_FAIL=1; send; run
check "échec, .env intact, aucune relance" 'st | grep -q "\"phase\":\"failed\"" && [ "$(env_version)" = 1.0.0 ] && ! calls | grep -q " up"'

echo "Nouvelle version défaillante, sans migration → retour arrière automatique"
setup; export FAKE_BROKEN=1.1.0; send; run
check "statut rolled_back / automatic" 'st | grep -q "\"phase\":\"rolled_back\"" && st | grep -q "\"rollback\":\"automatic\""'
check ".env remis à la version précédente" '[ "$(env_version)" = 1.0.0 ]'
check "ancienne version en service" '[ "$(cat "$T/running")" = 1.0.0 ]'

echo "Nouvelle version défaillante, avec migration → pas de retour arrière automatique"
setup; export FAKE_VERIFY=migration FAKE_BROKEN=1.1.0; send; run
check "statut failed / manual" 'st | grep -q "\"phase\":\"failed\"" && st | grep -q "\"rollback\":\"manual\""'
check "une seule relance (pas de bascule sur l'ancienne version)" '[ "$(calls | grep -c " up")" = 1 ]'

echo "Relance en échec"
setup; export FAKE_UP_FAIL=1; send; run
check "échec signalé, retour arrière tenté" 'st | grep -qE "\"phase\":\"(failed|rolled_back)\""'

echo "Demandes hostiles"
setup; ln -s /etc/hostname "$T/inst/updates/request.json"; run
check "lien symbolique ignoré, rien d'exécuté" '! calls | grep -q "docker run" && [ ! -e "$T/inst/updates/status.json" ]'
setup; head -c 700000 /dev/zero > "$T/inst/updates/request.json"; run
check "fichier géant ignoré" '! calls | grep -q "docker run" && [ ! -e "$T/inst/updates/request.json" ]'
setup; mkdir "$T/inst/updates/request.json"; run
check "dossier à la place du fichier ignoré" '! calls | grep -q "docker run"'

printf '\n%d réussi(s), %d échec(s)\n' "$PASS" "$FAIL"
[ "$FAIL" = 0 ]
