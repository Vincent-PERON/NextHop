import { readFileSync } from 'node:fs'
import { createPublicKey } from 'node:crypto'
import env from '#start/env'
import logger from '@adonisjs/core/services/logger'
import type { TrustedKey } from '#services/manifest_signature'
import { RELEASE_KEYS } from '#services/release_keys'

export { RELEASE_KEYS }

/** Clé de test d'un environnement de développement (fichier PEM monté) : ignorée hors NODE_ENV=development, donc jamais en production. */
function developmentKey(): TrustedKey | null {
  if (env.get('NODE_ENV') !== 'development') return null
  const file = env.get('UPDATE_DEV_PUBLIC_KEY_FILE')?.trim()
  if (!file) return null
  try {
    return { kid: 'dev', pem: readFileSync(file, 'utf8') }
  } catch (e) {
    logger.warn({ err: e }, 'clé de signature de développement illisible')
    return null
  }
}

/** Clés acceptées, ne gardant que celles qui sont réellement des clés publiques Ed25519 valides. */
export function trustedKeys(): TrustedKey[] {
  const dev = developmentKey()
  return [...RELEASE_KEYS, ...(dev ? [dev] : [])].filter((k) => {
    try {
      return createPublicKey(k.pem).asymmetricKeyType === 'ed25519'
    } catch {
      logger.error({ kid: k.kid }, 'clé de signature des mises à jour invalide : ignorée')
      return false
    }
  })
}
