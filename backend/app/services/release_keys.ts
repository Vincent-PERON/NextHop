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
