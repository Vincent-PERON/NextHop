import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { DateTime } from 'luxon'
import env from '#start/env'
import User from '#models/user'
import UpdateSetting from '#models/update_setting'
import { SafeFetchError } from '#services/safe_fetch'
import { allowLocalManifest, resetUpdateDeps, setUpdateDeps, checkNow } from '#services/update_service'
import { startBackup } from '#services/database_backup'

const PASSWORD = 'Un-mot-de-passe-solide-1'
const URL_OK = 'https://exemple.fr/nexthop/maj.json'
const manifest = (...releases: object[]) => JSON.stringify({ schema: 1, releases })
const R = (version: string, extra: object = {}) => ({ version, summary: `Version ${version}`, ...extra })

/** Transaction annulée en fin de test + table des réglages vidée dans cette transaction : un réglage déjà enregistré (base de développement) ne perturbe pas les tests. */
const isolated = async () => {
  const rollback = await testUtils.db().withGlobalTransaction()
  await db.from('update_settings').delete()
  await db.from('update_history').delete()
  return rollback
}

test.group('mises à jour', (group) => {
  group.each.setup(isolated)
  group.each.teardown(() => resetUpdateDeps())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (isSuperuser = false) => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser })
  /** Réseau et version simulés ; `calls` compte les appels sortants. */
  const stub = (version: string | null, body: string | (() => string | Promise<string>)) => {
    const calls = { n: 0, urls: [] as string[], agents: [] as string[] }
    setUpdateDeps({
      currentVersion: () => version,
      fetchText: async (url, agent) => {
        calls.n++
        calls.urls.push(url)
        calls.agents.push(agent)
        return typeof body === 'function' ? body() : body
      },
    })
    return calls
  }
  /** Déclenche la vérification par le service (le plafond de 6 appels/min de la route est testé à part) puis lit l'état. */
  const refresh = async (client: any, admin: User) => {
    await checkNow()
    return (await client.get('/api/admin/updates').loginAs(admin)).body()
  }
  const put = (client: any, admin: User, body: object) => client.put('/api/admin/updates/settings').loginAs(admin).withCsrfToken().json(body)

  test('réservé aux super-utilisateurs : 403 pour tout autre compte, sur chaque route', async ({ client }) => {
    const user = await mkUser()
    ;(await client.get('/api/admin/updates').loginAs(user)).assertStatus(403)
    ;(await client.post('/api/admin/updates/check').loginAs(user).withCsrfToken().json({})).assertStatus(403)
    ;(await client.put('/api/admin/updates/settings').loginAs(user).withCsrfToken().json({ enabled: true, manifest_url: URL_OK })).assertStatus(403)
    ;(await client.get('/api/admin/updates/backup').loginAs(user)).assertStatus(403)
  })

  test('par défaut : vérification désactivée, aucun appel sortant, version affichée', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const calls = stub('1.0.0', manifest(R('1.1.0')))
    const body = (await client.get('/api/admin/updates').loginAs(admin)).body()
    assert.equal(body.state, 'disabled')
    assert.equal(body.current_version, '1.0.0')
    assert.isFalse(body.enabled)
    assert.isNull(body.update)
    assert.equal(calls.n, 0)
  })

  test('activation : l\'adresse doit être en https et ne pas viser le réseau interne (422), sinon enregistrée et journalisée', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', manifest(R('1.1.0')))
    for (const url of ['http://exemple.fr/maj.json', 'https://127.0.0.1/maj.json', 'https://u:p@exemple.fr/maj.json', 'pas une adresse']) {
      ;(await put(client, admin, { enabled: true, manifest_url: url })).assertStatus(422)
    }
    const ok = await put(client, admin, { enabled: true, manifest_url: URL_OK })
    ok.assertStatus(200)
    assert.isTrue(ok.body().enabled)
    assert.equal(ok.body().manifest_url, URL_OK)
    const log = await db.from('audit_logs').where('entity_type', 'update_settings').orderBy('id', 'desc').first()
    assert.equal(log.user_id, admin.id)
    assert.include(JSON.stringify(log.changes), 'manifest_url')
  })

  test('dérogation locale : refusée par défaut ; accordée, elle accepte http sur le réseau interne (jamais hors développement)', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', manifest(R('1.1.0')))
    const local = 'http://manifest:8080/maj.json'
    ;(await put(client, admin, { enabled: true, manifest_url: local })).assertStatus(422)
    setUpdateDeps({ allowLocal: () => true })
    const ok = await put(client, admin, { enabled: true, manifest_url: local })
    ok.assertStatus(200)
    assert.equal(ok.body().manifest_url, local)
    // la variable seule ne suffit pas : NODE_ENV doit valoir « development » (ici « test », comme en production)
    env.set('UPDATE_ALLOW_LOCAL_MANIFEST', true)
    assert.isFalse(allowLocalManifest())
    env.set('UPDATE_ALLOW_LOCAL_MANIFEST', false)
  })

  test('vérification : nouvelle version détectée, type déduit des numéros, alertes cumulées, version envoyée en User-Agent seulement', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const calls = stub('1.0.0', manifest(R('1.0.1', { security: true }), R('1.1.0', { requires_migration: true, downtime: 'short', notes: ['Nouvel écran'] })))
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    const res = await client.post('/api/admin/updates/check').loginAs(admin).withCsrfToken().json({})
    res.assertStatus(200)
    const b = res.body()
    assert.equal(b.state, 'available')
    assert.equal(b.update.target, '1.1.0')
    assert.equal(b.update.type, 'minor')
    assert.isTrue(b.update.security)
    assert.isTrue(b.update.requiresMigration)
    assert.deepEqual(b.update.releases.map((r: any) => r.version), ['1.1.0', '1.0.1'])
    assert.isNotNull(b.last_checked_at)
    assert.isNull(b.last_error)
    assert.deepEqual(calls.urls, [URL_OK])
    assert.deepEqual(calls.agents, ['NextHop/1.0.0'])
  })

  test('à jour : aucune mise à jour proposée', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.1.0', manifest(R('1.0.0'), R('1.1.0')))
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    const b = await refresh(client, admin)
    assert.equal(b.state, 'up_to_date')
    assert.isNull(b.update)
  })

  test('installation de développement (version non X.Y.Z) : rien n\'est comparé ni notifié', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub(null, manifest(R('9.0.0')))
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    const b = await refresh(client, admin)
    assert.equal(b.state, 'unknown_version')
    assert.isFalse(b.version_known)
    assert.isNull(b.update)
  })

  test('échec réseau ou manifeste invalide : erreur lisible, dernier résultat valide conservé', async ({ client, assert }) => {
    const admin = await mkUser(true)
    let mode: 'ok' | 'down' | 'garbage' | 'bad' = 'ok'
    stub('1.0.0', async () => {
      if (mode === 'down') throw new SafeFetchError("Le serveur n'a pas répondu à temps.")
      if (mode === 'garbage') return '<html>pas du json</html>'
      if (mode === 'bad') return JSON.stringify({ schema: 1, releases: [{ version: 'x' }] })
      return manifest(R('1.1.0'))
    })
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    const check = () => refresh(client, admin)

    assert.equal((await check()).state, 'available')
    for (const [m, pattern] of [['down', /répondu à temps/], ['garbage', /JSON/], ['bad', /X\.Y\.Z/]] as const) {
      mode = m
      const b = await check()
      assert.match(b.last_error, pattern)
      assert.equal(b.state, 'available', 'le résultat précédent reste affiché')
    }
    mode = 'ok'
    assert.isNull((await check()).last_error)
  })

  test('une erreur inattendue n\'est jamais renvoyée telle quelle au navigateur', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', async () => {
      throw new Error('ECONNREFUSED 10.0.0.7:5432 secret-interne')
    })
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    const b = await refresh(client, admin)
    assert.equal(b.last_error, 'La vérification a échoué.')
    assert.notInclude(JSON.stringify(b), 'secret-interne')
  })

  test('actualisation automatique : à l\'ouverture seulement si le dernier contrôle est périmé (12 h), plus tôt après une erreur (1 h)', async ({ client, assert }) => {
    const admin = await mkUser(true)
    let now = DateTime.fromISO('2026-11-01T08:00:00Z')
    const calls = stub('1.0.0', manifest(R('1.1.0')))
    setUpdateDeps({ now: () => now })
    await put(client, admin, { enabled: true, manifest_url: URL_OK })

    await client.get('/api/admin/updates').loginAs(admin)
    assert.equal(calls.n, 1, 'jamais vérifié : appel')
    now = now.plus({ hours: 5 })
    await client.get('/api/admin/updates').loginAs(admin)
    assert.equal(calls.n, 1, 'contrôle récent : pas d\'appel')
    now = now.plus({ hours: 8 })
    await client.get('/api/admin/updates').loginAs(admin)
    assert.equal(calls.n, 2, 'plus de 12 h : nouvel appel')

    // après une erreur, on retente au bout d'1 h seulement
    setUpdateDeps({ fetchText: async () => { calls.n++; throw new SafeFetchError('Connexion impossible au serveur de mises à jour.') } })
    now = now.plus({ hours: 13 })
    await client.get('/api/admin/updates').loginAs(admin)
    assert.equal(calls.n, 3)
    now = now.plus({ minutes: 20 })
    await client.get('/api/admin/updates').loginAs(admin)
    assert.equal(calls.n, 3, 'erreur récente : pas de nouvel appel')
    now = now.plus({ hours: 1 })
    await client.get('/api/admin/updates').loginAs(admin)
    assert.equal(calls.n, 4)
  })

  test('désactivée : même une vérification demandée ne contacte personne', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const calls = stub('1.0.0', manifest(R('1.1.0')))
    await put(client, admin, { enabled: false, manifest_url: URL_OK })
    ;(await client.post('/api/admin/updates/check').loginAs(admin).withCsrfToken().json({})).assertStatus(200)
    assert.equal(calls.n, 0)
  })

  test('changer l\'adresse efface le résultat de l\'ancienne source', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', manifest(R('1.1.0')))
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    assert.equal((await refresh(client, admin)).state, 'available')
    const b = (await put(client, admin, { enabled: true, manifest_url: 'https://autre.exemple.fr/maj.json' })).body()
    assert.equal(b.state, 'not_checked')
    assert.isNull(b.last_checked_at)
    assert.isNull(b.update)
  })

  test('adresse par défaut de l\'environnement : proposée, mais la vérification reste à activer', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const calls = stub('1.0.0', manifest(R('1.1.0')))
    setUpdateDeps({ defaultManifestUrl: () => URL_OK })
    const b = (await client.get('/api/admin/updates').loginAs(admin)).body()
    assert.equal(b.default_manifest_url, URL_OK)
    assert.equal(b.state, 'disabled')
    assert.equal(calls.n, 0)
    await put(client, admin, { enabled: true, manifest_url: null })
    ;(await client.post('/api/admin/updates/check').loginAs(admin).withCsrfToken().json({})).assertStatus(200)
    assert.deepEqual(calls.urls, [URL_OK])
  })

  test('historique : chaque changement de version installée est consigné (une seule fois)', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', manifest(R('1.0.0')))
    await client.get('/api/admin/updates').loginAs(admin)
    await client.get('/api/admin/updates').loginAs(admin)
    stub('1.1.0', manifest(R('1.0.0')))
    const b = (await client.get('/api/admin/updates').loginAs(admin)).body()
    assert.deepEqual(b.history.map((h: any) => [h.from_version, h.to_version]), [['1.0.0', '1.1.0'], [null, '1.0.0']])
    assert.equal((await UpdateSetting.findOrFail(1)).installedVersion, '1.1.0')
  })

  test('plafond : la route de vérification manuelle est limitée (6 par minute)', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', manifest(R('1.1.0')))
    let limited = 0
    for (let i = 0; i < 8; i++) {
      const res = await client.post('/api/admin/updates/check').loginAs(admin).withCsrfToken().json({})
      if (res.status() === 429) limited++
    }
    assert.isAbove(limited, 0)
  })

  test('checkNow ne lance qu\'un appel à la fois', async ({ assert }) => {
    const row = await UpdateSetting.firstOrCreate({ id: 1 }, { id: 1, enabled: true, manifestUrl: URL_OK })
    void row
    let n = 0
    setUpdateDeps({ currentVersion: () => '1.0.0', fetchText: async () => { n++; await new Promise((r) => setTimeout(r, 30)); return manifest(R('1.1.0')) } })
    await Promise.all([checkNow(), checkNow(), checkNow()])
    assert.equal(n, 1)
  })
})

test.group('mises à jour — sauvegarde de la base', (group) => {
  group.each.setup(isolated)
  group.each.timeout(30_000)

  const script = (body: string) => {
    const file = join(mkdtempSync(join(tmpdir(), 'nexthop-dump-')), 'fake-dump.js')
    writeFileSync(file, `#!/usr/bin/env node\n${body}\n`)
    chmodSync(file, 0o755)
    return file
  }
  const read = async (stream: NodeJS.ReadableStream) => {
    const chunks: Buffer[] = []
    for await (const c of stream) chunks.push(c as Buffer)
    return Buffer.concat(chunks)
  }
  const mkAdmin = () => User.create({ email: `a${Math.random().toString(36).slice(2)}@exemple.fr`, password: PASSWORD, isSuperuser: true })

  test('le dump est compressé, reçoit le mot de passe par l\'environnement (jamais en argument) et la base ciblée', async ({ assert }) => {
    const bin = script(`console.log(JSON.stringify({ argv: process.argv.slice(2), pwd: process.env.MYSQL_PWD ?? null }))`)
    env.set('MARIADB_DUMP_BIN', bin)
    const out = JSON.parse(gunzipSync(await read(await startBackup())).toString('utf8'))
    assert.include(out.argv, '--single-transaction')
    assert.include(out.argv, '--databases')
    assert.equal(out.argv[out.argv.indexOf('--databases') + 1], env.get('DB_DATABASE'))
    assert.notInclude(out.argv.join(' '), String(env.get('DB_PASSWORD') ?? '\u0000'))
    assert.equal(out.pwd, env.get('DB_PASSWORD') ?? null)
  })

  test('un dump interrompu (code de sortie ≠ 0) coupe le flux : il ne passe jamais pour une sauvegarde valide', async ({ assert }) => {
    env.set('MARIADB_DUMP_BIN', script(`process.stdout.write('-- debut du dump'); process.exit(3)`))
    const stream = await startBackup()
    const failure = await read(stream).then(() => null, (e: Error) => e)
    assert.isNotNull(failure)
  })

  test('outil introuvable : 422 lisible, rien n\'est journalisé comme sauvegarde', async ({ client, assert }) => {
    env.set('MARIADB_DUMP_BIN', '/chemin/inexistant/mariadb-dump')
    const admin = await mkAdmin()
    const res = await client.get('/api/admin/updates/backup').loginAs(admin)
    res.assertStatus(422)
    assert.match(res.body().message, /indisponible/)
    assert.isNull(await db.from('audit_logs').where('entity_type', 'database_backup').where('user_id', admin.id).first().then((r) => r ?? null))
  })

  test('téléchargement : en-têtes sans cache, nom daté, accès journalisé', async ({ client, assert }) => {
    env.set('MARIADB_DUMP_BIN', script(`console.log('-- Dump completed')`))
    const admin = await mkAdmin()
    const res = await client.get('/api/admin/updates/backup').loginAs(admin)
    res.assertStatus(200)
    assert.match(res.header('content-disposition') ?? '', /^attachment; filename="nexthop-sauvegarde-\d{8}T\d{6}Z\.sql\.gz"$/)
    assert.equal(res.header('cache-control'), 'no-store')
    assert.equal(res.header('content-type'), 'application/gzip')
    const log = await db.from('audit_logs').where('entity_type', 'database_backup').orderBy('id', 'desc').first()
    assert.equal(log.user_id, admin.id)
  })
})
