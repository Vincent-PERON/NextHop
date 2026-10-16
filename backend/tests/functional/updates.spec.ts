import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { Readable } from 'node:stream'
import limiter from '@adonisjs/limiter/services/main'
import { generateKeyPairSync, sign } from 'node:crypto'
import { DateTime } from 'luxon'
import env from '#start/env'
import User from '#models/user'
import UpdateSetting from '#models/update_setting'
import { SafeFetchError } from '#services/safe_fetch'
import { allowLocalManifest, resetUpdateDeps, setUpdateDeps, checkNow } from '#services/update_service'
import { startBackup } from '#services/database_backup'
import { decryptChunks } from '#services/backup_crypto'
import { RELEASE_KEYS, trustedKeys } from '#services/manifest_keys'

const PASSWORD = 'Un-mot-de-passe-solide-1'
const PASSPHRASE = 'une phrase secrète de test solide'
const URL_OK = 'https://exemple.fr/nexthop/maj.json'

// Horloge figée et paire de clés de test : le manifeste doit être signé (voir manifest_signature.ts), la clé de l'éditeur n'est jamais utilisée ici.
const T0 = DateTime.fromISO('2026-11-01T08:00:00Z', { zone: 'utc' })
const KEY = generateKeyPairSync('ed25519')
const TRUSTED = [{ kid: 'test', pem: KEY.publicKey.export({ type: 'spki', format: 'pem' }).toString() }]
const signWith = (privateKey: typeof KEY.privateKey, payload: object, kid = 'test') => {
  const bytes = Buffer.from(JSON.stringify(payload))
  return JSON.stringify({
    format: 'nexthop-manifest/1',
    kid,
    payload: bytes.toString('base64url'),
    signature: sign(null, Buffer.concat([Buffer.from('nexthop-manifest/1\n'), bytes]), privateKey).toString('base64url'),
  })
}
const validity = (issued: DateTime = T0.minus({ hours: 1 })) => ({ issued_at: issued.toUTC().toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'"), expires_at: issued.plus({ days: 60 }).toUTC().toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'") })
const signedManifest = (releases: object[], extra: object = {}) => signWith(KEY.privateKey, { schema: 1, ...validity(), releases, ...extra })
const manifest = (...releases: object[]) => signedManifest(releases)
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
  group.each.setup(() => setUpdateDeps({ trustedKeys: () => TRUSTED, now: () => T0 }))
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
    ;(await client.post('/api/admin/updates/backup').loginAs(user).withCsrfToken().json({ password: PASSWORD, passphrase: PASSPHRASE })).assertStatus(403)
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
      if (mode === 'bad') return signedManifest([{ version: 'x' }])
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
    let now = T0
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

  test('manifeste non signé (même contenu valide) : refusé, aucune notification', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', JSON.stringify({ schema: 1, ...validity(), releases: [R('9.0.0')] }))
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    const b = await refresh(client, admin)
    assert.match(b.last_error, /non signé/)
    assert.isNull(b.update)
    assert.isNull(b.manifest)
    assert.notEqual(b.state, 'available')
  })

  test('manifeste signé par un tiers ou modifié en transit : refusé, aucune notification', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const attacker = generateKeyPairSync('ed25519')
    let body = signWith(attacker.privateKey, { schema: 1, ...validity(), releases: [R('9.0.0', { notes_url: 'https://pirate.exemple/' })] })
    stub('1.0.0', () => body)
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    let b = await refresh(client, admin)
    assert.match(b.last_error, /Signature du manifeste invalide/)
    assert.isNull(b.update)

    // contenu légitime altéré après signature
    const genuine = JSON.parse(manifest(R('1.1.0')))
    genuine.payload = Buffer.from(JSON.stringify({ schema: 1, ...validity(), releases: [R('9.0.0')] })).toString('base64url')
    body = JSON.stringify(genuine)
    b = await refresh(client, admin)
    assert.match(b.last_error, /Signature du manifeste invalide/)
    assert.isNull(b.update)
  })

  test('sans clé de confiance : aucun appel sortant, erreur explicite', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const calls = stub('1.0.0', manifest(R('1.1.0')))
    setUpdateDeps({ trustedKeys: () => [] })
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    const b = await refresh(client, admin)
    assert.equal(calls.n, 0)
    assert.match(b.last_error, /Aucune clé de signature/)
    assert.isNull(b.update)
  })

  test('manifeste expiré : refusé ; le dernier manifeste valide reste affiché tant qu\'il est valable', async ({ client, assert }) => {
    const admin = await mkUser(true)
    let body = manifest(R('1.1.0'))
    stub('1.0.0', () => body)
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    assert.equal((await refresh(client, admin)).state, 'available')

    body = signedManifest([R('1.2.0')], validity(T0.minus({ days: 70 })))
    const b = await refresh(client, admin)
    assert.match(b.last_error, /expiré/)
    assert.equal(b.update.target, '1.1.0', 'le manifeste valide précédent est conservé')
  })

  test('rejeu : un manifeste authentique mais plus ancien que le dernier reçu est refusé (ancien correctif de sécurité non masqué)', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const older = signedManifest([R('1.0.0')], validity(T0.minus({ days: 10 })))
    const newer = signedManifest([R('1.0.1', { security: true })], validity(T0.minus({ days: 1 })))
    let body = newer
    stub('1.0.0', () => body)
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    assert.equal((await refresh(client, admin)).update.target, '1.0.1')

    body = older // un attaquant sert l'ancien manifeste (qui ne mentionne pas 1.0.1)
    const b = await refresh(client, admin)
    assert.match(b.last_error, /plus ancien/)
    assert.equal(b.update.target, '1.0.1')
    assert.isTrue(b.update.security)

    body = newer // le même manifeste (ou un plus récent) reste accepté
    assert.isNull((await refresh(client, admin)).last_error)
  })

  test('authenticité affichée : clé, date d\'émission et d\'expiration du manifeste vérifié', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', manifest(R('1.1.0')))
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    const b = await refresh(client, admin)
    assert.equal(b.manifest.key_id, 'test')
    assert.equal(DateTime.fromISO(b.manifest.issued_at).toMillis(), T0.minus({ hours: 1 }).toMillis())
    assert.equal(DateTime.fromISO(b.manifest.expires_at).toMillis(), T0.minus({ hours: 1 }).plus({ days: 60 }).toMillis())
  })

  test('le cache est revérifié à la lecture : clé retirée ou manifeste devenu expiré = plus de notification', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', manifest(R('1.1.0')))
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    assert.equal((await refresh(client, admin)).state, 'available')

    setUpdateDeps({ trustedKeys: () => [{ kid: 'autre', pem: generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString() }], fetchText: async () => { throw new SafeFetchError('Connexion impossible au serveur de mises à jour.') } })
    let b = (await client.get('/api/admin/updates').loginAs(admin)).body()
    assert.isNull(b.update)
    assert.isNull(b.manifest)

    setUpdateDeps({ trustedKeys: () => TRUSTED, now: () => T0.plus({ days: 61 }) })
    b = (await client.get('/api/admin/updates').loginAs(admin)).body()
    assert.isNull(b.update, 'manifeste expiré : on n\'affirme plus rien')
    assert.match(b.last_error, /Connexion impossible|plus valide/)
  })

  test('changer l\'adresse efface aussi la mémoire anti-rejeu', async ({ client, assert }) => {
    const admin = await mkUser(true)
    stub('1.0.0', manifest(R('1.1.0')))
    await put(client, admin, { enabled: true, manifest_url: URL_OK })
    await refresh(client, admin)
    assert.isNotNull((await UpdateSetting.findOrFail(1)).manifestIssuedAt)
    await put(client, admin, { enabled: true, manifest_url: 'https://autre.exemple.fr/maj.json' })
    assert.isNull((await UpdateSetting.findOrFail(1)).manifestIssuedAt)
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
  group.each.setup(() => limiter.clear()) // plafond de 3 par 10 minutes : chaque test repart d'un compteur vide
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

  const download = (client: any, admin: User, body: object) => client.post('/api/admin/updates/backup').loginAs(admin).withCsrfToken().json(body)

  test('outil introuvable : 422 lisible, rien n\'est journalisé comme sauvegarde', async ({ client, assert }) => {
    env.set('MARIADB_DUMP_BIN', '/chemin/inexistant/mariadb-dump')
    const admin = await mkAdmin()
    const res = await download(client, admin, { password: PASSWORD, passphrase: PASSPHRASE })
    res.assertStatus(422)
    assert.match(res.body().message, /indisponible/)
    assert.isNull(await db.from('audit_logs').where('entity_type', 'database_backup').where('user_id', admin.id).first().then((r) => r ?? null))
  })

  test('téléchargement : fichier chiffré (jamais le SQL en clair), en-têtes sans cache, nom daté, accès journalisé sans secret', async ({ client, assert }) => {
    env.set('MARIADB_DUMP_BIN', script(`console.log('-- Dump completed: donnée-sensible')`))
    const admin = await mkAdmin()
    const res = await download(client, admin, { password: PASSWORD, passphrase: PASSPHRASE })
    res.assertStatus(200)
    assert.match(res.header('content-disposition') ?? '', /^attachment; filename="nexthop-sauvegarde-\d{8}T\d{6}Z\.sql\.gz\.enc"$/)
    assert.equal(res.header('cache-control'), 'no-store')
    assert.equal(res.header('content-type'), 'application/octet-stream')

    const body: Buffer = Buffer.isBuffer(res.response.body) ? res.response.body : Buffer.from(res.response.text ?? '', 'binary')
    assert.equal(body.subarray(0, 4).toString(), 'NXBK')
    assert.equal(body.indexOf('donnée-sensible'), -1)
    assert.equal(body.indexOf('Dump completed'), -1)
    // le bon mot de passe rend le dump compressé d'origine
    const out: Buffer[] = []
    for await (const c of decryptChunks(Readable.from([body]), PASSPHRASE)) out.push(c)
    assert.include(gunzipSync(Buffer.concat(out)).toString('utf8'), 'donnée-sensible')

    const log = await db.from('audit_logs').where('entity_type', 'database_backup').orderBy('id', 'desc').first()
    assert.equal(log.user_id, admin.id)
    assert.notInclude(JSON.stringify(log), PASSPHRASE)
    assert.notInclude(JSON.stringify(log), PASSWORD)
  })

  test('ré-authentification : mauvais mot de passe du compte refusé (400), rien n\'est généré ni journalisé', async ({ client, assert }) => {
    env.set('MARIADB_DUMP_BIN', script(`console.log('-- Dump completed')`))
    const admin = await mkAdmin()
    const res = await download(client, admin, { password: 'Mauvais-mot-de-passe-1', passphrase: PASSPHRASE })
    res.assertStatus(400)
    assert.match(res.body().message, /Mot de passe du compte incorrect/)
    assert.isNull(await db.from('audit_logs').where('entity_type', 'database_backup').where('user_id', admin.id).first().then((r) => r ?? null))
  })

  test('plafond : 3 sauvegardes par 10 minutes (les tentatives à mauvais mot de passe comptent aussi)', async ({ client, assert }) => {
    env.set('MARIADB_DUMP_BIN', script(`console.log('-- Dump completed')`))
    const admin = await mkAdmin()
    const statuses: number[] = []
    let last: any
    for (let i = 0; i < 5; i++) {
      last = await download(client, admin, { password: 'Mauvais-mot-de-passe-1', passphrase: PASSPHRASE })
      statuses.push(last.status())
    }
    assert.deepEqual(statuses, [400, 400, 400, 429, 429])
    assert.match(last.body().message, /Trop de requêtes/)
  })

  test('phrase secrète : au moins 12 caractères, différente du mot de passe du compte (422)', async ({ client }) => {
    env.set('MARIADB_DUMP_BIN', script(`console.log('-- Dump completed')`))
    const admin = await mkAdmin()
    ;(await download(client, admin, { password: PASSWORD, passphrase: 'courte' })).assertStatus(422)
    ;(await download(client, admin, { password: PASSWORD })).assertStatus(422)
    ;(await download(client, admin, { password: PASSWORD, passphrase: PASSWORD })).assertStatus(422)
    ;(await client.get('/api/admin/updates/backup').loginAs(admin)).assertStatus(404) // l'ancienne route GET (sans ré-authentification) n'existe plus
  })
})

test.group('mises à jour — clés de confiance', (group) => {
  group.each.teardown(() => {
    env.set('NODE_ENV', 'test')
    env.set('UPDATE_DEV_PUBLIC_KEY_FILE', undefined as any)
  })

  const devKeyFile = () => {
    const file = join(mkdtempSync(join(tmpdir(), 'nexthop-key-')), 'dev.pem')
    writeFileSync(file, KEY.publicKey.export({ type: 'spki', format: 'pem' }))
    return file
  }

  test('seule la clé de l\'éditeur est acceptée par défaut, même si un fichier de clé de test est indiqué', ({ assert }) => {
    env.set('UPDATE_DEV_PUBLIC_KEY_FILE', devKeyFile())
    assert.deepEqual(trustedKeys().map((k) => k.kid), RELEASE_KEYS.map((k) => k.kid))
    assert.isAbove(RELEASE_KEYS.length, 0)
  })

  test('la clé de test n\'est reconnue qu\'en développement', ({ assert }) => {
    env.set('NODE_ENV', 'development')
    env.set('UPDATE_DEV_PUBLIC_KEY_FILE', devKeyFile())
    assert.include(trustedKeys().map((k) => k.kid), 'dev')
    env.set('UPDATE_DEV_PUBLIC_KEY_FILE', '/chemin/inexistant.pem')
    assert.notInclude(trustedKeys().map((k) => k.kid), 'dev')
  })
})
