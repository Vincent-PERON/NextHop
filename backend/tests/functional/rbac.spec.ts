import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import router from '@adonisjs/core/services/router'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import CustomField from '#models/custom_field'
import Rack from '#models/rack'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import DeviceType from '#models/device_type'
import Device from '#models/device'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('rbac', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (o: Partial<{ isSuperuser: boolean; isActive: boolean; mustChangeCredentials: boolean }> = {}) =>
    User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser: false, ...o })
  const mkPerm = (o: { types: string[]; actions: string[]; constraints?: unknown; enabled?: boolean }) =>
    ObjectPermission.create({ name: `p${uniq()}`, objectTypes: o.types, actions: o.actions, constraints: o.constraints ?? null, enabled: o.enabled ?? true })
  const via = async (user: User, perm: ObjectPermission) => {
    const g = await Group.create({ name: `g${uniq()}` })
    await g.related('users').attach([user.id])
    await g.related('permissions').attach([perm.id])
    return g
  }
  const mkSite = async (name = 'S') => Site.create({ name, slug: `${name}-${uniq()}`.toLowerCase(), status: 'active' })
  const mkSubnet = async (siteId: number, cidr = '198.51.100.0/24') => {
    const [ip, mask] = cidr.split('/')
    const n = ip.split('.').reduce((a, p) => (a << 8n) | BigInt(p), 0n)
    const size = 1n << BigInt(32 - Number(mask))
    return Subnet.create({ siteId, version: 4, mask: Number(mask), networkStart: n, networkEnd: n + size - 1n } as any)
  }
  const mkDevice = async () => {
    const site = await mkSite()
    const rack = await Rack.create({ name: `R${uniq()}`, siteId: site.id, uHeight: 20 })
    const manufacturer = await Manufacturer.create({ name: `M${uniq()}`, slug: `m-${uniq()}` })
    const role = await DeviceRole.create({ name: `Ro${uniq()}`, slug: `ro-${uniq()}`, color: '2196f3' })
    const type = await DeviceType.create({ manufacturerId: manufacturer.id, model: `T${uniq()}`, slug: `t-${uniq()}`, uHeight: 1, isFullDepth: false })
    return Device.create({ name: `D${uniq()}`, deviceTypeId: type.id, roleId: role.id, siteId: site.id, rackId: rack.id, position: 1, face: 'front', status: 'active' })
  }

  // Lecture seule par défaut : ces routes GET restent ouvertes à un utilisateur sans aucune autorisation
  const READ_ONLY_BY_DEFAULT = new Set([
    '/api/sites', '/api/sites/:id', '/api/site-groups', '/api/site-groups/:id', '/api/subnets', '/api/subnets/:id',
    '/api/ip-addresses', '/api/ip-addresses/:id', '/api/vlans', '/api/vlans/:id', '/api/racks', '/api/racks/:id',
    '/api/rack-roles', '/api/rack-roles/:id', '/api/device-roles', '/api/device-roles/:id', '/api/device-types', '/api/device-types/:id',
    '/api/manufacturers', '/api/manufacturers/:id', '/api/custom-fields/definitions', '/api/racks/:id/elevation', '/api/racks/:id/reservations',
    '/api/devices', '/api/devices/:id', '/api/devices/:id/changelog', '/api/devices/:id/image/:face',
    '/api/pabx-circuits', '/api/pabx-circuits/:id', '/api/fiber-circuits', '/api/fiber-circuits/:id',
    '/api/subnets/:id/free', '/api/subnets/:id/map', '/api/subnets/:id/changelog', '/api/subnets/:id/scans', '/api/scans/:id',
  ])

  test('utilisateur sans autorisation : lecture seule par défaut, 403 sur TOUTE écriture et sur tout le reste', async ({ client, assert }) => {
    const user = await mkUser()
    const allowed = new Set(['GET /api/health', 'POST /api/auth/login', 'GET /api/auth/me', 'POST /api/auth/logout', 'POST /api/auth/credentials', 'GET /api/stats', 'GET /api/search', 'GET /api/tools/mac-vendor',
      // connexion externe : routes publiques par nature (leurs propres contrôles sont testés dans external_auth.spec.ts)
      'GET /api/auth/providers', 'POST /api/auth/ldap/login', 'GET /api/auth/sso/:type/start', 'GET /api/auth/sso/:type/callback', 'POST /api/auth/sso/exchange'])
    const routes: { method: string; pattern: string }[] = []
    for (const domain of Object.values(router.toJSON()))
      for (const r of domain) for (const m of r.methods) if (m !== 'HEAD' && r.pattern.startsWith('/api')) routes.push({ method: m, pattern: r.pattern })
    assert.isAbove(routes.length, 50)

    const failures: string[] = []
    for (const { method, pattern } of routes) {
      if (allowed.has(`${method} ${pattern}`)) continue
      const url = pattern.replace(/:\w+/g, '1')
      const base = (client as any).request(url, method)
      const res = method === 'GET' ? await base.loginAs(user) : await base.loginAs(user).withCsrfToken().json({})
      const open = method === 'GET' && READ_ONLY_BY_DEFAULT.has(pattern)
      if (open ? res.status() === 403 : res.status() !== 403) failures.push(`${method} ${pattern} -> ${res.status()}`)
    }
    assert.deepEqual(failures, [])
  })

  test('lecture seule par défaut : voit sous-réseaux, sites, racks, équipements ; pas l’administration', async ({ client, assert }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const site = await mkSite('Visible')
    const sub = await mkSubnet(site.id)
    ;(await client.get('/api/sites').loginAs(user)).assertStatus(200)
    ;(await client.get(`/api/subnets/${sub.id}`).loginAs(user)).assertStatus(200)
    ;(await client.get('/api/racks').loginAs(user)).assertStatus(200)
    ;(await client.get('/api/devices').loginAs(user)).assertStatus(200)
    ;(await client.get('/api/audit-logs').loginAs(user)).assertStatus(403)

    const me = (await client.get('/api/auth/me').loginAs(user)).body()
    assert.isFalse(me.is_superuser)
    assert.deepEqual(me.permissions.subnet, ['view'])
    assert.deepEqual(me.permissions.rack, ['view'])
    assert.deepEqual(me.permissions.device, ['view'])

    const stats = (await client.get('/api/stats').loginAs(user)).body()
    assert.equal(stats.counts.subnets, 1)
    assert.isNumber(stats.counts.devices) // désormais présent (lecture par défaut), quel que soit le nombre existant
    assert.lengthOf((await client.get('/api/search').qs({ q: 'Visible' }).loginAs(user)).body().sites, 1)
  })

  test('autorisation via un groupe : lecture seule, puis ajouter, puis modifier des adresses IP', async ({ client, assert }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const sub = await mkSubnet((await mkSite()).id)
    const perm = await mkPerm({ types: ['ip_address'], actions: ['add'] })
    await via(user, perm)
    const body = { subnet_id: sub.id, ip: '198.51.100.10', state: 'active' }

    // racks : lecture seule (aucune autorisation d'écriture)
    ;(await client.post('/api/racks').loginAs(user).withCsrfToken().json({ name: 'R', site_id: 1 })).assertStatus(403)
    const created = await client.post('/api/ip-addresses').loginAs(user).withCsrfToken().json(body)
    created.assertStatus(201)
    // « ajouter » n'est pas « modifier » ni « supprimer »
    assert.equal((await client.put(`/api/ip-addresses/${created.body().id}`).loginAs(user).withCsrfToken().json({ ...body, hostname: 'x' })).status(), 403)
    assert.equal((await client.delete(`/api/ip-addresses/${created.body().id}`).loginAs(user).withCsrfToken()).status(), 403)

    perm.merge({ actions: ['add', 'change', 'delete'] })
    await perm.save()
    ;(await client.put(`/api/ip-addresses/${created.body().id}`).loginAs(user).withCsrfToken().json({ ...body, hostname: 'x' })).assertStatus(200)
    ;(await client.delete(`/api/ip-addresses/${created.body().id}`).loginAs(user).withCsrfToken()).assertStatus(204)
    assert.deepEqual((await client.get('/api/auth/me').loginAs(user)).body().permissions.ip_address, ['view', 'add', 'change', 'delete'])
  })

  test('types non attribuables : une autorisation ne donne jamais d\'écriture sur VLAN, sites, catalogue (même déjà enregistrée)', async ({ client }) => {
    const user = await mkUser()
    // enregistrée directement en base, comme une ancienne autorisation
    const perm = await mkPerm({ types: ['vlan', 'site', 'manufacturer', 'custom_field'], actions: ['add', 'change', 'delete'] })
    await user.related('permissions').attach([perm.id])
    ;(await client.post('/api/vlans').loginAs(user).withCsrfToken().json({ vid: 3000, name: 'x' })).assertStatus(403)
    ;(await client.post('/api/sites').loginAs(user).withCsrfToken().json({ name: 'S', status: 'active' })).assertStatus(403)
    ;(await client.post('/api/manufacturers').loginAs(user).withCsrfToken().json({ name: 'M' })).assertStatus(403)
    ;(await client.get('/api/custom-fields').loginAs(user)).assertStatus(403)
  })

  test('autorisation directe sur l\'utilisateur, et autorisation désactivée sans effet', async ({ client }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const sub = await mkSubnet((await mkSite()).id)
    const perm = await mkPerm({ types: ['ip_address'], actions: ['add'], enabled: false })
    await user.related('permissions').attach([perm.id])
    const body = { subnet_id: sub.id, ip: '198.51.100.20', state: 'active' }
    ;(await client.post('/api/ip-addresses').loginAs(user).withCsrfToken().json(body)).assertStatus(403)
    perm.enabled = true
    await perm.save()
    ;(await client.post('/api/ip-addresses').loginAs(user).withCsrfToken().json(body)).assertStatus(201)
  })

  test('contraintes : écriture limitée au périmètre (403 hors périmètre), lecture inchangée', async ({ client, assert }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const a = await mkSite('A')
    const b = await mkSite('B')
    const sa = await mkSubnet(a.id, '198.51.100.0/24')
    const sb = await mkSubnet(b.id, '198.51.101.0/24')
    const perm = await mkPerm({ types: ['subnet'], actions: ['change', 'delete'], constraints: { site_id: a.id } })
    await via(user, perm)

    // lecture : tout est visible (lecture seule par défaut)
    assert.lengthOf((await client.get('/api/subnets').loginAs(user)).body().data, 2)
    ;(await client.get(`/api/subnets/${sb.id}`).loginAs(user)).assertStatus(200)
    // écriture : uniquement sur le site A
    ;(await client.put(`/api/subnets/${sa.id}`).loginAs(user).withCsrfToken().json({ name: 'ok' })).assertStatus(200)
    ;(await client.put(`/api/subnets/${sb.id}`).loginAs(user).withCsrfToken().json({ name: 'non' })).assertStatus(403)
    ;(await client.delete(`/api/subnets/${sb.id}`).loginAs(user).withCsrfToken()).assertStatus(403)
    ;(await client.delete(`/api/subnets/${sa.id}`).loginAs(user).withCsrfToken()).assertStatus(204)
    // « add » n'a pas été accordé (seulement change/delete) : la création reste refusée
    ;(await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: a.id, cidr: '198.51.103.0/24' })).assertStatus(403)
  })

  test('sous-réseaux : la création est désormais attribuable comme les autres actions', async ({ client, assert }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const site = await mkSite()
    await via(user, await mkPerm({ types: ['subnet'], actions: ['add'] }))
    const res = await client.post('/api/subnets').loginAs(user).withCsrfToken().json({ site_id: site.id, cidr: '198.51.104.0/24' })
    res.assertStatus(201)
    assert.equal(res.body().cidr, '198.51.104.0/24')
  })

  test('équipements : la suppression est désormais attribuable comme l’ajout et la modification', async ({ client, assert }) => {
    const user = await mkUser()
    const device = await mkDevice()
    ;(await client.delete(`/api/devices/${device.id}`).loginAs(user).withCsrfToken()).assertStatus(403)
    await via(user, await mkPerm({ types: ['device'], actions: ['delete'] }))
    ;(await client.delete(`/api/devices/${device.id}`).loginAs(user).withCsrfToken()).assertStatus(204)
    assert.isNull(await Device.find(device.id))
  })

  test('contraintes sur les adresses IP : impossible de déplacer une adresse hors du périmètre', async ({ client }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const site = await mkSite()
    const s1 = await mkSubnet(site.id, '198.51.100.0/24')
    const s2 = await mkSubnet(site.id, '198.51.101.0/24')
    await user.related('permissions').attach([(await mkPerm({ types: ['ip_address'], actions: ['add', 'change'], constraints: { subnet_id: s1.id } })).id])
    const ip = (await client.post('/api/ip-addresses').loginAs(user).withCsrfToken().json({ subnet_id: s1.id, ip: '198.51.100.5', state: 'active' }))
    ip.assertStatus(201)
    ;(await client.post('/api/ip-addresses').loginAs(user).withCsrfToken().json({ subnet_id: s2.id, ip: '198.51.101.5', state: 'active' })).assertStatus(403)
    ;(await client.put(`/api/ip-addresses/${ip.body().id}`).loginAs(user).withCsrfToken().json({ subnet_id: s2.id, ip: '198.51.101.6', state: 'active' })).assertStatus(403)
  })

  test('contraintes multiples : OU entre ensembles ; un ensemble vide lève la restriction', async ({ client, assert }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const [a, b, c] = [await mkSite('A'), await mkSite('B'), await mkSite('C')]
    const subs = [await mkSubnet(a.id, '198.51.100.0/24'), await mkSubnet(b.id, '198.51.101.0/24'), await mkSubnet(c.id, '198.51.102.0/24')]
    const perm = await mkPerm({ types: ['subnet'], actions: ['change'], constraints: [{ site_id: a.id }, { site_id: c.id }] })
    await user.related('permissions').attach([perm.id])
    const put = async (i: number) => (await client.put(`/api/subnets/${subs[i].id}`).loginAs(user).withCsrfToken().json({ name: 'x' })).status()
    assert.deepEqual([await put(0), await put(1), await put(2)], [200, 403, 200])
    perm.constraints = [{ site_id: a.id }, {}]
    await perm.save()
    assert.equal(await put(1), 200) // ensemble vide : restriction levée
  })

  test('les contraintes malformées en base n\'ouvrent aucun accès (fail-closed)', async ({ client }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const s = await mkSubnet((await mkSite()).id)
    const perm = await mkPerm({ types: ['subnet'], actions: ['change'], constraints: { colonne_inconnue: 1 } })
    await user.related('permissions').attach([perm.id])
    ;(await client.put(`/api/subnets/${s.id}`).loginAs(user).withCsrfToken().json({ name: 'x' })).assertStatus(403)
  })

  test('actions supplémentaires : découper et scanner sont des droits distincts', async ({ client }) => {
    const user = await mkUser()
    await Subnet.query().delete()
    const s = await mkSubnet((await mkSite()).id)
    const perm = await mkPerm({ types: ['subnet'], actions: ['change', 'delete'] })
    await user.related('permissions').attach([perm.id])
    ;(await client.post(`/api/subnets/${s.id}/split`).loginAs(user).withCsrfToken().json({ mask: 25 })).assertStatus(403)
    ;(await client.post(`/api/subnets/${s.id}/scans`).loginAs(user).withCsrfToken().json({ type: 'status' })).assertStatus(403)
    perm.merge({ actions: ['split'] })
    await perm.save()
    ;(await client.post(`/api/subnets/${s.id}/split`).loginAs(user).withCsrfToken().json({ mask: 25 })).assertStatus(200)
  })

  test('administration : toutes les autorisations attribuables ne donnent jamais accès aux routes réservées aux super-utilisateurs', async ({ client }) => {
    const user = await mkUser()
    const perm = await mkPerm({ types: ['subnet', 'ip_address', 'rack', 'rack_reservation', 'device'], actions: ['add', 'change', 'delete', 'scan', 'split'] })
    await user.related('permissions').attach([perm.id])
    for (const url of ['/api/users', '/api/groups', '/api/object-permissions', '/api/admin/smtp', '/api/admin/object-types', '/api/audit-logs', '/api/custom-fields']) {
      ;(await client.get(url).loginAs(user)).assertStatus(403)
    }
    ;(await client.post('/api/object-permissions').loginAs(user).withCsrfToken().json({ name: 'x', object_types: ['ip_address'], actions: ['add'] })).assertStatus(403)
  })

  test('journal d\'audit : super-utilisateurs seulement', async ({ client }) => {
    const admin = await mkUser({ isSuperuser: true })
    ;(await client.get('/api/audit-logs').loginAs(admin)).assertStatus(200)
  })

  test('compte désactivé : connexion refusée avec le message générique, session existante invalidée', async ({ client, assert }) => {
    const user = await mkUser({ isSuperuser: true })
    ;(await client.get('/api/auth/me').loginAs(user)).assertStatus(200)
    user.isActive = false
    await user.save()
    ;(await client.get('/api/auth/me').loginAs(user)).assertStatus(401)
    const login = await client.post('/api/auth/login').withCsrfToken().json({ email: user.email, password: PASSWORD })
    login.assertStatus(400)
    assert.equal(login.body().message, 'Identifiants invalides.')
  })

  test('gestion des utilisateurs : création, mot de passe confirmé, changement forcé, doublon, garde-fous', async ({ client, assert }) => {
    const admin = await mkUser({ isSuperuser: true })
    const g = await Group.create({ name: `g${uniq()}` })
    const post = (b: object) => client.post('/api/users').loginAs(admin).withCsrfToken().json(b)
    const email = `n${uniq()}@exemple.fr`

    ;(await post({ email, password: 'Un-autre-mot-de-passe-1', password_confirmation: 'different' })).assertStatus(422)
    ;(await post({ email, password: 'court', password_confirmation: 'court' })).assertStatus(422)
    ;(await post({ email, password: 'password', password_confirmation: 'password' })).assertStatus(422)
    const ok = await post({ email: email.toUpperCase(), password: 'Un-autre-mot-de-passe-1', password_confirmation: 'Un-autre-mot-de-passe-1', first_name: 'Ada', group_ids: [g.id] })
    ok.assertStatus(201)
    const body = ok.body()
    assert.equal(body.email, email) // normalisé en minuscules
    assert.isTrue(body.must_change_credentials)
    assert.isFalse(body.is_superuser)
    assert.deepEqual(body.group_ids, [g.id])
    assert.notProperty(body, 'password')
    ;(await post({ email, password: 'Un-autre-mot-de-passe-1', password_confirmation: 'Un-autre-mot-de-passe-1' })).assertStatus(409)
    ;(await post({ email: `x${uniq()}@exemple.fr`, password: 'Un-autre-mot-de-passe-1', password_confirmation: 'Un-autre-mot-de-passe-1', group_ids: [999999] })).assertStatus(422)

    // le nouvel utilisateur peut se connecter mais reste bloqué tant qu'il n'a pas changé son mot de passe (sans devoir changer d'e-mail)
    const created = await User.findOrFail(body.id)
    const me = (await client.get('/api/auth/me').loginAs(created)).body()
    assert.isTrue(me.must_change_credentials)
    assert.isFalse(me.must_change_email)
    ;(await client.get('/api/sites').loginAs(created)).assertStatus(403)
    // Changement forcé (première connexion) : le mot de passe actuel n'est pas exigé, l'utilisateur vient de le
    // prouver en se connectant (voir AuthController.changeCredentials) — évite les erreurs de saisie constatées
    // en production après une réinitialisation par un administrateur.
    const change = await client.post('/api/auth/credentials').loginAs(created).withCsrfToken().json({ new_password: 'Encore-un-autre-mdp-2' })
    change.assertStatus(200)
    assert.isFalse(change.body().must_change_credentials)

    // garde-fous : ni suppression, ni désactivation, ni rétrogradation de soi-même
    ;(await client.delete(`/api/users/${admin.id}`).loginAs(admin).withCsrfToken()).assertStatus(409)
    const self = (o: object) => client.put(`/api/users/${admin.id}`).loginAs(admin).withCsrfToken().json({ email: admin.email, ...o })
    ;(await self({ is_active: false })).assertStatus(422)
    ;(await self({ is_superuser: false })).assertStatus(422)
    ;(await client.delete(`/api/users/${body.id}`).loginAs(admin).withCsrfToken()).assertStatus(204)
  })

  test('utilisateurs : le mot de passe administrateur force un nouveau changement, jamais renvoyé ni journalisé', async ({ client, assert }) => {
    const admin = await mkUser({ isSuperuser: true })
    const target = await mkUser()
    const res = await client
      .put(`/api/users/${target.id}`)
      .loginAs(admin)
      .withCsrfToken()
      .json({ email: target.email, password: 'Mot-de-passe-secret-42', password_confirmation: 'Mot-de-passe-secret-42' })
    res.assertStatus(200)
    assert.isTrue(res.body().must_change_credentials)
    const log = await db.from('audit_logs').where('entity_type', 'user').where('entity_id', target.id).orderBy('id', 'desc').first()
    assert.notInclude(JSON.stringify(log), 'Mot-de-passe-secret-42')
    assert.include(JSON.stringify(log.changes), 'password_changed')

    // Le compte visé se connecte avec le mot de passe fixé par l'administrateur, puis peut le remplacer sans
    // avoir à le ressaisir comme « mot de passe actuel » : il vient de le prouver en se connectant à l'instant
    // (reproduit le cas signalé en production : confusion entre les deux champs sur cet écran forcé).
    await target.refresh()
    const login = await client.post('/api/auth/login').withCsrfToken().json({ email: target.email, password: 'Mot-de-passe-secret-42' })
    login.assertStatus(200)
    const change = await client.post('/api/auth/credentials').loginAs(target).withCsrfToken().json({ new_password: 'Un-nouveau-mdp-personnel-1' })
    change.assertStatus(200)
    assert.isFalse(change.body().must_change_credentials)
  })

  test('changement volontaire des identifiants (Mon compte) : le mot de passe actuel reste exigé et vérifié', async ({ client, assert }) => {
    const user = await mkUser() // must_change_credentials = false par défaut
    ;(await client.post('/api/auth/credentials').loginAs(user).withCsrfToken().json({ new_password: 'Un-nouveau-mdp-1' })).assertStatus(422)
    const wrong = await client.post('/api/auth/credentials').loginAs(user).withCsrfToken().json({ current_password: 'un-mauvais-mot-de-passe', new_password: 'Un-nouveau-mdp-1' })
    wrong.assertStatus(400)
    const ok = await client.post('/api/auth/credentials').loginAs(user).withCsrfToken().json({ current_password: PASSWORD, new_password: 'Un-nouveau-mdp-1' })
    ok.assertStatus(200)
    assert.isFalse(ok.body().must_change_credentials)
  })

  test('groupes et autorisations : CRUD, référentiel, validation des types/actions/contraintes', async ({ client, assert }) => {
    const admin = await mkUser({ isSuperuser: true })
    const post = (b: object) => client.post('/api/object-permissions').loginAs(admin).withCsrfToken().json(b)

    const types = (await client.get('/api/admin/object-types').loginAs(admin)).body()
    assert.isTrue(types.types.some((t: any) => t.key === 'subnet' && t.actions.includes('scan')))
    assert.isFalse(types.types.some((t: any) => ['user', 'group', 'object_permission', 'vlan', 'site', 'custom_field'].includes(t.key)))
    assert.deepEqual(types.types.find((t: any) => t.key === 'subnet').actions, ['add', 'change', 'delete', 'scan', 'split'])
    assert.isTrue(types.baseline.some((t: any) => t.key === 'site'))

    ;(await post({ name: 'x', object_types: ['inconnu'], actions: ['add'] })).assertStatus(422)
    ;(await post({ name: 'x', object_types: ['vlan'], actions: ['change'] })).assertStatus(422) // type non attribuable
    ;(await post({ name: 'x', object_types: ['ip_address'], actions: ['scan'] })).assertStatus(422) // « scan » ne s'applique pas aux adresses
    ;(await post({ name: 'x', object_types: ['ip_address'], actions: ['view'] })).assertStatus(422) // la lecture est déjà accordée à tous
    ;(await post({ name: 'x', object_types: ['ip_address'], actions: ['add'], constraints: { colonne: 1 } })).assertStatus(422)
    ;(await post({ name: 'x', object_types: ['ip_address'], actions: ['add'], constraints: [] })).assertStatus(422)
    ;(await post({ name: 'x', object_types: [], actions: ['add'] })).assertStatus(422)

    const grp = (await client.post('/api/groups').loginAs(admin).withCsrfToken().json({ name: `g${uniq()}` })).body()
    const user = await mkUser()
    const name = `perm${uniq()}`
    const created = await post({ name, object_types: ['ip_address', 'ip_address'], actions: ['add', 'add'], constraints: { state: 'active' }, group_ids: [grp.id], user_ids: [user.id] })
    created.assertStatus(201)
    assert.deepEqual(created.body().object_types, ['ip_address'])
    assert.deepEqual(created.body().constraints, { state: 'active' })
    assert.deepEqual(created.body().group_ids, [grp.id])
    ;(await post({ name, object_types: ['ip_address'], actions: ['add'] })).assertStatus(409)

    // groupe : membres et autorisations ; suppression refusée tant qu'il a des membres
    ;(await client.put(`/api/groups/${grp.id}`).loginAs(admin).withCsrfToken().json({ name: 'Renommé', user_ids: [user.id], permission_ids: [created.body().id] })).assertStatus(200)
    ;(await client.delete(`/api/groups/${grp.id}`).loginAs(admin).withCsrfToken()).assertStatus(409)
    ;(await client.put(`/api/groups/${grp.id}`).loginAs(admin).withCsrfToken().json({ name: 'Renommé', user_ids: [] })).assertStatus(200)
    ;(await client.delete(`/api/groups/${grp.id}`).loginAs(admin).withCsrfToken()).assertStatus(204)
    ;(await client.delete(`/api/object-permissions/${created.body().id}`).loginAs(admin).withCsrfToken()).assertStatus(204)
  })

  test('champs personnalisés : définition, validation des valeurs, obligatoire, historique, suppression', async ({ client, assert }) => {
    const admin = await mkUser({ isSuperuser: true })
    await CustomField.query().delete()
    await Subnet.query().delete()
    const site = await mkSite()
    const sub = (await client.post('/api/subnets').loginAs(admin).withCsrfToken().json({ site_id: site.id, cidr: '203.0.113.0/24' })).body()
    const def = (b: object) => client.post('/api/custom-fields').loginAs(admin).withCsrfToken().json(b)

    ;(await def({ label: 'x', type: 'xml' })).assertStatus(422)
    ;(await def({ label: 'Choix', type: 'select' })).assertStatus(422) // options requises
    ;(await def({ label: 'Choix', type: 'select', options: ['a', 'a'] })).assertStatus(422)
    // le nom technique est généré à partir du libellé ; celui envoyé par un client est ignoré
    const rack = (await def({ name: 'impose', label: 'Baie ref', type: 'text', required: true })).body()
    assert.equal(rack.name, 'baie_ref')
    const env = (await def({ label: 'Environnement', type: 'select', options: ['prod', 'dev'], position: 1 })).body()
    await def({ label: 'Nb ports', type: 'integer', position: 2 })
    await def({ label: 'Supervisé', type: 'boolean', position: 3 })
    await def({ label: 'Expire le', type: 'date', position: 4 })
    // libellés voisins : noms toujours uniques, valides même pour des libellés sans lettre ou accentués
    assert.equal((await def({ label: 'Baie ref', type: 'text' })).body().name, 'baie_ref_2')
    assert.equal((await def({ label: '12 ports', type: 'text' })).body().name, 'champ_12_ports')
    assert.equal((await def({ label: '???', type: 'text' })).body().name, 'champ')
    assert.equal((await def({ label: 'É'.repeat(80), type: 'text' })).body().name, 'e'.repeat(34))
    await CustomField.query().whereIn('label', ['Baie ref']).where('name', 'baie_ref_2').delete()
    await CustomField.query().whereIn('label', ['12 ports', '???']).delete()
    await CustomField.query().where('label', 'É'.repeat(80)).delete()

    const ip = (extra: object, method: 'post' | 'put' = 'post', id = '') =>
      (client as any)[method](`/api/ip-addresses${id ? '/' + id : ''}`).loginAs(admin).withCsrfToken().json({ subnet_id: sub.id, ip: '203.0.113.10', state: 'active', ...extra })

    ;(await ip({})).assertStatus(422) // baie_ref obligatoire
    ;(await ip({ custom_fields: { baie_ref: 'A1', inconnu: 'x' } })).assertStatus(422)
    ;(await ip({ custom_fields: { baie_ref: 'A1', environnement: 'test' } })).assertStatus(422)
    ;(await ip({ custom_fields: { baie_ref: 'A1', nb_ports: 'douze' } })).assertStatus(422)
    ;(await ip({ custom_fields: { baie_ref: 'A1', expire_le: '2026-02-30' } })).assertStatus(422)
    ;(await ip({ custom_fields: { baie_ref: 'A'.repeat(256) } })).assertStatus(422)

    const created = await ip({ custom_fields: { baie_ref: '  A1  ', environnement: 'prod', nb_ports: '24', supervise: true, expire_le: '2027-01-31' } })
    created.assertStatus(201)
    assert.deepEqual(created.body().custom_fields, { baie_ref: 'A1', environnement: 'prod', nb_ports: 24, supervise: true, expire_le: '2027-01-31' })

    // modification : remplace les valeurs ; un booléen décoché disparaît ; historique champ par champ
    const upd = await ip({ custom_fields: { baie_ref: 'B2', environnement: 'prod', supervise: false } }, 'put', created.body().id)
    upd.assertStatus(200)
    assert.deepEqual(upd.body().custom_fields, { baie_ref: 'B2', environnement: 'prod' })
    // sans le champ `custom_fields` : valeurs inchangées
    const keep = await ip({ hostname: 'srv1' }, 'put', created.body().id)
    assert.deepEqual(keep.body().custom_fields, { baie_ref: 'B2', environnement: 'prod' })

    const log = (await client.get(`/api/subnets/${sub.id}/changelog`).loginAs(admin)).body().data
    const diff = log.find((r: any) => r.action === 'update' && r.changes.diff?.cf_baie_ref).changes.diff
    assert.deepEqual(diff.cf_baie_ref, ['A1', 'B2'])
    assert.deepEqual(diff.cf_nb_ports, [24, null])

    // définitions pour les utilisateurs de l'IPAM : droit « consulter une adresse IP » suffit ; pas d'écriture
    const reader = await mkUser() // sans aucune autorisation : la lecture des adresses IP suffit
    const defs = await client.get('/api/custom-fields/definitions').loginAs(reader)
    defs.assertStatus(200)
    assert.deepEqual(defs.body().map((d: any) => d.name), ['baie_ref', 'environnement', 'nb_ports', 'supervise', 'expire_le'])
    ;(await client.get('/api/custom-fields').loginAs(reader)).assertStatus(403)

    // le type et le nom sont définitifs ; le libellé et les options se modifient
    const patched = await client.put(`/api/custom-fields/${env.id}`).loginAs(admin).withCsrfToken().json({ name: 'autre', type: 'text', label: 'Env.', options: ['prod', 'dev', 'qa'] })
    patched.assertStatus(200)
    assert.equal(patched.body().name, 'environnement')
    assert.equal(patched.body().type, 'select')
    assert.deepEqual(patched.body().options, ['prod', 'dev', 'qa'])

    // suppression : les valeurs orphelines sont retirées des adresses
    ;(await client.delete(`/api/custom-fields/${rack.id}`).loginAs(admin).withCsrfToken()).assertStatus(204)
    const row = await IpAddress.findOrFail(created.body().id)
    assert.deepEqual(row.customFields, { environnement: 'prod' })
  })

  test('champs personnalisés : gestion réservée aux super-utilisateurs', async ({ client }) => {
    const user = await mkUser()
    await user.related('permissions').attach([(await mkPerm({ types: ['custom_field'], actions: ['view', 'add', 'change', 'delete'] })).id])
    ;(await client.get('/api/custom-fields').loginAs(user)).assertStatus(403)
    ;(await client.post('/api/custom-fields').loginAs(user).withCsrfToken().json({ label: 'C', type: 'text' })).assertStatus(403)
    const admin = await mkUser({ isSuperuser: true })
    ;(await client.post('/api/custom-fields').loginAs(admin).withCsrfToken().json({ label: `C${uniq()}`, type: 'text' })).assertStatus(201)
  })
})
