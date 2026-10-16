import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  APP_KEY: Env.schema.string(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']),

  SESSION_DRIVER: Env.schema.enum(['cookie', 'memory'] as const),

  DB_HOST: Env.schema.string({ format: 'host' }),
  DB_PORT: Env.schema.number(),
  DB_USER: Env.schema.string(),
  DB_PASSWORD: Env.schema.string.optional(),
  DB_DATABASE: Env.schema.string(),

  LIMITER_STORE: Env.schema.enum(['database', 'memory'] as const),

  CORS_ORIGINS: Env.schema.string.optional(),

  /** Plafond de requêtes / minute / IP sur la connexion externe (défaut 60). */
  EXTERNAL_LOGIN_RATE: Env.schema.number.optional(),

  /** Proxys de confiance (syntaxe proxy-addr : loopback, uniquelocal, CIDR…) : d'eux seuls on accepte X-Forwarded-For. */
  TRUSTED_PROXIES: Env.schema.string.optional(),

  /** Compte administrateur créé au premier démarrage (obligatoire en production pour le mot de passe). */
  ADMIN_INITIAL_EMAIL: Env.schema.string.optional(),
  ADMIN_INITIAL_PASSWORD: Env.schema.string.optional(),

  /** Version installée (posée à la construction des images, voir Dockerfile) ; absente en développement. */
  APP_VERSION: Env.schema.string.optional(),
  /** Adresse du manifeste de mises à jour pré-remplie dans Administration › Mises à jour (la vérification reste à activer). */
  UPDATE_MANIFEST_URL: Env.schema.string.optional(),
  /** Développement local seulement : accepte un manifeste de mises à jour en http sur le réseau interne (ignoré hors NODE_ENV=development). */
  UPDATE_ALLOW_LOCAL_MANIFEST: Env.schema.boolean.optional(),
  /** Développement local seulement : fichier PEM d'une clé publique de test qui authentifie aussi le manifeste (ignoré hors NODE_ENV=development). */
  UPDATE_DEV_PUBLIC_KEY_FILE: Env.schema.string.optional(),
  /** Dossier d'échange avec l'agent de mise à jour installé sur le serveur (monté dans le conteneur) ; absent = mise à jour automatique indisponible. */
  UPDATER_DIR: Env.schema.string.optional(),
  /** Outil de sauvegarde (défaut : mariadb-dump, livré dans l'image). */
  MARIADB_DUMP_BIN: Env.schema.string.optional(),

  SCAN_MAX_HOSTS: Env.schema.number.optional(),
  SCAN_CONCURRENCY: Env.schema.number.optional(),
})
