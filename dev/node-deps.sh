#!/bin/sh
# Installe les dépendances (npm ci) seulement si package-lock.json a changé depuis la dernière installation, puis lance la commande.
# node_modules vit dans un volume Docker (binaires Linux, pas ceux de l'hôte) : l'installation n'a lieu qu'une fois.
set -eu
hash=$(md5sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.lockhash 2>/dev/null || true)" != "$hash" ]; then
  echo "[dev] installation des dépendances (npm ci)…"
  npm ci --no-audit --no-fund
  echo "$hash" > node_modules/.lockhash
fi
exec "$@"
