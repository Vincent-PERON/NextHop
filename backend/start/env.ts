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
  // Plafond global de requêtes par minute et par IP (600 par défaut) ; relevé uniquement pour la suite de tests
  GLOBAL_RATE_LIMIT: Env.schema.number.optional(),

  /** Proxys de confiance (syntaxe proxy-addr : loopback, uniquelocal, CIDR…) : d'eux seuls on accepte X-Forwarded-For. */
  TRUSTED_PROXIES: Env.schema.string.optional(),

  /** Compte administrateur créé au premier démarrage (obligatoire en production pour le mot de passe). */
  ADMIN_INITIAL_EMAIL: Env.schema.string.optional(),
  ADMIN_INITIAL_PASSWORD: Env.schema.string.optional(),

  SCAN_MAX_HOSTS: Env.schema.number.optional(),
  SCAN_CONCURRENCY: Env.schema.number.optional(),
  // Anti-flood : plafonds de lancement des scans (voir #services/scan_limits)
  SCAN_MAX_CONCURRENT: Env.schema.number.optional(),
  SCAN_USER_MAX_ACTIVE: Env.schema.number.optional(),
  SCAN_USER_PER_HOUR: Env.schema.number.optional(),
  SCAN_SUBNET_COOLDOWN: Env.schema.number.optional(),
})
