# syntax=docker/dockerfile:1
# NextHop — API AdonisJS : image de production en 3 étapes (dépendances → compilation → exécution minimale, non-root)
ARG NODE_IMAGE=node:24-bookworm-slim

# ---- 1. compilation TypeScript (dépendances de développement incluses, jamais copiées dans l'image finale)
FROM ${NODE_IMAGE} AS build
WORKDIR /app
# outils de compilation au cas où un module natif n'aurait pas de binaire précompilé pour l'architecture
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN node ace build \
    # les tests ne servent pas en production (et dépendent des paquets de développement)
    && rm -rf build/tests build/bin/test.js \
    # licence compilée en bytecode V8 (sans source lisible) + suppression des sourcemaps, voir scripts/protect-build.mjs
    && node scripts/protect-build.mjs
# dépendances de production uniquement, à côté du code compilé
RUN cd build && npm ci --omit=dev && npm cache clean --force

# ---- 2. exécution
FROM ${NODE_IMAGE} AS runtime
# Version de NextHop, posée à la construction de l'image (docker build --build-arg APP_VERSION=1.2.0 …) : l'application la
# compare au manifeste de mises à jour. Vide pour une image de développement (aucune notification).
ARG APP_VERSION=
ENV NODE_ENV=production \
    TZ=UTC \
    HOST=0.0.0.0 \
    PORT=3333 \
    APP_VERSION=${APP_VERSION}
# nmap et ping : scans de découverte ; tini : gestion propre des signaux et des processus enfants ;
# mariadb-client : mariadb-dump, pour la sauvegarde de la base proposée avant une mise à jour (Administration › Mises à jour)
RUN apt-get update \
    && apt-get install -y --no-install-recommends nmap iputils-ping tini mariadb-client \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /app/build ./
COPY --chown=node:node docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# Déchiffrement des sauvegardes (Administration › Mises à jour) : script autonome, sans dépendance, utilisable même si l'application ne démarre plus
COPY --chown=node:node scripts/decrypt-backup.mjs ./scripts/decrypt-backup.mjs
# Vérification d'une demande de mise à jour automatique : lancé par l'agent du serveur, dans cette image, sans réseau (voir updater/)
COPY --chown=node:node scripts/verify-update-request.mjs ./scripts/verify-update-request.mjs
RUN chmod 0555 /usr/local/bin/docker-entrypoint.sh
USER node
EXPOSE 3333
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3333)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "docker-entrypoint.sh"]
