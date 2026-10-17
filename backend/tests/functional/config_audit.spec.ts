import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import encryption from '@adonisjs/core/services/encryption'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import Site from '#models/site'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import DeviceType from '#models/device_type'
import Device from '#models/device'
import DeviceConfigSource from '#models/device_config_source'
import ModuleSetting from '#models/module_setting'
import NetworkChange from '#models/network_change'
import { setModuleLicenseCheck } from '#services/modules'
import { runSource, setConfigTransports } from '#services/config_audit/collector'
import { runDueSources } from '#services/config_audit/scheduler'
import { CollectError } from '#services/config_audit/target'

const FP = 'SHA256:' + 'A'.repeat(43)
const SECRET = 'Mot-de-passe-lecture-seule-9'

const cisco = (extra: string[] = [], vlans = '10,20') =>
  [
    'hostname CORE-1', '!',
    'interface Vlan120', ' ip address 10.10.120.1 255.255.255.0', ' ip ospf message-digest-key 1 md5 7 0822455D0A16', '!',
    ...extra, 'interface GigabitEthernet1/0/24', ` switchport trunk allowed vlan ${vlans}`, ' switchport mode trunk', '!', 'end',
  ].join('\n')

test.group('collecte automatique des configurations', (group) => {
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    setModuleLicenseCheck(async (key) => key === 'exploitation')
    await db.from('module_settings').where('id', 1).delete()
    const row = new ModuleSetting()
    row.id = 1
    row.exploitationEnabled = true
    await row.save()
    return async () => {
      setConfigTransports(null)
      setModuleLicenseCheck(null)
      await rollback()
    }
  })
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  let output = cisco()
  const fakeSsh = () => setConfigTransports({ resolve: async () => '10.0.0.5', runSsh: async () => output })

  async function mkSource(over: Record<string, unknown> = {}) {
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    const m = await Manufacturer.create({ name: `M${uniq()}`, slug: `m-${uniq()}` })
    const role = await DeviceRole.create({ name: `R${uniq()}`, slug: `r-${uniq()}`, color: '2196f3' })
    const type = await DeviceType.create({ manufacturerId: m.id, model: `T${uniq()}`, slug: `t-${uniq()}`, uHeight: 1, isFullDepth: false })
    const device = await Device.create({ name: 'SW-CORE-01', deviceTypeId: type.id, roleId: role.id, siteId: site.id, status: 'active' })
    const source = await DeviceConfigSource.create({
      deviceId: device.id, driver: 'cisco_ios', host: '10.0.0.5', port: 22, username: 'nexthop-ro', authType: 'password',
      secretEnc: encryption.encrypt(SECRET), hostFingerprint: FP, intervalMinutes: 60, lastStatus: 'never', ...over,
    })
    return { site, device, source }
  }

  test('première lecture : la référence est fixée, aucun changement créé', async ({ assert }) => {
    output = cisco()
    fakeSsh()
    const { source } = await mkSource()
    const r = await runSource(source.id)
    assert.deepEqual([r.ok, r.baseline, r.changes], [true, true, 0])
    const s = await DeviceConfigSource.findOrFail(source.id)
    assert.equal(s.lastStatus, 'ok')
    assert.isNotNull(s.lastModel)
    assert.equal(await NetworkChange.query().count('* as n').then((x) => Number(x[0].$extras.n)), 0)
  })

  test('VLAN L3 ajouté + trunk modifié : un changement « automatique » par événement', async ({ assert }) => {
    output = cisco()
    fakeSsh()
    const { source, device, site } = await mkSource()
    await runSource(source.id)

    output = cisco(['interface Vlan140', ' ip address 10.10.140.1 255.255.255.0', ' ip ospf message-digest-key 1 md5 7 SECRETOSPF', '!'], '10,20,60')
    const r = await runSource(source.id)
    assert.deepEqual([r.ok, r.baseline, r.changes], [true, false, 2])

    const changes = await NetworkChange.query().where('source', 'auto').orderBy('id').preload('devices')
    assert.lengthOf(changes, 2)
    for (const c of changes) {
      assert.equal(c.status, 'done')
      assert.isTrue(c.needsReview)
      assert.isNull(c.authorId)
      assert.equal(c.type, 'vlan')
      assert.equal(c.siteId, site.id)
      assert.deepEqual(c.devices.map((d) => d.id), [device.id])
      assert.isNotNull(c.performedAt)
      assert.isAbove(c.rollbackPlan.length, 10)
      assert.include(c.description, 'Détecté automatiquement')
    }
    assert.include(changes[0].title, 'VLAN 140')
    assert.include(changes[1].title, 'Trunk GigabitEthernet1/0/24')
    assert.include(changes[1].title, 'VLAN ajoutés : 60')
    // aucun secret ne doit être conservé dans les extraits
    assert.notInclude(JSON.stringify(changes.map((c) => [c.configBefore, c.configAfter])), 'SECRETOSPF')
    assert.notInclude(JSON.stringify(changes.map((c) => [c.configBefore, c.configAfter])), '0822455D0A16')
    const log = await db.from('audit_logs').where('entity_type', 'network_change').where('action', 'create').first()
    assert.isNull(log.user_id)
    assert.include(JSON.stringify(log.changes), 'auto')
  })

  test('rien de nouveau : aucun changement ; modifier ou retirer une règle ne produit rien', async ({ assert }) => {
    output = cisco()
    fakeSsh()
    const { source } = await mkSource()
    await runSource(source.id)
    const again = await runSource(source.id)
    assert.equal(again.changes, 0)
    assert.equal(await NetworkChange.query().where('source', 'auto').count('* as n').then((x) => Number(x[0].$extras.n)), 0)
  })

  test('FortiGate : une règle ajoutée devient un changement « règle de pare-feu »', async ({ assert }) => {
    let policies = [{ policyid: 1, name: 'LAN-WAN1', srcintf: [{ name: 'lan' }], dstintf: [{ name: 'wan1' }], srcaddr: [{ name: 'all' }], dstaddr: [{ name: 'all' }], action: 'accept', service: [{ name: 'ALL' }] }]
    setConfigTransports({
      resolve: async () => '10.0.0.1',
      restGet: async (_t, path) => ({ status: 200, body: { results: path.includes('firewall/policy') ? policies : [] } }),
    })
    const { source } = await mkSource({ driver: 'fortigate', authType: 'token', username: null, port: 443 })
    await runSource(source.id)
    policies = [...policies, { policyid: 42, name: 'Sortie WAN2', srcintf: [{ name: 'lan' }], dstintf: [{ name: 'wan2' }], srcaddr: [{ name: 'all' }], dstaddr: [{ name: 'all' }], action: 'accept', service: [{ name: 'HTTPS' }] }]
    const r = await runSource(source.id)
    assert.equal(r.changes, 1)
    const c = await NetworkChange.query().where('source', 'auto').firstOrFail()
    assert.equal(c.type, 'firewall_rule')
    assert.include(c.title, 'Règle de pare-feu 42')
    assert.include(c.configAfter!, 'edit 42')
  })

  test('lecture incomplète ou vide : erreur, référence inchangée, aucun changement', async ({ assert }) => {
    output = cisco()
    fakeSsh()
    const { source } = await mkSource()
    await runSource(source.id)
    const before = JSON.stringify((await DeviceConfigSource.findOrFail(source.id)).lastModel)

    output = cisco().replace(/\nend$/, '') // tronquée
    const r1 = await runSource(source.id)
    assert.isFalse(r1.ok)
    output = ['hostname X', 'end'].join('\n') // plus aucun VLAN L3 ni trunk
    const r2 = await runSource(source.id)
    assert.isFalse(r2.ok)
    assert.include(r2.error!, 'ignorée par prudence')
    const s = await DeviceConfigSource.findOrFail(source.id)
    assert.equal(s.lastStatus, 'error')
    assert.equal(JSON.stringify(s.lastModel), before)
    assert.equal(await NetworkChange.query().where('source', 'auto').count('* as n').then((x) => Number(x[0].$extras.n)), 0)
  })

  test('trop de changements d\'un coup : ignoré par prudence ; « réinitialiser la référence » les adopte sans créer de changement', async ({ assert }) => {
    output = cisco()
    fakeSsh()
    const { source } = await mkSource()
    await runSource(source.id)
    const many = Array.from({ length: 30 }, (_, i) => [`interface Vlan${200 + i}`, ` ip address 10.20.${i}.1 255.255.255.0`, '!']).flat()
    output = cisco(many)
    const r = await runSource(source.id)
    assert.isFalse(r.ok)
    assert.include(r.error!, '30 changements')
    assert.equal(await NetworkChange.query().where('source', 'auto').count('* as n').then((x) => Number(x[0].$extras.n)), 0)
    const rebased = await runSource(source.id, { rebase: true })
    assert.deepEqual([rebased.ok, rebased.changes], [true, 0])
    assert.equal((await runSource(source.id)).changes, 0, 'la nouvelle référence est adoptée')
  })

  test('échec de connexion : message générique, jamais le mot de passe', async ({ assert }) => {
    setConfigTransports({ resolve: async () => '10.0.0.5', runSsh: async () => { throw new CollectError('hostkey', "L'empreinte du serveur SSH a changé : vérifiez l'équipement avant de l'approuver à nouveau.", SECRET) } })
    const { source } = await mkSource()
    const r = await runSource(source.id)
    assert.isFalse(r.ok)
    const s = await DeviceConfigSource.findOrFail(source.id)
    assert.equal(s.lastStatus, 'error')
    assert.include(s.lastError!, 'empreinte')
    assert.notInclude(s.lastError!, SECRET)
    assert.isNotNull(s.nextRunAt)
  })

  test('le planificateur ne lance que les sources activées et échues, module activé, une seule fois (réservation)', async ({ assert }) => {
    output = cisco()
    fakeSsh()
    const { source } = await mkSource({ nextRunAt: null })
    const { source: off } = await mkSource({ enabled: false })
    const { source: later } = await mkSource({ nextRunAt: DateTime.now().plus({ hours: 1 }) })
    assert.equal(await runDueSources(), 1)
    assert.equal((await DeviceConfigSource.findOrFail(source.id)).lastStatus, 'ok')
    assert.equal((await DeviceConfigSource.findOrFail(off.id)).lastStatus, 'never')
    assert.equal((await DeviceConfigSource.findOrFail(later.id)).lastStatus, 'never')
    assert.equal(await runDueSources(), 0, 'prochaine échéance dans une heure')

    await db.from('module_settings').where('id', 1).update({ exploitation_enabled: false })
    await db.from('device_config_sources').where('id', source.id).update({ next_run_at: null })
    assert.equal(await runDueSources(), 0, 'module désactivé : rien ne tourne')
  })
})
