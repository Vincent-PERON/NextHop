import { test } from '@japa/runner'
import { generateKeyPairSync, sign } from 'node:crypto'
import { DateTime } from 'luxon'
import { verifySignedManifest, type TrustedKey } from '../../app/services/manifest_signature.js'

// Signature produite ici avec node:crypto seul, selon la spécification du format : sert aussi de contrôle indépendant du vérificateur.
const CONTEXT = Buffer.from('nexthop-manifest/1\n')
const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { publicKey, privateKey, pem: publicKey.export({ type: 'spki', format: 'pem' }).toString() }
}
const NOW = DateTime.fromISO('2026-11-01T08:00:00Z', { zone: 'utc' })
const payloadOf = (extra: Record<string, unknown> = {}) => ({
  schema: 1,
  issued_at: '2026-10-30T08:00:00Z',
  expires_at: '2026-12-29T08:00:00Z',
  releases: [{ version: '1.1.0', summary: 'x' }],
  ...extra,
})
const envelope = (key: ReturnType<typeof pair>, payload: unknown, over: Record<string, unknown> = {}) => {
  const bytes = Buffer.from(JSON.stringify(payload))
  return JSON.stringify({
    format: 'nexthop-manifest/1',
    kid: 'k1',
    payload: bytes.toString('base64url'),
    signature: sign(null, Buffer.concat([CONTEXT, bytes]), key.privateKey).toString('base64url'),
    ...over,
  })
}

test.group('manifeste signé — vérification', () => {
  const k = pair()
  const keys: TrustedKey[] = [{ kid: 'k1', pem: k.pem }]
  const refused = (assert: any, text: string, pattern: RegExp, trusted = keys, now = NOW) =>
    assert.throws(() => verifySignedManifest(text, trusted, now), pattern)

  test('un manifeste correctement signé est accepté, avec sa clé et ses dates', ({ assert }) => {
    const v = verifySignedManifest(envelope(k, payloadOf()), keys, NOW)
    assert.equal(v.kid, 'k1')
    assert.equal(v.issuedAt.toISO(), '2026-10-30T08:00:00.000Z')
    assert.equal(v.expiresAt.toISO(), '2026-12-29T08:00:00.000Z')
    assert.deepEqual((v.payload as any).releases, [{ version: '1.1.0', summary: 'x' }])
  })

  test('contenu modifié après signature : refusé', ({ assert }) => {
    const env = JSON.parse(envelope(k, payloadOf()))
    const forged = Buffer.from(JSON.stringify(payloadOf({ releases: [{ version: '9.9.9', summary: 'faux' }] }))).toString('base64url')
    refused(assert, JSON.stringify({ ...env, payload: forged }), /Signature du manifeste invalide/)
  })

  test('signé par une autre clé (attaquant) : refusé', ({ assert }) => {
    refused(assert, envelope(pair(), payloadOf()), /Signature du manifeste invalide/)
  })

  test('signature d\'un autre usage (sans le préfixe de contexte) : refusée', ({ assert }) => {
    const bytes = Buffer.from(JSON.stringify(payloadOf()))
    const text = JSON.stringify({ format: 'nexthop-manifest/1', kid: 'k1', payload: bytes.toString('base64url'), signature: sign(null, bytes, k.privateKey).toString('base64url') })
    refused(assert, text, /Signature du manifeste invalide/)
  })

  test('manifeste non signé (ancien format) ou format inconnu : refusé', ({ assert }) => {
    refused(assert, JSON.stringify(payloadOf()), /non signé/)
    refused(assert, envelope(k, payloadOf(), { format: 'nexthop-manifest/2' }), /non signé|format/)
  })

  test('clé inconnue, clé retirée : refusé', ({ assert }) => {
    refused(assert, envelope(k, payloadOf(), { kid: 'autre' }), /clé inconnue/)
    refused(assert, envelope(k, payloadOf()), /clé inconnue/, [{ kid: 'k2', pem: pair().pem }])
  })

  test('aucune clé de confiance configurée : refusé', ({ assert }) => {
    refused(assert, envelope(k, payloadOf()), /Aucune clé de signature/, [])
  })

  test('plusieurs clés : celle désignée par kid est utilisée (rotation)', ({ assert }) => {
    const k2 = pair()
    const both: TrustedKey[] = [{ kid: 'k1', pem: k.pem }, { kid: 'k2', pem: k2.pem }]
    assert.equal(verifySignedManifest(envelope(k2, payloadOf(), { kid: 'k2' }), both, NOW).kid, 'k2')
    refused(assert, envelope(k2, payloadOf(), { kid: 'k1' }), /Signature du manifeste invalide/, both)
  })

  test('enveloppe mal formée : refusée proprement (jamais d\'exception brute)', ({ assert }) => {
    const good = JSON.parse(envelope(k, payloadOf()))
    for (const bad of ['', 'pas du json', '[]', 'null', '"x"', '{}']) refused(assert, bad, /./)
    refused(assert, JSON.stringify({ ...good, payload: 'a+b/c=' }), /encodage/)
    refused(assert, JSON.stringify({ ...good, signature: 'AAAA' }), /taille|Signature/)
    refused(assert, JSON.stringify({ ...good, payload: 42 }), /incomplète/)
    refused(assert, JSON.stringify({ ...good, kid: null }), /incomplète/)
  })

  test('expiré : refusé (anti-rejeu d\'un vieux manifeste)', ({ assert }) => {
    refused(assert, envelope(k, payloadOf()), /expiré/, keys, DateTime.fromISO('2026-12-29T08:00:00Z', { zone: 'utc' }))
    verifySignedManifest(envelope(k, payloadOf()), keys, DateTime.fromISO('2026-12-29T07:59:00Z', { zone: 'utc' }))
  })

  test('dates absentes, illisibles, incohérentes ou durée de validité excessive : refusé', ({ assert }) => {
    refused(assert, envelope(k, payloadOf({ issued_at: undefined })), /issued_at/)
    refused(assert, envelope(k, payloadOf({ expires_at: 'demain' })), /expires_at/)
    refused(assert, envelope(k, payloadOf({ expires_at: '2026-10-29T08:00:00Z' })), /durée de validité/)
    refused(assert, envelope(k, payloadOf({ expires_at: '2028-01-01T00:00:00Z' })), /durée de validité/)
  })

  test('émis dans le futur (au-delà de la tolérance d\'horloge) : refusé ; dans la tolérance : accepté', ({ assert }) => {
    refused(assert, envelope(k, payloadOf({ issued_at: '2026-11-05T00:00:00Z', expires_at: '2026-12-31T00:00:00Z' })), /dans le futur/)
    verifySignedManifest(envelope(k, payloadOf({ issued_at: '2026-11-01T20:00:00Z', expires_at: '2026-12-31T00:00:00Z' })), keys, NOW)
  })
})
