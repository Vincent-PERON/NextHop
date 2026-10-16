#!/usr/bin/env bash
# Agent de mise à jour FACTICE pour l'environnement de test (docker-compose.dev.yml) : exécute le vrai script de l'agent avec un
# « docker » simulé (updater/test/fake-docker). Aucun conteneur n'est touché ; permet de voir le bouton « Mettre à jour maintenant »
# et l'avancement dans Administration › Mises à jour.
#
#   dev/fake-agent.sh            (Ctrl+C pour arrêter)       FAKE_DELAY=4 par défaut : durée simulée de chaque étape
#   FAKE_BROKEN=1.1.0 dev/fake-agent.sh    simule une nouvelle version qui ne démarre pas (retour arrière)
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
shared="${UPDATES_SHARED:-$root/data-dev/updates}"
mkdir -p "$shared"; [ -n "${UPDATES_SHARED:-}" ] || chmod 777 "$shared"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/inst/updater" "$T/bin"
cp "$root/updater/nexthop-updater.sh" "$T/inst/updater/"
cp "$root/updater/test/fake-backup.sh" "$T/inst/backup.sh"
cp "$root/updater/test/fake-docker" "$T/bin/docker"
chmod +x "$T/inst/backup.sh" "$T/bin/docker"
ln -s "$shared" "$T/inst/updates"
printf 'NEXTHOP_VERSION=%s\n' "${DEV_APP_VERSION:-1.0.0}" > "$T/inst/.env"
echo "${DEV_APP_VERSION:-1.0.0}" > "$T/running"
: > "$T/calls.log"
export T CALLS="$T/calls.log" PATH="$T/bin:$PATH" FAKE_DELAY="${FAKE_DELAY:-4}" HEALTH_INTERVAL=1 LOOP_SECONDS=2
echo "Agent factice démarré (journal : $shared/update.log). Ctrl+C pour arrêter."
bash "$T/inst/updater/nexthop-updater.sh"
