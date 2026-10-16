#!/usr/bin/env bash
# Installe l'agent de mise à jour NextHop comme service systemd. À lancer UNE FOIS, depuis le dossier d'installation, par
# l'utilisateur qui exécute déjà « docker compose » (celui qui a fait « docker login ghcr.io »), PAS en root :
#
#   updater/install.sh              installe et démarre le service (demande sudo pour systemd)
#   updater/install.sh --print      affiche le service qui serait installé, sans rien modifier
#
# Ce que fait le script : crée le dossier d'échange « updates/ » (accessible à l'utilisateur et au conteneur de l'application,
# à personne d'autre), écrit /etc/systemd/system/nexthop-updater.service, l'active et le démarre.
set -euo pipefail

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
user="$(id -un)"
# gid de l'utilisateur « node » dans l'image de l'application : le conteneur écrit les demandes dans updates/
APP_GID=1000

[[ "$dir" =~ ^[A-Za-z0-9/_.-]+$ ]] || { echo "Chemin d'installation non pris en charge : $dir (lettres, chiffres, / _ . - seulement)." >&2; exit 1; }

unit() {
  cat <<UNIT
[Unit]
Description=Agent de mise à jour NextHop
After=docker.service network-online.target
Requires=docker.service

[Service]
Type=simple
User=$user
WorkingDirectory=$dir
ExecStart=/usr/bin/env bash $dir/updater/nexthop-updater.sh
Restart=always
RestartSec=10
NoNewPrivileges=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
UNIT
}

if [[ "${1:-}" == --print ]]; then unit; exit 0; fi
[[ -z "${1:-}" ]] || { echo "Usage : $0 [--print]" >&2; exit 1; }

[[ "$(id -u)" != 0 ]] || { echo "Ne lancez pas ce script en root : l'agent doit tourner sous l'utilisateur qui fait « docker compose »." >&2; exit 1; }
command -v systemctl >/dev/null || { echo "systemd est requis." >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 est requis." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "« docker » est inaccessible pour $user (groupe docker ?)." >&2; exit 1; }
for f in docker-compose.yml .env backup.sh; do [[ -f "$dir/$f" ]] || { echo "Fichier manquant : $dir/$f" >&2; exit 1; }; done
[[ -x "$dir/backup.sh" ]] || chmod +x "$dir/backup.sh"

echo "Création de $dir/updates (propriétaire $user, groupe $APP_GID, accès réservé)…"
sudo install -d -o "$user" -g "$APP_GID" -m 2770 "$dir/updates"
echo "Installation du service systemd…"
unit | sudo tee /etc/systemd/system/nexthop-updater.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now nexthop-updater.service
sleep 2
systemctl --no-pager --lines=5 status nexthop-updater.service || true
echo
echo "Terminé. Dans Administration › Mises à jour, le bouton « Mettre à jour maintenant » apparaît quand une version est disponible."
echo "Journal de l'agent : $dir/updates/update.log"
