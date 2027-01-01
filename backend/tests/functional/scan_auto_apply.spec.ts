import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import Scan from '#models/scan'
import { Access } from '#services/access'
import { importHits } from '#services/scan_import'

const PASSWORD = 'Un-mot-de-passe-solide-1'
const ipv4 = (ip: string) => ip.split('.').reduce((a, p) => (a << 8n) | BigInt(p), 0n)

test.group('scan — ajout automatique des hôtes découverts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (isSuperuser = false) => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser })
  const mkSubnet = async () => {
    const site = await Site.create({ name: 'S', slug: `s-${uniq()}`, status: 'active' })
    const n = ipv4('198.51.100.0')
    return Subnet.create({ siteId: site.id, version: 4, mask: 24, networkStart: n, networkEnd: n + 255n } as any)
  }
  const mkScan = (subnet: Subnet) => Scan.create({ subnetId: subnet.id, type: 'ping', status: 'completed', total: 0, estimatedSeconds: 0 })
  const noAudit = async () => {}
  const access = (user: User, actions: string[]) => new Access(user, [{ objectTypes: ['ip_address'], actions, constraints: null }])

  test('crée les nouvelles adresses et complète uniquement les MAC / noms vides', async ({ assert }) => {
    const user = await mkUser(true)
    const subnet = await mkSubnet()
    const scan = await mkScan(subnet)
    const empty = await IpAddress.create({ subnetId: subnet.id, address: ipv4('198.51.100.10'), state: 'active' })
    const filled = await IpAddress.create({ subnetId: subnet.id, address: ipv4('198.51.100.11'), state: 'active', mac: 'aa:aa:aa:aa:aa:aa', hostname: 'saisi-a-la-main' })

    const r = await importHits(
      scan,
      subnet,
      [
        { ip: '198.51.100.10', mac: '00:11:22:33:44:55', hostname: 'imprimante' },
        { ip: '198.51.100.11', mac: '00:11:22:33:44:66', hostname: 'ecrase-moi' },
        { ip: '198.51.100.12', mac: '00:11:22:33:44:77', hostname: 'nouveau' },
      ],
      { access: new Access(user, []), fill: true, audit: noAudit }
    )

    assert.equal(r.created, 1)
    assert.equal(r.completed, 1)
    await empty.refresh()
    await filled.refresh()
    assert.equal(empty.mac, '00:11:22:33:44:55')
    assert.equal(empty.hostname, 'imprimante')
    assert.equal(filled.mac, 'aa:aa:aa:aa:aa:aa', 'une MAC saisie n’est jamais écrasée')
    assert.equal(filled.hostname, 'saisi-a-la-main', 'un nom saisi n’est jamais écrasé')
    const created = await IpAddress.query().where('subnet_id', subnet.id).where('address', ipv4('198.51.100.12').toString()).firstOrFail()
    assert.equal(created.mac, '00:11:22:33:44:77')
    assert.equal(created.hostname, 'nouveau')
    assert.equal(created.state, 'active')
  })

  test('sans le droit de modification, les adresses existantes ne sont pas touchées', async ({ assert }) => {
    const user = await mkUser()
    const subnet = await mkSubnet()
    const scan = await mkScan(subnet)
    const existing = await IpAddress.create({ subnetId: subnet.id, address: ipv4('198.51.100.20'), state: 'active' })

    const r = await importHits(scan, subnet, [{ ip: '198.51.100.20', mac: '00:11:22:33:44:55', hostname: 'x' }, { ip: '198.51.100.21', mac: null, hostname: null }], {
      access: access(user, ['add']),
      fill: true,
      audit: noAudit,
    })
    assert.equal(r.created, 1)
    assert.equal(r.completed, 0)
    await existing.refresh()
    assert.isNull(existing.mac)
  })

  test('sans le droit d’ajout, rien n’est créé', async ({ assert }) => {
    const user = await mkUser()
    const subnet = await mkSubnet()
    const scan = await mkScan(subnet)
    const r = await importHits(scan, subnet, [{ ip: '198.51.100.30' }], { access: access(user, ['change']), fill: true, audit: noAudit })
    assert.equal(r.created, 0)
    assert.lengthOf(await IpAddress.query().where('subnet_id', subnet.id), 0)
  })

  test('import manuel d’une sélection : seules les adresses choisies sont créées, les existantes ne sont pas modifiées', async ({ assert }) => {
    const user = await mkUser(true)
    const subnet = await mkSubnet()
    const scan = await mkScan(subnet)
    const existing = await IpAddress.create({ subnetId: subnet.id, address: ipv4('198.51.100.40'), state: 'active' })
    const r = await importHits(scan, subnet, [{ ip: '198.51.100.40', mac: '00:11:22:33:44:55' }, { ip: '198.51.100.41' }, { ip: '198.51.100.42' }], {
      access: new Access(user, []),
      fill: false,
      only: new Set(['198.51.100.41']),
      audit: noAudit,
    })
    assert.equal(r.created, 1)
    assert.deepEqual([...r.handled], ['198.51.100.41'])
    await existing.refresh()
    assert.isNull(existing.mac)
  })

  test('lancer un scan avec ajout automatique exige le droit d’ajouter des adresses IP', async ({ client, assert }) => {
    const user = await mkUser()
    const subnet = await mkSubnet()
    const perm = await ObjectPermission.create({ name: `p${uniq()}`, objectTypes: ['subnet'], actions: ['scan'], constraints: null, enabled: true })
    const g = await Group.create({ name: `g${uniq()}` })
    await g.related('users').attach([user.id])
    await g.related('permissions').attach([perm.id])
    const res = await client.post(`/api/subnets/${subnet.id}/scans`).loginAs(user).withCsrfToken().json({ type: 'ping', auto_apply: true })
    res.assertStatus(403)
    assert.lengthOf(await Scan.query().where('subnet_id', subnet.id), 0)
  })
})
