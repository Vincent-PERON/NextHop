import { createServer, type Server } from 'node:http'
import { createHash } from 'node:crypto'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import encryption from '@adonisjs/core/services/encryption'
import db from '@adonisjs/lucid/services/db'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'
import { InvalidCredentialsError } from 'ldapts'
import User from '#models/user'
import Group from '#models/group'
import AuthProvider from '#models/auth_provider'
import UserIdentity from '#models/user_identity'
import { setLdapClientFactory, type LdapClientLike } from '#services/ldap_service'
import { setTestIssuer } from '#services/oidc_service'

const uniq = () => Math.random().toString(36).slice(2, 10)

// ---- faux annuaire LDAP -----------------------------------------------------------------------------------------------
interface FakeLdap {
  users: Record<string, { dn: string; password: string; attrs: Record<string, unknown> }>
  calls: { bind: [string, string][]; filters: string[] }
  down?: boolean
  duplicates?: boolean
}
const installFakeLdap = (dir: FakeLdap) => {
  setLdapClientFactory((): LdapClientLike => ({
    async startTLS() {},
    async bind(dn, password) {
      if (dir.down) throw new Error('connect ECONNREFUSED')
      dir.calls.bind.push([dn, password])
      if (dn === 'cn=svc,dc=ex,dc=fr') {
        if (password !== 'svc-secret') throw new InvalidCredentialsError('bad service account')
        return
      }
      const u = Object.values(dir.users).find((x) => x.dn === dn)
      if (!u || u.password !== password) throw new InvalidCredentialsError('bad password')
    },
    async search(_base, options) {
      dir.calls.filters.push(String(options.filter))
      const m = /^\(uid=(.*)\)$/.exec(String(options.filter))
      const u = m ? dir.users[m[1]] : undefined
      const entries = u ? [{ dn: u.dn, ...u.attrs }] : []
      return { searchEntries: dir.duplicates && u ? [...entries, ...entries] : entries }
    },
    async unbind() {},
  }))
}

// ---- faux fournisseur OpenID Connect ------------------------------------------------------------------------------------
interface FakeIdp {
  base: string
  server: Server
  claims: Record<string, unknown>
  nonceOverride?: string
  reject?: boolean
}
async function startIdp(clientId: string, clientSecret: string): Promise<FakeIdp> {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
  const codes = new Map<string, { nonce: string; challenge: string }>()
  const idp = { claims: {} } as FakeIdp
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, idp.base)
    const json = (o: unknown, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(o))
    }
    if (url.pathname === '/.well-known/openid-configuration') {
      return json({
        issuer: idp.base,
        authorization_endpoint: `${idp.base}/authorize`,
        token_endpoint: `${idp.base}/token`,
        jwks_uri: `${idp.base}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_post'],
      })
    }
    if (url.pathname === '/jwks') return json({ keys: [jwk] })
    if (url.pathname === '/token' && req.method === 'POST') {
      let body = ''
      for await (const c of req) body += c
      const f = new URLSearchParams(body)
      const entry = codes.get(f.get('code') ?? '')
      const verifierOk = entry && createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') === entry.challenge
      if (idp.reject || !entry || !verifierOk || f.get('client_id') !== clientId || f.get('client_secret') !== clientSecret) return json({ error: 'invalid_grant' }, 400)
      const idToken = await new SignJWT({ ...idp.claims, nonce: idp.nonceOverride ?? entry.nonce })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(idp.base)
        .setAudience(clientId)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey)
      return json({ access_token: 'at', token_type: 'Bearer', id_token: idToken, expires_in: 300 })
    }
    json({ error: 'not_found' }, 404)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  idp.server = server
  idp.base = `http://127.0.0.1:${(server.address() as any).port}`
  ;(idp as any).register = (code: string, nonce: string, challenge: string) => codes.set(code, { nonce, challenge })
  return idp
}

test.group('connexion externe', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)
  group.each.teardown(() => {
    setLdapClientFactory(null)
    setTestIssuer(null)
  })

  const mkUser = (o: Partial<{ isSuperuser: boolean; isActive: boolean; email: string }> = {}) =>
    User.create({ email: o.email ?? `u${uniq()}@exemple.fr`, password: 'Un-mot-de-passe-solide-1', isSuperuser: false, ...o })
  const mkAdmin = () => mkUser({ isSuperuser: true })

  const ldapConfig = { url: 'ldaps://ldap.exemple.fr', start_tls: false, bind_dn: 'cn=svc,dc=ex,dc=fr', base_dn: 'dc=ex,dc=fr', login_attribute: 'uid', extra_filter: null, email_attribute: 'mail', first_name_attribute: 'givenName', last_name_attribute: 'sn', ca_certificate: null }
  const mkProvider = async (type: 'ldap' | 'google' | 'microsoft', o: { config?: object; secret?: string; autoCreate?: boolean; enabled?: boolean; groupId?: number } = {}) => {
    await AuthProvider.query().where('type', type).delete()
    const defaults: Record<string, object> = {
      ldap: ldapConfig,
      google: { client_id: 'cid.apps.googleusercontent.com', hosted_domain: 'exemple.fr', public_url: 'http://127.0.0.1:3333' },
      microsoft: { tenant_id: '11111111-2222-3333-4444-555555555555', client_id: '22222222-2222-3333-4444-555555555555', public_url: 'http://127.0.0.1:3333' },
    }
    return AuthProvider.create({
      type, enabled: o.enabled ?? true, label: type.toUpperCase(), config: (o.config ?? defaults[type]) as any,
      secretEnc: encryption.encrypt(o.secret ?? 'svc-secret'), autoCreate: o.autoCreate ?? false, defaultGroupId: o.groupId ?? null,
    })
  }

  // ---------------------------------------------------------------- LDAP
  const dirWith = (over: Partial<FakeLdap> = {}): FakeLdap => ({
    users: { jdupont: { dn: 'uid=jdupont,dc=ex,dc=fr', password: 'S3cret-annuaire', attrs: { uid: 'jdupont', mail: 'J.Dupont@Exemple.fr', givenName: 'Jean', sn: 'Dupont' } } },
    calls: { bind: [], filters: [] },
    ...over,
  })
  const ldapLogin = (client: any, username: string, password: string) => client.post('/api/auth/ldap/login').withCsrfToken().json({ username, password })

  test('LDAP : connexion, création automatique (lecture seule, groupe par défaut), rien de plus', async ({ client, assert }) => {
    const dir = dirWith()
    installFakeLdap(dir)
    const group = await Group.create({ name: `g${uniq()}` })
    await mkProvider('ldap', { autoCreate: true, groupId: group.id })

    const res = await ldapLogin(client, 'jdupont', 'S3cret-annuaire')
    res.assertStatus(200)
    assert.equal(res.body().email, 'j.dupont@exemple.fr')
    assert.isFalse(res.body().is_superuser)
    assert.isFalse(res.body().must_change_credentials)
    const user = await User.findByOrFail('email', 'j.dupont@exemple.fr')
    assert.equal(user.firstName, 'Jean')
    assert.deepEqual((await user.related('groups').query()).map((g) => g.id), [group.id])
    assert.isTrue(await UserIdentity.query().where('user_id', user.id).where('subject', 'jdupont').first().then(Boolean))
    // le mot de passe local est inutilisable
    ;(await client.post('/api/auth/login').withCsrfToken().json({ email: user.email, password: 'S3cret-annuaire' })).assertStatus(400)
    // le compte de service a servi à chercher, l'utilisateur a été authentifié avec SON mot de passe
    assert.deepEqual(dir.calls.bind, [['cn=svc,dc=ex,dc=fr', 'svc-secret'], ['uid=jdupont,dc=ex,dc=fr', 'S3cret-annuaire']])
    // 2e connexion : même compte, pas de doublon
    ;(await ldapLogin(client, 'jdupont', 'S3cret-annuaire')).assertStatus(200)
    assert.equal(await User.query().where('email', 'j.dupont@exemple.fr').count('* as n').first().then((r) => Number(r!.$extras.n)), 1)
    // les connexions sont journalisées
    assert.isOk(await db.from('audit_logs').where('action', 'login').where('user_id', user.id).first())
  })

  test('LDAP : mauvais mot de passe, inconnu, ambigu, vide → même réponse générique ; jamais de bind à vide', async ({ client, assert }) => {
    const dir = dirWith()
    installFakeLdap(dir)
    await mkProvider('ldap', { autoCreate: true })
    for (const [u, p] of [['jdupont', 'mauvais'], ['inconnu', 'x'], ['*', 'x']] as const) {
      const r = await ldapLogin(client, u, p)
      r.assertStatus(400)
      assert.equal(r.body().message, 'Identifiants invalides.')
    }
    ;(await ldapLogin(client, 'jdupont', '')).assertStatus(422) // refusé dès la validation
    installFakeLdap({ ...dir, duplicates: true })
    ;(await ldapLogin(client, 'jdupont', 'S3cret-annuaire')).assertStatus(400)
    assert.notInclude(dir.calls.bind.map((b) => b[1]), '')
    // injection dans l'identifiant : le filtre reçu par l'annuaire est échappé
    assert.include(dir.calls.filters, '(uid=\\2a)')
  })

  test('LDAP : inconnu sans création automatique → refus explicite ; compte local existant → lié ; désactivé → générique', async ({ client, assert }) => {
    installFakeLdap(dirWith())
    const provider = await mkProvider('ldap', { autoCreate: false })
    const res = await ldapLogin(client, 'jdupont', 'S3cret-annuaire')
    res.assertStatus(403)
    assert.match(res.body().message, /Aucun compte IPAM/)

    const local = await mkUser({ email: 'j.dupont@exemple.fr', isSuperuser: true })
    ;(await ldapLogin(client, 'jdupont', 'S3cret-annuaire')).assertStatus(200) // rapprochement par e-mail
    assert.equal((await UserIdentity.query().where('subject', 'jdupont').firstOrFail()).userId, local.id)
    local.isActive = false
    await local.save()
    const off = await ldapLogin(client, 'jdupont', 'S3cret-annuaire')
    off.assertStatus(400)
    assert.equal(off.body().message, 'Identifiants invalides.')
    void provider
  })

  test('LDAP : annuaire injoignable → 503 sans consommer le quota de tentatives ; fournisseur désactivé → refus', async ({ client }) => {
    const dir = dirWith({ down: true })
    installFakeLdap(dir)
    await mkProvider('ldap', { autoCreate: true })
    for (let i = 0; i < 8; i++) (await ldapLogin(client, 'jdupont', 'x')).assertStatus(503)
    dir.down = false
    ;(await ldapLogin(client, 'jdupont', 'S3cret-annuaire')).assertStatus(200) // pas bloqué par les pannes
    await AuthProvider.query().where('type', 'ldap').update({ enabled: false })
    ;(await ldapLogin(client, 'jdupont', 'S3cret-annuaire')).assertStatus(400)
  })

  test('LDAP : plafond de tentatives par identifiant (5) puis 429', async ({ client }) => {
    installFakeLdap(dirWith())
    await mkProvider('ldap', { autoCreate: true })
    const name = `cible${uniq()}`
    for (let i = 0; i < 5; i++) (await ldapLogin(client, name, 'x')).assertStatus(400)
    ;(await ldapLogin(client, name, 'x')).assertStatus(429)
  })

  // ---------------------------------------------------------------- SSO (OpenID Connect)
  // valeur brute (déjà chiffrée par le serveur) du cookie de flux, à renvoyer telle quelle
  const cookieOf = (res: any) => {
    const pair = String(res.headers()['set-cookie']?.find((c: string) => c.startsWith('ipam_sso=')) ?? '').split(';')[0]
    return pair ? decodeURIComponent(pair.slice('ipam_sso='.length)) : '' // le client de test ré-encode à l'envoi
  }
  // le client de test réécrit l'en-tête Cookie depuis son « jar » : on y dépose la valeur exacte reçue du serveur
  const withFlow = (req: any, cookie: string) => {
    if (cookie) req.cookiesJar.ipam_sso = { name: 'ipam_sso', value: cookie }
    return req
  }
  const start = async (client: any, type: string) => {
    const res = await client.get(`/api/auth/sso/${type}/start`).redirects(0)
    const loc = String(res.headers().location ?? '')
    return { res, cookie: cookieOf(res), url: /^https?:/.test(loc) ? new URL(loc) : null }
  }
  const callback = (client: any, type: string, cookie: string, query: Record<string, string>) =>
    withFlow(client.get(`/api/auth/sso/${type}/callback`).qs(query), cookie).redirects(0)
  const exchange = (client: any, ticket: string, cookie: string) => withFlow(client.post('/api/auth/sso/exchange'), cookie).withCsrfToken().json({ ticket })

  /** Déroule un parcours complet : start → (le faux IdP enregistre le code) → callback. */
  async function login(client: any, idp: FakeIdp, type: string, opts: { state?: string; drop?: boolean; extraQuery?: Record<string, string> } = {}) {
    const s = await start(client, type)
    const p = s.url!.searchParams
    const code = `code-${uniq()}`
    ;(idp as any).register(code, p.get('nonce')!, p.get('code_challenge')!)
    const cb = opts.drop ? await client.get(`/api/auth/sso/${type}/callback`).qs({ code, state: p.get('state')! }).redirects(0) : await callback(client, type, s.cookie, { code, state: opts.state ?? p.get('state')!, ...opts.extraQuery })
    return { s, cb, location: String(cb.headers().location ?? '') }
  }

  const withIdp = async (type: 'google' | 'microsoft', claims: Record<string, unknown>, providerOpts: Parameters<typeof mkProvider>[1] = {}) => {
    const cfg = type === 'google' ? { client_id: 'cid.apps.googleusercontent.com', hosted_domain: 'exemple.fr', public_url: 'http://127.0.0.1:3333' } : { tenant_id: '11111111-2222-3333-4444-555555555555', client_id: '22222222-2222-3333-4444-555555555555', public_url: 'http://127.0.0.1:3333' }
    const idp = await startIdp(cfg.client_id, 'idp-secret')
    idp.claims = claims
    setTestIssuer(new URL(idp.base))
    await mkProvider(type, { secret: 'idp-secret', config: cfg, ...providerOpts })
    return idp
  }
  const googleClaims = (over: Record<string, unknown> = {}) => ({ sub: `g-${uniq()}`, email: `bob${uniq()}@exemple.fr`, email_verified: true, hd: 'exemple.fr', given_name: 'Bob', family_name: 'Martin', ...over })

  test('Google : start → PKCE S256, state, nonce, domaine ; cookie de flux Lax, httpOnly, limité à /api/auth/sso', async ({ client, assert }) => {
    const idp = await withIdp('google', googleClaims())
    try {
      const { res, url } = await start(client, 'google')
      res.assertStatus(302)
      const p = url!.searchParams
      assert.equal(url!.origin, idp.base)
      assert.equal(p.get('code_challenge_method'), 'S256')
      assert.isAbove(p.get('state')!.length, 20)
      assert.isAbove(p.get('nonce')!.length, 20)
      assert.equal(p.get('redirect_uri'), 'http://127.0.0.1:3333/api/auth/sso/google/callback')
      assert.equal(p.get('hd'), 'exemple.fr')
      assert.equal(p.get('scope'), 'openid profile email')
      const setCookie = String(res.headers()['set-cookie'])
      assert.match(setCookie, /ipam_sso=/)
      assert.match(setCookie, /HttpOnly/i)
      assert.match(setCookie, /SameSite=Lax/i)
      assert.match(setCookie, /Path=\/api\/auth\/sso/)
      assert.notInclude(setCookie, p.get('state')!) // chiffré : rien de lisible
    } finally {
      idp.server.close()
    }
  })

  test('Google : parcours complet → billet à usage unique → session ; création auto en lecture seule', async ({ client, assert }) => {
    const claims = googleClaims({ email: 'nouvelle.personne@exemple.fr' })
    const idp = await withIdp('google', claims, { autoCreate: true })
    try {
      const { s, cb, location } = await login(client, idp, 'google')
      cb.assertStatus(302)
      assert.match(location, /^\/sso\/complete\?ticket=[\w-]{40,}$/)
      const ticket = new URL(location, 'http://x').searchParams.get('ticket')!

      const ex = await exchange(client, ticket, cookieOf(cb) || s.cookie)
      ex.assertStatus(200)
      assert.equal(ex.body().email, 'nouvelle.personne@exemple.fr')
      assert.isFalse(ex.body().is_superuser)
      assert.deepEqual(ex.body().permissions.subnet, ['view'])
      assert.match(String(ex.headers()['set-cookie']), /adonis-session=/) // session créée par l'appel même site

      // rejeu du même billet : refusé
      ;(await exchange(client, ticket, cookieOf(cb) || s.cookie)).assertStatus(400)
      // 2e connexion : même identité → même compte (pas de doublon), même si l'e-mail change chez le fournisseur
      idp.claims = { ...claims, email: 'autre.adresse@exemple.fr' }
      const again = await login(client, idp, 'google')
      const t2 = new URL(again.location, 'http://x').searchParams.get('ticket')!
      assert.equal((await exchange(client, t2, cookieOf(again.cb) || again.s.cookie)).body().email, 'nouvelle.personne@exemple.fr')
    } finally {
      idp.server.close()
    }
  })

  test('SSO : billet volé sans le cookie de liaison, billet expiré, cookie d\'un autre navigateur → refusés', async ({ client, assert }) => {
    const idp = await withIdp('google', googleClaims(), { autoCreate: true })
    try {
      const a = await login(client, idp, 'google')
      const ticket = new URL(a.location, 'http://x').searchParams.get('ticket')!
      const other = await start(client, 'google') // autre navigateur : autre secret de liaison
      ;(await exchange(client, ticket, other.cookie)).assertStatus(400)
      ;(await client.post('/api/auth/sso/exchange').withCsrfToken().json({ ticket })).assertStatus(400) // sans cookie
      ;(await exchange(client, ticket, cookieOf(a.cb) || a.s.cookie)).assertStatus(400) // déjà consommé par la 1re tentative

      const b = await login(client, idp, 'google')
      const t2 = new URL(b.location, 'http://x').searchParams.get('ticket')!
      await db.from('sso_tickets').update({ expires_at: '2000-01-01 00:00:00' })
      ;(await exchange(client, t2, cookieOf(b.cb) || b.s.cookie)).assertStatus(400)
      assert.equal(await db.from('sso_tickets').count('* as n').first().then((r: any) => Number(r.n)), 0)
    } finally {
      idp.server.close()
    }
  })

  test('SSO : state incorrect, cookie absent, erreur du fournisseur, nonce/secret invalides → refus sans session', async ({ client, assert }) => {
    const idp = await withIdp('google', googleClaims(), { autoCreate: true })
    try {
      const err = (r: any, code: string) => assert.equal(String(r.location ?? r.headers().location), `/login?sso_error=${code}`)
      const badState = await login(client, idp, 'google', { state: 'faux-state' })
      err(badState.cb, 'failed')
      const noCookie = await login(client, idp, 'google', { drop: true })
      err(noCookie.cb, 'failed')
      const denied = await login(client, idp, 'google', { extraQuery: { error: 'access_denied' } })
      err(denied.cb, 'denied')
      idp.nonceOverride = 'nonce-rejoue'
      err((await login(client, idp, 'google')).cb, 'failed')
      idp.nonceOverride = undefined
      idp.reject = true
      err((await login(client, idp, 'google')).cb, 'failed')
      idp.reject = false
      assert.equal(await db.from('sso_tickets').count('* as n').first().then((r: any) => Number(r.n)), 0)
    } finally {
      idp.server.close()
    }
  })

  test('Google : autre domaine, e-mail non vérifié, compte grand public → refusés', async ({ client, assert }) => {
    const idp = await withIdp('google', googleClaims({ hd: 'autre.fr', email: 'x@autre.fr' }), { autoCreate: true })
    try {
      assert.equal((await login(client, idp, 'google')).location, '/login?sso_error=denied')
      idp.claims = googleClaims({ email_verified: false })
      assert.equal((await login(client, idp, 'google')).location, '/login?sso_error=denied')
      idp.claims = { sub: 'x', email: 'bob@gmail.com', email_verified: true }
      assert.equal((await login(client, idp, 'google')).location, '/login?sso_error=denied')
      assert.equal(await User.query().where('email', 'like', '%@autre.fr').count('* as n').first().then((r) => Number(r!.$extras.n)), 0)
    } finally {
      idp.server.close()
    }
  })

  test('SSO : inconnu sans création auto, compte désactivé, compte local lié par e-mail (super-utilisateur inchangé)', async ({ client, assert }) => {
    const claims = googleClaims({ email: 'admin.local@exemple.fr' })
    const idp = await withIdp('google', claims, { autoCreate: false })
    try {
      assert.equal((await login(client, idp, 'google')).location, '/login?sso_error=not_provisioned')
      const local = await mkUser({ email: 'admin.local@exemple.fr', isSuperuser: true })
      const ok = await login(client, idp, 'google')
      const ticket = new URL(ok.location, 'http://x').searchParams.get('ticket')!
      const ex = await exchange(client, ticket, cookieOf(ok.cb) || ok.s.cookie)
      assert.equal(ex.body().id, local.id)
      assert.isTrue(ex.body().is_superuser) // on ne rétrograde ni ne promeut personne
      local.isActive = false
      await local.save()
      assert.equal((await login(client, idp, 'google')).location, '/login?sso_error=denied')
    } finally {
      idp.server.close()
    }
  })

  test('Microsoft : locataire vérifié, identifiant stable oid, mauvais locataire refusé', async ({ client, assert }) => {
    const tid = '11111111-2222-3333-4444-555555555555'
    const claims = { sub: 'pairwise', oid: `oid-${uniq()}`, tid, preferred_username: 'Marie@Exemple.fr', given_name: 'Marie', family_name: 'Durand' }
    const idp = await withIdp('microsoft', claims, { autoCreate: true })
    try {
      const ok = await login(client, idp, 'microsoft')
      const ex = await exchange(client, new URL(ok.location, 'http://x').searchParams.get('ticket')!, cookieOf(ok.cb) || ok.s.cookie)
      ex.assertStatus(200)
      assert.equal(ex.body().email, 'marie@exemple.fr')
      assert.equal((await UserIdentity.query().where('provider_type', 'microsoft').firstOrFail()).subject, `${tid}:${claims.oid}`)
      idp.claims = { ...claims, tid: '99999999-2222-3333-4444-555555555555' }
      assert.equal((await login(client, idp, 'microsoft')).location, '/login?sso_error=denied')
    } finally {
      idp.server.close()
    }
  })

  test('SSO : fournisseur désactivé ou type inconnu', async ({ client, assert }) => {
    await mkProvider('google', { enabled: false })
    const s = await start(client, 'google')
    assert.equal(s.res.headers().location, '/login?sso_error=disabled')
    ;(await client.get('/api/auth/sso/github/start').redirects(0)).assertStatus(404)
    ;(await client.get('/api/auth/sso/ldap/start').redirects(0)).assertStatus(404)
  })

  // ---------------------------------------------------------------- Administration
  test('liste publique : seuls le type et le libellé des fournisseurs actifs', async ({ client, assert }) => {
    await AuthProvider.query().delete()
    await mkProvider('ldap', { enabled: true })
    await mkProvider('google', { enabled: false })
    const res = await client.get('/api/auth/providers')
    res.assertStatus(200)
    assert.deepEqual(res.body(), [{ type: 'ldap', label: 'LDAP' }])
    assert.notInclude(JSON.stringify(res.body()), 'exemple')
  })

  test('administration : réservée aux super-utilisateurs, validations, secret chiffré et jamais renvoyé', async ({ client, assert }) => {
    await AuthProvider.query().delete()
    const admin = await mkAdmin()
    const basic = await mkUser()
    ;(await client.get('/api/admin/auth-providers').loginAs(basic)).assertStatus(403)
    ;(await client.put('/api/admin/auth-providers/ldap').loginAs(basic).withCsrfToken().json({})).assertStatus(403)
    ;(await client.post('/api/admin/auth-providers/ldap/test').loginAs(basic).withCsrfToken().json({})).assertStatus(403)

    const list = await client.get('/api/admin/auth-providers').loginAs(admin)
    assert.deepEqual(list.body().map((p: any) => [p.type, p.enabled, p.has_secret]), [['ldap', false, false], ['microsoft', false, false], ['google', false, false]])

    const put = (type: string, body: object) => client.put(`/api/admin/auth-providers/${type}`).loginAs(admin).withCsrfToken().json(body)
    const ldap = (over: object = {}, cfg: object = {}) => ({ enabled: true, label: 'Annuaire', auto_create: false, secret: 'svc-secret', config: { ...ldapConfig, ...cfg }, ...over })

    ;(await put('ldap', ldap({}, { url: 'ldap://ldap.exemple.fr', start_tls: false }))).assertStatus(422) // mots de passe en clair
    ;(await put('ldap', ldap({}, { url: 'http://x' }))).assertStatus(422)
    ;(await put('ldap', ldap({}, { extra_filter: '(a=b' }))).assertStatus(422)
    ;(await put('ldap', ldap({}, { login_attribute: 'uid)(x' }))).assertStatus(422)
    ;(await put('ldap', ldap({}, { ca_certificate: 'pas un pem' }))).assertStatus(422)
    ;(await put('ldap', ldap({ secret: undefined }))).assertStatus(422) // activer sans secret
    ;(await put('ldap', ldap({ default_group_id: 999999 }))).assertStatus(422)
    ;(await put('nimportequoi', ldap())).assertStatus(404)

    const ok = await put('ldap', ldap({}, { url: 'ldap://ldap.exemple.fr', start_tls: true, extra_filter: '(memberOf=CN=ipam,DC=ex,DC=fr)' }))
    ok.assertStatus(200)
    assert.isTrue(ok.body().has_secret)
    assert.notInclude(JSON.stringify(ok.body()), 'svc-secret')
    const row = await AuthProvider.findByOrFail('type', 'ldap')
    assert.isOk(row.secretEnc)
    assert.notInclude(row.secretEnc!, 'svc-secret')
    assert.equal(encryption.decrypt(row.secretEnc!), 'svc-secret')

    // sans champ secret : conservé ; secret null : effacé (et on ne peut plus rester activé)
    ;(await put('ldap', ldap({ secret: undefined, label: 'Renommé' }))).assertStatus(200)
    assert.equal(encryption.decrypt((await AuthProvider.findByOrFail('type', 'ldap')).secretEnc!), 'svc-secret')
    ;(await put('ldap', ldap({ secret: null }))).assertStatus(422)
    assert.isFalse((await put('ldap', ldap({ secret: null, enabled: false }))).body().has_secret)

    const ms = (cfg: object) => ({ enabled: true, label: 'Microsoft', auto_create: true, secret: 'client-secret', config: { tenant_id: '11111111-2222-3333-4444-555555555555', client_id: '22222222-2222-3333-4444-555555555555', public_url: 'https://ipam.exemple.fr', ...cfg } })
    ;(await put('microsoft', ms({ tenant_id: 'common' }))).assertStatus(422) // locataire précis obligatoire
    ;(await put('microsoft', ms({ public_url: 'http://ipam.exemple.fr' }))).assertStatus(422) // https requis hors local
    ;(await put('microsoft', ms({ public_url: 'https://user:pw@ipam.exemple.fr' }))).assertStatus(422)
    const m = await put('microsoft', ms({ public_url: 'https://ipam.exemple.fr/chemin/ignore' }))
    m.assertStatus(200)
    assert.equal(m.body().config.public_url, 'https://ipam.exemple.fr') // ramené à l'origine
    assert.equal(m.body().redirect_uri, 'https://ipam.exemple.fr/api/auth/sso/microsoft/callback')

    ;(await put('google', { enabled: true, label: 'G', auto_create: false, secret: 's', config: { client_id: 'x', hosted_domain: 'exemple.fr', public_url: 'https://ipam.exemple.fr' } })).assertStatus(422)
    ;(await put('google', { enabled: true, label: 'G', auto_create: false, secret: 's', config: { client_id: 'abcdef.apps.googleusercontent.com', hosted_domain: 'pas un domaine', public_url: 'https://ipam.exemple.fr' } })).assertStatus(422)
    ;(await put('google', { enabled: true, label: 'G', auto_create: false, secret: 's', config: { client_id: 'abcdef.apps.googleusercontent.com', hosted_domain: 'Exemple.FR', public_url: 'http://localhost:5173' } })).assertStatus(200)

    // le journal ne contient jamais de secret
    const logs = await db.from('audit_logs').where('entity_type', 'auth_provider')
    assert.isAbove(logs.length, 0)
    for (const l of logs) for (const s of ['svc-secret', 'client-secret']) assert.notInclude(JSON.stringify(l), s)
  })

  test('test de connexion LDAP : étapes et messages, sans créer de compte', async ({ client, assert }) => {
    const admin = await mkAdmin()
    installFakeLdap(dirWith())
    await mkProvider('ldap')
    const post = (body: object) => client.post('/api/admin/auth-providers/ldap/test').loginAs(admin).withCsrfToken().json(body)
    const ok = (await post({ username: 'jdupont' })).body()
    assert.isTrue(ok.ok)
    assert.deepEqual(ok.checks.map((c: any) => c.label), ['Connexion et compte de service', 'DN de base', 'Utilisateur « jdupont »'])
    const missing = (await post({ username: 'personne' })).body()
    assert.isFalse(missing.ok)
    assert.match(missing.checks.at(-1).detail, /introuvable/)
    await AuthProvider.query().where('type', 'ldap').update({ secret_enc: encryption.encrypt('mauvais') })
    const bad = (await post({})).body()
    assert.isFalse(bad.ok)
    assert.match(bad.checks.find((c: any) => !c.ok).detail, /Compte de service refusé/)
    assert.equal(await User.query().where('email', 'j.dupont@exemple.fr').count('* as n').first().then((r) => Number(r!.$extras.n)), 0)
  })
})
