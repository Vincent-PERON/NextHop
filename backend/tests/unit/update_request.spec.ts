import { test } from '@japa/runner'
import { generateKeyPairSync, sign } from 'node:crypto'
import { DateTime } from 'luxon'
import { MAX_AGE_MINUTES, RequestError, buildApplyRequest, checkApplyRequest } from '#services/update_request'

const T0 = DateTime.fromISO('2026-11-01T08:00:00Z', { zone: 'utc' })
const KEY = generateKeyPairSync('ed25519')
const OTHER = generateKeyPairSync('ed25519')
const KEYS = [{ kid: 'test', pem: KEY.publicKey.export({ type: 'spki', format: 'pem' }).toString() }]
const stamp = (d: DateTime) => d.toUTC().toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'")

function signed(releases: object[], opts: { priv?: typeof KEY.privateKey; kid?: string; issued?: DateTime; days?: number } = {}) {
  const issued = opts.issued ?? T0.minus({ hours: 1 })
  const bytes = Buffer.from(JSON.stringify({ schema: 1, issued_at: stamp(issued), expires_at: stamp(issued.plus({ days: opts.days ?? 60 })), releases }))
  return JSON.stringify({
    format: 'nexthop-manifest/1',
    kid: opts.kid ?? 'test',
    payload: bytes.toString('base64url'),
    signature: sign(null, Buffer.concat([Buffer.from('nexthop-manifest/1\n'), bytes]), opts.priv ?? KEY.privateKey).toString('base64url'),
  })
}
const R = (version: string, extra: object = {}) => ({ version, summary: `Version ${version}`, ...extra })
const ctx = (currentVersion: string | null = '1.0.0') => ({ currentVersion, keys: KEYS, now: T0 })
const request = (over: Record<string, unknown> = {}, manifest = signed([R('1.1.0', { requires_migration: true, security: true })])) =>
  JSON.stringify({ ...buildApplyRequest({ target: '1.1.0', manifest, now: T0 }), ...over })
const refused = (assert: any, raw: string, c: ReturnType<typeof ctx>, re: RegExp) => {
  try {
    checkApplyRequest(raw, c)
  } catch (e) {
    assert.instanceOf(e, RequestError)
    assert.match((e as Error).message, re)
    return
  }
  assert.fail('la demande aurait dû être refusée')
}

test.group('demande de mise à jour automatique', () => {
  test('une demande authentique pour la version proposée est acceptée', ({ assert }) => {
    const r = checkApplyRequest(request(), ctx())
    assert.equal(r.from, '1.0.0')
    assert.equal(r.target, '1.1.0')
    assert.equal(r.type, 'minor')
    assert.isTrue(r.requiresMigration)
    assert.isTrue(r.security)
  })

  test('seule la version PROPOSÉE est acceptée (pas une autre, même authentique)', ({ assert }) => {
    const m = signed([R('1.0.1'), R('1.1.0')])
    refused(assert, request({ target: '1.0.1' }, m), ctx(), /pas proposée/)
    assert.equal(checkApplyRequest(request({ target: '1.1.0' }, m), ctx()).target, '1.1.0')
  })

  test('pas de rétrogradation ni de rejeu : version à jour ou plus récente que la cible', ({ assert }) => {
    refused(assert, request(), ctx('1.1.0'), /pas proposée/)
    refused(assert, request(), ctx('2.0.0'), /pas proposée/)
  })

  test('la version installée est celle du serveur, jamais celle de la demande', ({ assert }) => {
    refused(assert, request({ from: '0.0.1', current_version: '0.0.1' }), ctx('1.1.0'), /pas proposée/)
    refused(assert, request(), ctx(null), /version installée/)
    refused(assert, request(), ctx('dev'), /version installée/)
  })

  test('un manifeste non authentique est refusé (autre clé, clé inconnue, contenu modifié)', ({ assert }) => {
    refused(assert, request({}, signed([R('1.1.0')], { priv: OTHER.privateKey })), ctx(), /Signature/)
    refused(assert, request({}, signed([R('1.1.0')], { kid: 'inconnue' })), ctx(), /clé inconnue/)
    const env = JSON.parse(signed([R('1.1.0')]))
    env.payload = Buffer.from(Buffer.from(env.payload, 'base64url').toString().replace('1.1.0', '9.9.9')).toString('base64url')
    refused(assert, request({ target: '9.9.9' }, JSON.stringify(env)), ctx(), /Signature/)
    refused(assert, request({}, 'pas du json'), ctx(), /Manifeste refusé/)
  })

  test('un manifeste expiré est refusé', ({ assert }) => {
    refused(assert, request({}, signed([R('1.1.0')], { issued: T0.minus({ days: 90 }) })), ctx(), /expiré/)
  })

  test('la demande doit être fraîche', ({ assert }) => {
    const old = T0.minus({ minutes: MAX_AGE_MINUTES + 1 }).toISO()
    refused(assert, request({ requested_at: old }), ctx(), /trop ancienne/)
    refused(assert, request({ requested_at: T0.plus({ hours: 1 }).toISO() }), ctx(), /futur/)
    refused(assert, request({ requested_at: 'hier' }), ctx(), /Date de demande/)
    assert.equal(checkApplyRequest(request({ requested_at: T0.minus({ minutes: MAX_AGE_MINUTES - 1 }).toISO() }), ctx()).target, '1.1.0')
  })

  test('une version non atteignable directement est refusée', ({ assert }) => {
    refused(assert, request({}, signed([R('2.0.0', { requires_from: '1.5.0' })]), ), ctx(), /pas proposée/)
  })

  test('champs invalides', ({ assert }) => {
    refused(assert, request({ protocol: 2 }), ctx(), /protocole/)
    refused(assert, request({ id: 'pas-un-uuid' }), ctx(), /Identifiant/)
    refused(assert, request({ id: '../../etc/passwd' }), ctx(), /Identifiant/)
    for (const target of ['1.1', '1.1.0; rm -rf /', '1.1.0-rc1', 'v1.1.0', '$(id)', '1.1.0\n', 110]) refused(assert, request({ target }), ctx(), /Version demandée/)
    refused(assert, request({ manifest: 42 }), ctx(), /Manifeste absent/)
    refused(assert, '[]', ctx(), /illisible/)
    refused(assert, '{', ctx(), /illisible/)
    refused(assert, JSON.stringify({ ...JSON.parse(request()), manifest: 'x'.repeat(600 * 1024) }), ctx(), /volumineuse/)
  })
})
