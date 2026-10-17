import limiter from '@adonisjs/limiter/services/main'
import env from '#start/env'

export const throttle = limiter.define('global', (ctx) =>
  limiter.allowRequests(600).every('1 minute').usingKey(`ip_${ctx.request.ip()}`)
)

export const scanThrottle = limiter.define('scan', (ctx) =>
  limiter.allowRequests(10).every('1 minute').usingKey(`scan_${ctx.request.ip()}`)
)

export const smtpTestThrottle = limiter.define('smtp_test', (ctx) =>
  limiter.allowRequests(5).every('1 minute').usingKey(`smtp_${ctx.request.ip()}`)
)

export const authTestThrottle = limiter.define('auth_test', (ctx) =>
  limiter.allowRequests(10).every('1 minute').usingKey(`auth_test_${ctx.request.ip()}`)
)

/** Analyser un dump SQL (jusqu'à 64mb) est coûteux en CPU/mémoire : limite les tentatives répétées. */
export const phpipamImportThrottle = limiter.define('phpipam_import', (ctx) =>
  limiter.allowRequests(5).every('1 minute').usingKey(`phpipam_import_${ctx.request.ip()}`)
)

/** Démarrage / retour SSO et connexion LDAP : plafond par IP en plus des limites de tentatives. */
export const externalLoginThrottle = limiter.define('external_login', (ctx) =>
  limiter.allowRequests(env.get('EXTERNAL_LOGIN_RATE', 60)).every('1 minute').usingKey(`ext_${ctx.request.ip()}`)
)

/** Vérification des mises à jour (appel sortant) : plafond pour éviter de solliciter le serveur de l'éditeur. */
export const updateCheckThrottle = limiter.define('update_check', (ctx) =>
  limiter.allowRequests(6).every('1 minute').usingKey(`update_check_${ctx.request.ip()}`)
)

/** Sauvegarde de la base à la demande : coûteuse (dump complet) et sensible. */
export const backupThrottle = limiter.define('db_backup', (ctx) =>
  limiter.allowRequests(3).every('10 minutes').usingKey(`db_backup_${ctx.request.ip()}`)
)

/** Lancement d'une mise à jour automatique : action rare et lourde de conséquences. */
export const applyUpdateThrottle = limiter.define('update_apply', (ctx) =>
  limiter.allowRequests(3).every('10 minutes').usingKey(`update_apply_${ctx.request.ip()}`)
)

/** Actions qui contactent un équipement (empreinte, aperçu, collecte) : plafond pour ne pas servir à sonder le réseau. */
export const configCollectThrottle = limiter.define('config_collect', (ctx) =>
  limiter.allowRequests(20).every('1 minute').usingKey(`config_collect_${ctx.request.ip()}`)
)
