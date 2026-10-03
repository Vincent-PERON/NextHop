#!/bin/sh
# Démarrage du conteneur API : migrations, compte administrateur initial, puis serveur.
set -eu

echo "[nexthop] migrations de la base de données…"
node ace migration:run --force

# Crée le compte initial uniquement si aucun utilisateur n'existe (jamais de réinitialisation d'un compte réel).
# ADMIN_INITIAL_PASSWORD est obligatoire en production : le démarrage échoue sans lui, sur une base vide.
echo "[nexthop] compte administrateur initial…"
node ace db:seed --files database/seeders/admin_seeder.js

# Rôles d'équipement/baie par défaut : ne recrée jamais un rôle déjà présent (par nom).
echo "[nexthop] rôles par défaut…"
node ace db:seed --files database/seeders/default_roles_seeder.js

echo "[nexthop] démarrage du serveur sur ${HOST}:${PORT}"
exec node bin/server.js
