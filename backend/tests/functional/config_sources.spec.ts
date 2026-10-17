import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import encryption from '@adonisjs/core/services/encryption'
import db from '@adonisjs/lucid/services/db'
import limiter from '@adonisjs/limiter/services/main'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import DeviceType from '#models/device_type'
import Device from '#models/device'
import DeviceConfigSource from '#models/device_config_source'
import ModuleSetting from '#models/module_setting'
import { setModuleLicenseCheck } from '#services/modules'
import { setConfigTransports } from '#services/config_audit/collector'

const PASSWORD = 'Un-mot-de-passe-solide-1'
const SECRET = 'Mot-de-passe-lecture-seule-9'
const FP = 'SHA256:' + 'B'.repeat(43)
const CISCO = ['hostname CORE-1', 'interface Vlan120', ' ip address 10.10.120.1 255.255.255.0', '!', 'interface GigabitEthernet1/0/24', ' switchport mode trunk', ' switchport trunk allowed vlan 10,20', '!', 'end'].join('\n')

test.group('exploitation — sources de configuration (collecte)', (group) => {
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    setModuleLicenseCheck(async (key) => key === 'exploitation')
    await db.from('module_settings').where('id', 1).delete()
    const row = new ModuleSetting()
    row.id = 1
    row.exploitationEnabled = true
    await row.save()
    await limiter.clear()
    setConfigTransports({ resolve: async (h) => (h === 'hostile' ? Promise.reject(new Error('non résolu')) : '10.0.0.5'), probeSsh: async () => FP, probeTls: async () => FP, runSsh: async () => CISCO })
    return async () => {
      setConfigTransports(null)
      setModuleLicenseCheck(null)
      await rollback()
    }
  })
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (isSuperuser = false) => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser })
  async function mkDevice() {
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    const m = await Manufacturer.create({ name: `M${uniq()}`, slug: `m-${uniq()}` })
    const role = await DeviceRole.create({ name: `R${uniq()}`, slug: `r-${uniq()}`, color: '2196f3' })
    const type = await DeviceType.create({ manufacturerId: m.id, model: `T${uniq()}`, slug: `t-${uniq()}`, uHeight: 1, isFullDepth: false })
    return Device.create({ name: 'SW-CORE-01', deviceTypeId: type.id, roleId: role.id, siteId: site.id, status: 'active' })
  }
  const body = (deviceId: number, over: Record<string, unknown> = {}) => ({
    device_id: deviceId, driver: 'cisco_ios', host: '10.0.0.5', port: 22, username: 'nexthop-ro', auth_type: 'password', secret: SECRET, ...over,
  })
  const post = (client: any, user: User, path: string, payload: object = {}) => client.post(`/api/admin/config-sources${path}`).json(payload).loginAs(user).withCsrfToken()

  test('réservé aux super-utilisateurs, même avec tous les droits sur les changements', async ({ client }) => {
    const device = await mkDevice()
    const user = await mkUser()
    const g = await Group.create({ name: `g${uniq()}` })
    const p = await ObjectPermission.create({ name: `p${uniq()}`, objectTypes: ['network_change', 'network_incident'], actions: ['view', 'add', 'change'], constraints: null, enabled: true })
    await g.related('users').attach([user.id])
    await g.related('permissions').attach([p.id])
    ;(await client.get('/api/admin/config-sources').loginAs(user)).assertStatus(403)
    ;(await client.get('/api/admin/config-sources/drivers').loginAs(user)).assertStatus(403)
    ;(await post(client, user, '', body(device.id))).assertStatus(403)
    ;(await post(client, user, '/1/run')).assertStatus(403)
    ;(await post(client, user, '/1/trust', { fingerprint: FP })).assertStatus(403)
  })

  test('module désactivé : refusé même pour un super-utilisateur', async ({ client }) => {
    const admin = await mkUser(true)
    await db.from('module_settings').where('id', 1).update({ exploitation_enabled: false })
    ;(await client.get('/api/admin/config-sources').loginAs(admin)).assertStatus(403)
  })

  test('création : le secret est CHIFFRÉ, jamais renvoyé ni écrit dans l\'audit', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const device = await mkDevice()
    const res = await post(client, admin, '', body(device.id))
    res.assertStatus(201)
    const out = res.body()
    assert.isTrue(out.has_secret)
    assert.isFalse(out.trusted)
    assert.notInclude(JSON.stringify(out), SECRET)
    for (const k of ['secret', 'secret_enc', 'secretEnc', 'last_model']) assert.notProperty(out, k)

    const stored = await db.from('device_config_sources').where('id', out.id).first()
    assert.notInclude(stored.secret_enc, SECRET)
    assert.equal(encryption.decrypt(stored.secret_enc), SECRET)

    const list = (await client.get('/api/admin/config-sources').loginAs(admin)).body()
    assert.notInclude(JSON.stringify(list), SECRET)
    const logs = await db.from('audit_logs').where('entity_type', 'device_config_source')
    assert.notInclude(JSON.stringify(logs), SECRET)
  })

  test('validations : secret obligatoire, équipement inconnu ou déjà configuré, pilote / authentification incohérents', async ({ client }) => {
    const admin = await mkUser(true)
    const device = await mkDevice()
    ;(await post(client, admin, '', body(device.id, { secret: undefined }))).assertStatus(422)
    ;(await post(client, admin, '', body(999999))).assertStatus(422)
    ;(await post(client, admin, '', body(device.id, { driver: 'inconnu' }))).assertStatus(422)
    ;(await post(client, admin, '', body(device.id, { auth_type: 'token' }))).assertStatus(422) // cisco n'accepte pas de jeton
    ;(await post(client, admin, '', body(device.id, { username: '' }))).assertStatus(422) // SSH sans identifiant
    ;(await post(client, admin, '', body(device.id, { port: 70000 }))).assertStatus(422)
    ;(await post(client, admin, '', body(device.id, { interval_minutes: 1 }))).assertStatus(422)
    ;(await post(client, admin, '', body(device.id, { vdom: 'root' }))).assertStatus(422) // VDOM : FortiGate seulement
    ;(await post(client, admin, '', body(device.id))).assertStatus(201)
    ;(await post(client, admin, '', body(device.id))).assertStatus(422) // une seule source par équipement
  })

  test('cibles interdites : boucle locale, lien local (métadonnées cloud), multidiffusion, adresse malformée', async ({ client }) => {
    const admin = await mkUser(true)
    setConfigTransports(null) // vraie résolution : le contrôle d'adresse est celui de l'application
    for (const host of ['127.0.0.1', '169.254.169.254', '0.0.0.0', '224.0.0.1', 'localhost', 'http://10.0.0.5', '10.0.0.5/ssh', 'a b', '10.0.0.5:22']) {
      const device = await mkDevice()
      ;(await post(client, admin, '', body(device.id, { host }))).assertStatus(422)
    }
    const device = await mkDevice()
    ;(await post(client, admin, '', body(device.id, { host: '192.168.10.5' }))).assertStatus(201) // un réseau privé reste permis
  })

  test('modification : le secret est conservé s\'il n\'est pas renvoyé ; changer de cible efface empreinte et référence', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const device = await mkDevice()
    const id = (await post(client, admin, '', body(device.id))).body().id
    ;(await post(client, admin, `/${id}/trust`, { fingerprint: FP })).assertStatus(200)
    await db.from('device_config_sources').where('id', id).update({ last_model: JSON.stringify({ schema: 1, l3Vlans: {}, trunks: {}, rules: {} }), last_status: 'ok' })
    const put = (payload: object) => client.put(`/api/admin/config-sources/${id}`).json(payload).loginAs(admin).withCsrfToken()

    const keep = await put({ driver: 'cisco_ios', host: '10.0.0.5', port: 22, username: 'autre', auth_type: 'password', interval_minutes: 30 })
    keep.assertStatus(200)
    assert.equal(encryption.decrypt((await db.from('device_config_sources').where('id', id).first()).secret_enc), SECRET)
    assert.isTrue(keep.body().trusted, 'même cible : l\'empreinte reste approuvée')
    assert.isTrue(keep.body().has_baseline)

    const moved = await put({ driver: 'cisco_ios', host: '10.0.0.99', port: 22, username: 'autre', auth_type: 'password' })
    moved.assertStatus(200)
    assert.isFalse(moved.body().trusted, 'autre adresse : l\'empreinte doit être réapprouvée')
    assert.isFalse(moved.body().has_baseline)
    assert.equal(moved.body().last_status, 'never')
  })

  test('empreinte : lue sans identifiants, approuvée seulement si elle est identique à celle vue', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const device = await mkDevice()
    const id = (await post(client, admin, '', body(device.id))).body().id
    const probe = await post(client, admin, `/${id}/probe`)
    probe.assertStatus(200)
    assert.equal(probe.body().fingerprint, FP)
    assert.isFalse(probe.body().matches)

    ;(await post(client, admin, `/${id}/trust`, { fingerprint: 'SHA256:' + 'C'.repeat(43) })).assertStatus(409) // substituée
    ;(await post(client, admin, `/${id}/trust`, { fingerprint: 'pas-une-empreinte' })).assertStatus(422)
    const ok = await post(client, admin, `/${id}/trust`, { fingerprint: FP })
    ok.assertStatus(200)
    assert.isTrue(ok.body().trusted)
    assert.equal(ok.body().host_fingerprint, FP)
  })

  test('aperçu et collecte exigent une empreinte approuvée ; l\'aperçu ne crée ni référence ni changement', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const device = await mkDevice()
    const id = (await post(client, admin, '', body(device.id))).body().id

    ;(await post(client, admin, `/${id}/run`)).assertStatus(422)
    ;(await post(client, admin, `/${id}/trust`, { fingerprint: FP })).assertStatus(200)

    const prev = await post(client, admin, `/${id}/preview`)
    prev.assertStatus(200)
    assert.isTrue(prev.body().complete)
    assert.equal(prev.body().counts.l3Vlans, 1)
    assert.equal(prev.body().counts.trunks, 1)
    assert.deepEqual(prev.body().l3Vlans[0].addresses, ['10.10.120.1/24'])
    assert.isFalse(prev.body().hasBaseline)
    assert.isNull((await DeviceConfigSource.findOrFail(id)).lastModel, 'l\'aperçu n\'enregistre rien')

    const run = await post(client, admin, `/${id}/run`)
    run.assertStatus(200)
    assert.isTrue(run.body().result.baseline)
    assert.equal(run.body().source.last_status, 'ok')
    assert.isTrue(run.body().source.has_baseline)
  })

  test('suppression d\'un équipement : sa source disparaît avec lui', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const device = await mkDevice()
    const id = (await post(client, admin, '', body(device.id))).body().id
    await device.delete()
    assert.isNull(await DeviceConfigSource.find(id))
    ;(await client.delete(`/api/admin/config-sources/${id}`).loginAs(admin).withCsrfToken()).assertStatus(404)
  })

  test('registre : les changements automatiques se filtrent et se qualifient', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const device = await mkDevice()
    const NetworkChange = (await import('#models/network_change')).default
    const auto = await NetworkChange.create({ title: 'VLAN 140 : interface de niveau 3 ajoutée', type: 'vlan', reason: 'planned', status: 'done', source: 'auto', needsReview: true, rollbackPlan: 'Rétablir', siteId: device.siteId })
    await NetworkChange.create({ title: 'Déclaré à la main', type: 'route', reason: 'planned', status: 'done', source: 'manual', rollbackPlan: 'Rétablir' })

    const ids = async (qs: string) => (await client.get(`/api/network-changes?${qs}`).loginAs(admin)).body().data.map((c: any) => c.id)
    assert.deepEqual(await ids('source=auto'), [auto.id])
    assert.deepEqual(await ids('needs_review=1'), [auto.id])
    const shown = (await client.get(`/api/network-changes/${auto.id}`).loginAs(admin)).body()
    assert.equal(shown.source, 'auto')
    assert.isTrue(shown.needs_review)
    assert.isNull(shown.author)

    const reviewed = await client.post(`/api/network-changes/${auto.id}/review`).json({}).loginAs(admin).withCsrfToken()
    reviewed.assertStatus(200)
    assert.isFalse(reviewed.body().needs_review)
    assert.deepEqual(await ids('needs_review=1'), [])
    const manual = (await client.get('/api/network-changes?source=manual').loginAs(admin)).body().data[0]
    ;(await client.post(`/api/network-changes/${manual.id}/review`).json({}).loginAs(admin).withCsrfToken()).assertStatus(409)
  })
})
