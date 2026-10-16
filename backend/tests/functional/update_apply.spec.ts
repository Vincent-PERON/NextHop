import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import db from '@adonisjs/lucid/services/db'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPairSync, sign } from 'node:crypto'
import { DateTime } from 'luxon'
import env from '#start/env'
import User from '#models/user'
import { checkNow, resetUpdateDeps, setUpdateDeps } from '#services/update_service'
import { checkApplyRequest } from '#services/update_request'

const PASSWORD = 'Un-mot-de-passe-solide-1'
const URL_OK = 'https://exemple.fr/nexthop/maj.json'
const T0 = DateTime.fromISO('2026-11-01T08:00:00Z', { zone: 'utc' })
const KEY = generateKeyPairSync('ed25519')
const TRUSTED = [{ kid: 'test', pem: KEY.publicKey.export({ type: 'spki', format: 'pem' }).toString() }]
const stamp = (d: DateTime) => d.toUTC().toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'")
const manifest = (...releases: object[]) => {
  const bytes = Buffer.from(JSON.stringify({ schema: 1, issued_at: stamp(T0.minus({ hours: 1 })), expires_at: stamp(T0.plus({ days: 60 })), releases }))
  return JSON.stringify({
    format: 'nexthop-manifest/1',
    kid: 'test',
    payload: bytes.toString('base64url'),
    signature: sign(null, Buffer.concat([Buffer.from('nexthop-manifest/1\n'), bytes]), KEY.privateKey).toString('base64url'),
  })
}
const R = (version: string, extra: object = {}) => ({ version, summary: `Version ${version}`, ...extra })

test.group('mise à jour automatique', (group) => {
  let dir: string
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    await db.from('update_settings').delete()
    await db.from('update_history').delete()
    dir = mkdtempSync(join(tmpdir(), 'nh-apply-'))
    env.set('UPDATER_DIR', dir)
    setUpdateDeps({ trustedKeys: () => TRUSTED, now: () => T0, currentVersion: () => '1.0.0', fetchText: async () => manifest(R('1.1.0', { requires_migration: true })) })
    return async () => {
      resetUpdateDeps()
      env.set('UPDATER_DIR', '')
      await rollback()
    }
  })
  group.each.setup(() => limiter.clear()) // plafond de 3 par 10 minutes : chaque test repart d'un compteur vide
  group.each.timeout(30_000)

  const mkUser = (isSuperuser = false) => User.create({ email: `u${Math.random().toString(36).slice(2)}@exemple.fr`, password: PASSWORD, isSuperuser })
  const beat = () => writeFileSync(join(dir, 'agent.json'), JSON.stringify({ protocol: 1, version: '1', at: DateTime.now().toISO() }))
  const apply = (client: any, admin: User, body: object) => client.post('/api/admin/updates/apply').loginAs(admin).withCsrfToken().json(body)
  const enable = async (client: any, admin: User) => {
    ;(await client.put('/api/admin/updates/settings').loginAs(admin).withCsrfToken().json({ enabled: true, manifest_url: URL_OK })).assertStatus(200)
    await checkNow()
  }

  test('réservé aux super-utilisateurs', async ({ client }) => {
    const user = await mkUser()
    ;(await apply(client, user, { password: PASSWORD, target: '1.1.0' })).assertStatus(403)
    ;(await client.get('/api/admin/updates/progress').loginAs(user)).assertStatus(403)
  })

  test('mauvais mot de passe : refusé, aucune demande déposée', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await enable(client, admin)
    beat()
    const res = await apply(client, admin, { password: 'pas-le-bon', target: '1.1.0' })
    res.assertStatus(400)
    assert.isFalse(existsSync(join(dir, 'request.json')))
  })

  test('agent absent ou silencieux : 422, procédure manuelle', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await enable(client, admin)
    const res = await apply(client, admin, { password: PASSWORD, target: '1.1.0' })
    res.assertStatus(422)
    assert.include(res.body().message, 'pas disponible')
    assert.isFalse(existsSync(join(dir, 'request.json')))
  })

  test('seule la version proposée peut être demandée ; format strict', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await enable(client, admin)
    beat()
    ;(await apply(client, admin, { password: PASSWORD, target: '9.9.9' })).assertStatus(422)
    for (const target of ['1.1', '1.1.0; id', '', 'latest']) {
      await limiter.clear() // 3 appels / 10 min : chaque cas repart d'un compteur vide
      ;(await apply(client, admin, { password: PASSWORD, target })).assertStatus(422)
    }
    assert.isFalse(existsSync(join(dir, 'request.json')))
  })

  test('demande acceptée : fichier signé que l\'agent acceptera, journalisée ; une seule à la fois', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await enable(client, admin)
    beat()
    const res = await apply(client, admin, { password: PASSWORD, target: '1.1.0' })
    res.assertStatus(202)
    assert.isTrue(res.body().updater.busy)

    const raw = readFileSync(join(dir, 'request.json'), 'utf8')
    const checked = checkApplyRequest(raw, { currentVersion: '1.0.0', keys: TRUSTED, now: T0 })
    assert.equal(checked.target, '1.1.0')
    assert.isTrue(checked.requiresMigration)
    assert.notInclude(raw, PASSWORD)

    const log = await db.from('audit_logs').where('entity_type', 'system_update').orderBy('id', 'desc').first()
    assert.equal(log.user_id, admin.id)
    assert.include(JSON.stringify(log.changes), '1.1.0')
    assert.notInclude(JSON.stringify(log.changes), PASSWORD)

    const again = await apply(client, admin, { password: PASSWORD, target: '1.1.0' })
    again.assertStatus(422)
    assert.include(again.body().message, 'déjà en cours')
  })

  test('avancement : état de l\'agent relayé tel que filtré', async ({ client, assert }) => {
    const admin = await mkUser(true)
    writeFileSync(
      join(dir, 'status.json'),
      JSON.stringify({ protocol: 1, id: 'abc', from: '1.0.0', target: '1.1.0', phase: 'pull', message: 'Téléchargement des images…', started_at: DateTime.now().toISO(), updated_at: DateTime.now().toISO() })
    )
    const body = (await client.get('/api/admin/updates/progress').loginAs(admin)).body()
    assert.equal(body.progress.phase, 'pull')
    assert.isFalse(body.progress.final)
    assert.isTrue(body.busy)
  })
})
