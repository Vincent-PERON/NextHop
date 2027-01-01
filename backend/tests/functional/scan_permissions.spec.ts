import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Subnet from '#models/subnet'
import Scan from '#models/scan'
import { scanLimits } from '#services/scan_limits'

const PASSWORD = 'Un-mot-de-passe-solide-1'
const ipv4 = (ip: string) => ip.split('.').reduce((a, p) => (a << 8n) | BigInt(p), 0n)

test.group('scans — droits et protection anti-flood', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (isSuperuser = false) => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser })
  const withActions = async (user: User, actions: string[]) => {
    const perm = await ObjectPermission.create({ name: `p${uniq()}`, objectTypes: ['subnet'], actions, constraints: null, enabled: true })
    const g = await Group.create({ name: `g${uniq()}` })
    await g.related('users').attach([user.id])
    await g.related('permissions').attach([perm.id])
  }
  const mkSubnet = async (base = '198.51.100.0') => {
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    const n = ipv4(base)
    return Subnet.create({ siteId: site.id, version: 4, mask: 29, networkStart: n, networkEnd: n + 7n } as any)
  }
  const start = (client: any, user: User, subnet: Subnet, type: string) => client.post(`/api/subnets/${subnet.id}/scans`).loginAs(user).withCsrfToken().json({ type })

  test('sans aucun droit : aucun scan, pas même un ping', async ({ client }) => {
    const user = await mkUser()
    const subnet = await mkSubnet()
    for (const type of ['status', 'ping', 'nmap', 'snmp', 'ping_snmp']) (await start(client, user, subnet, type)).assertStatus(403)
  })

  test('droit « scan » seul : ping autorisé, méthodes avancées refusées', async ({ client, assert }) => {
    const user = await mkUser()
    await withActions(user, ['scan'])
    const subnet = await mkSubnet()
    for (const type of ['nmap', 'snmp', 'ping_snmp']) (await start(client, user, subnet, type)).assertStatus(403)
    assert.lengthOf(await Scan.query().where('subnet_id', subnet.id), 0, 'aucun scan avancé n’a été créé')
    // un ping est accepté (ici refusé plus loin par la planification : pas d'adresse enregistrée pour un scan d'état = 422, jamais 403)
    const res = await start(client, user, subnet, 'status')
    assert.notEqual(res.status(), 403)
  })

  test('droit « scan_advanced » sans « scan » : refusé (le droit de base reste exigé)', async ({ client }) => {
    const user = await mkUser()
    await withActions(user, ['scan_advanced'])
    const subnet = await mkSubnet()
    ;(await start(client, user, subnet, 'nmap')).assertStatus(403)
  })

  test('droits « scan » + « scan_advanced » : méthode avancée acceptée (échec ultérieur de la planification, jamais 403)', async ({ client, assert }) => {
    const user = await mkUser()
    await withActions(user, ['scan', 'scan_advanced'])
    const subnet = await mkSubnet()
    const res = await start(client, user, subnet, 'snmp') // pas d'équipement de découverte → 422 explicite
    assert.equal(res.status(), 422)
  })

  test('anti-flood : un seul scan actif par utilisateur', async ({ client, assert }) => {
    const user = await mkUser(true)
    const a = await mkSubnet('198.51.100.0')
    const b = await mkSubnet('203.0.113.0')
    await Scan.create({ subnetId: a.id, type: 'ping', status: 'running', total: 1, userId: user.id })
    const res = await start(client, user, b, 'ping')
    res.assertStatus(429)
    assert.include(res.body().message ?? JSON.stringify(res.body()), 'scan en cours')
  })

  test('anti-flood : plafond de scans simultanés sur le serveur', async ({ client }) => {
    const user = await mkUser(true)
    const target = await mkSubnet('198.51.100.0')
    const max = scanLimits().maxConcurrent
    for (let i = 0; i < max; i++) {
      const other = await mkUser(true)
      const s = await mkSubnet(`203.0.${100 + i}.0`)
      await Scan.create({ subnetId: s.id, type: 'ping', status: 'running', total: 1, userId: other.id })
    }
    ;(await start(client, user, target, 'ping')).assertStatus(429)
  })

  test('anti-flood : délai minimal entre deux scans d’un même sous-réseau (utilisateur non super-utilisateur)', async ({ client }) => {
    const user = await mkUser()
    await withActions(user, ['scan'])
    const subnet = await mkSubnet()
    await Scan.create({ subnetId: subnet.id, type: 'ping', status: 'completed', total: 1, userId: null })
    ;(await start(client, user, subnet, 'ping')).assertStatus(429)
  })

  test('anti-flood : plafond horaire par utilisateur', async ({ client }) => {
    const user = await mkUser()
    await withActions(user, ['scan'])
    const subnet = await mkSubnet()
    const other = await mkSubnet('203.0.113.0')
    for (let i = 0; i < scanLimits().userPerHour; i++) await Scan.create({ subnetId: other.id, type: 'ping', status: 'completed', total: 1, userId: user.id })
    ;(await start(client, user, subnet, 'ping')).assertStatus(429)
  })
})
