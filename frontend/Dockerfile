# syntax=docker/dockerfile:1
# NextHop — interface Vue : compilation, puis image Caddy (HTTPS automatique) qui sert les fichiers statiques et relaie /api vers l'API.
ARG NODE_IMAGE=node:24-bookworm-slim
ARG CADDY_IMAGE=caddy:2.10-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build \
    # garde-fou : aucune sourcemap ne doit être livrée
    && ! find dist -name '*.map' | grep -q .

FROM ${CADDY_IMAGE} AS runtime
COPY --from=build /app/dist /srv
# la configuration (Caddyfile) est montée par docker-compose : elle se modifie sans reconstruire l'image
