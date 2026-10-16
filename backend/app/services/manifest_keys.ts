import { readFileSync } from 'node:fs'
import { createPublicKey } from 'node:crypto'
import env from '#start/env'
import logger from '@adonisjs/core/services/logger'
import type { TrustedKey } from '#services/manifest_signature'

/**
 * Clés PUBLIQUES de l'éditeur qui authentifient le manifeste de mises à jour (Ed25519). Sans risque à committer : la clé privée
 * correspondante vit hors de ce dépôt (voir tools/release/README.md) et ne doit jamais être déployée avec l'application.
 *
 * Plusieurs clés peuvent coexister : pour changer de clé, on ajoute la nouvelle ici, on déploie, puis on signe avec elle ;
 * l'ancienne est retirée une version plus tard. Une clé retirée invalide immédiatement tout manifeste signé avec elle.
 * Paire distincte de celle des licences : la compromission de l'une n'affecte pas l'autre.
 */
export const RELEASE_KEYS: TrustedKey[] = [
  {
    kid: 'release-1',
    pem: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEACvq0GM01z9NCi5UsSdyV1j3wgWahOSMgQUxnmnTysX0=
-----END PUBLIC KEY-----`,
  },
]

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
