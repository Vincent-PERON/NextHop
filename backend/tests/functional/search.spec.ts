import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import Vlan from '#models/vlan'
import ObjectPermission from '#models/object_permission'
import CustomField from '#models/custom_field'
import { parseIp } from '#services/ip'

const uniq = () => Math.random().toString(36).slice(2, 8)

test.group('recherche globale', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const mkUser = (isSuperuser = false) => User.create({ email: `s${uniq()}@exemple.fr`, password: 'Un-mot-de-passe-solide-1', isSuperuser })
  const mkSubnet = async (siteId: number, cidr: string, extra: object = {}) => {
    const [ip, mask] = cidr.split('/')
    const start = parseIp(ip)!.value
    const size = 1n << BigInt(32 - Number(mask))
    return Subnet.create({ siteId, version: 4, mask: Number(mask), networkStart: start, networkEnd: start + size - 1n, ...extra } as any)
  }
  const mkIp = (subnetId: number, ip: string, extra: object = {}) => IpAddress.create({ subnetId, address: parseIp(ip)!.value, state: 'active', ...extra } as any)
  const search = (client: any, user: User, qs: Record<string, string>) => client.get('/api/search').qs(qs).loginAs(user)

  /** Jeu de données proche de la capture phpIPAM : 192.168.1.1 présent dans un /24, un /29 et deux sous-réseaux. */
  async function seed() {
    await Subnet.query().delete()
    await Vlan.query().delete()
    const site = await Site.create({ name: 'Servers', slug: `servers-${uniq()}`, status: 'active' })
    const wide = await mkSubnet(site.id, '192.168.1.0/24', { name: 'Testing for overlap' })
    const small = await mkSubnet(site.id, '192.168.1.0/29', { name: '/0' })
    const other = await mkSubnet(site.id, '10.9.0.0/24', { name: 'Autre' })
    await mkIp(wide.id, '192.168.1.1', { hostname: 'srv-test', mac: 'aa:bb:cc:dd:ee:01', owner: 'DSI' })
    await mkIp(small.id, '192.168.1.1', { hostname: 'srv-copie' })
    await mkIp(other.id, '10.9.0.5', { hostname: 'poste-9' })
    return { site, wide, small, other }
  }

  test('adresse exacte : sous-réseaux qui la contiennent + adresses correspondantes (comme phpIPAM)', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await seed()
    const body = (await search(client, admin, { q: '192.168.1.1' })).body()
    assert.deepEqual(body.subnets.map((s: any) => s.cidr), ['192.168.1.0/24', '192.168.1.0/29'])
    assert.deepEqual(body.ips.map((i: any) => i.ip), ['192.168.1.1', '192.168.1.1'])
    assert.equal(body.subnets[0].site_name, 'Servers')
    assert.equal(body.ips[0].subnet_cidr, '192.168.1.0/24')
    assert.deepEqual(body.available, ['subnets', 'ips', 'vlans', 'sites', 'racks', 'devices', 'circuits'])
    assert.isFalse(body.truncated.ips)
  })

  test('préfixe, bloc CIDR, catégories demandées', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await seed()
    const cidrs = (b: any) => b.subnets.map((s: any) => s.cidr)
    assert.deepEqual(cidrs((await search(client, admin, { q: '192.168' })).body()), ['192.168.1.0/24', '192.168.1.0/29'])
    assert.deepEqual(cidrs((await search(client, admin, { q: '192.168.2' })).body()), [])
    assert.deepEqual(cidrs((await search(client, admin, { q: '10.9.' })).body()), ['10.9.0.0/24'])
    assert.deepEqual(cidrs((await search(client, admin, { q: '192.168.1.5/28' })).body()), ['192.168.1.0/24', '192.168.1.0/29']) // bloc non aligné
    assert.deepEqual(cidrs((await search(client, admin, { q: '192.168.1.8/29' })).body()), ['192.168.1.0/24']) // hors du /29
    // un octet seul n'est pas un préfixe (« 10 » chercherait tout le 10.0.0.0/8)
    assert.deepEqual(cidrs((await search(client, admin, { q: '10' })).body()), [])

    const onlyIps = (await search(client, admin, { q: '192.168.1.1', types: 'ips' })).body()
    assert.lengthOf(onlyIps.subnets, 0)
    assert.lengthOf(onlyIps.ips, 2)
    const unknown = (await search(client, admin, { q: '192.168.1.1', types: 'inconnu' })).body() // type inconnu ignoré = tout
    assert.lengthOf(unknown.subnets, 2)
  })

  test('texte : nom d\'hôte, MAC, propriétaire, champ personnalisé, VLAN, site, rack', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const { site, wide } = await seed()
    await CustomField.query().delete()
    await CustomField.create({ name: 'baie_ref', label: 'Baie', type: 'text', required: false, visible: true, position: 0 })
    await mkIp(wide.id, '192.168.1.50', { customFields: { baie_ref: 'Armoire-Z9' } })
    const vlan = await Vlan.create({ vid: 3210, name: 'Voix', description: 'Téléphonie' })
    await Subnet.query().where('id', wide.id).update({ vlan_id: vlan.id })
    await db.table('racks').insert({ name: 'Baie-Nord', site_id: site.id, status: 'active', width: 19, u_height: 42, starting_unit: 1, desc_units: 0, created_at: new Date() })

    const get = async (q: string) => (await search(client, admin, { q })).body()
    assert.deepEqual((await get('srv-test')).ips.map((i: any) => i.hostname), ['srv-test'])
    assert.deepEqual((await get('ee:01')).ips.map((i: any) => i.mac), ['aa:bb:cc:dd:ee:01'])
    assert.deepEqual((await get('DSI')).ips.map((i: any) => i.owner), ['DSI'])
    assert.deepEqual((await get('armoire')).ips.map((i: any) => i.ip), ['192.168.1.50']) // valeur d'un champ personnalisé
    assert.lengthOf((await get('baie_ref')).ips, 0) // pas le NOM du champ
    const byVid = await get('3210')
    assert.deepEqual(byVid.vlans.map((v: any) => [v.vid, v.name, v.subnet_count]), [[3210, 'Voix', 1]])
    assert.equal((await get('Voix')).vlans.length, 1)
    assert.equal((await get('Servers')).sites[0].name, 'Servers')
    assert.deepEqual((await get('Baie-N')).racks.map((r: any) => r.name), ['Baie-Nord'])
    assert.equal((await get('Testing for')).subnets[0].vlan.vid, 3210)
  })

  test('saisie courte, jokers SQL neutralisés', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await seed()
    const empty = (await search(client, admin, { q: 'a' })).body()
    assert.deepEqual([empty.subnets, empty.ips, empty.vlans], [[], [], []])
    const wild = (await search(client, admin, { q: '%%' })).body() // « % » est littéral, il ne correspond pas à tout
    assert.deepEqual([wild.subnets.length, wild.ips.length], [0, 0])
    ;(await client.get('/api/search').qs({ q: 'x'.repeat(500) }).loginAs(admin)).assertStatus(200)
  })

  test('plafond de 500 résultats par catégorie, signalé', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const { wide } = await seed()
    await IpAddress.createMany(Array.from({ length: 501 }, (_, i) => ({ subnetId: wide.id, address: parseIp('10.100.0.0')!.value + BigInt(i), state: 'active', hostname: `bulk-${i}` })) as any)
    const body = (await search(client, admin, { q: 'bulk-' })).body()
    assert.lengthOf(body.ips, 500)
    assert.isTrue(body.truncated.ips)
    assert.isFalse(body.truncated.subnets)
  })

  test('droits : un utilisateur classique ne cherche pas dans les équipements ; une autorisation les ouvre', async ({ client, assert }) => {
    const basic = await mkUser()
    const { site } = await seed()
    const [rackId] = await db.table('racks').insert({ name: 'R1', site_id: site.id, status: 'active', width: 19, u_height: 42, starting_unit: 1, desc_units: 0, created_at: new Date() })
    void rackId
    const manuf = await db.table('manufacturers').insert({ name: `m${uniq()}`, slug: `m${uniq()}`, created_at: new Date() })
    const dt = await db.table('device_types').insert({ manufacturer_id: manuf[0], model: 'X1', slug: `x1${uniq()}`, u_height: 1, is_full_depth: 1, created_at: new Date() })
    const role = await db.table('device_roles').insert({ name: `r${uniq()}`, slug: `r${uniq()}`, color: '2196f3', created_at: new Date() })
    await db.table('devices').insert({ name: 'sw-cache-01', device_type_id: dt[0], role_id: role[0], site_id: site.id, status: 'active', created_at: new Date() })

    const first = (await search(client, basic, { q: 'sw-cache' })).body()
    assert.deepEqual(first.devices, [])
    assert.notInclude(first.available, 'devices')
    assert.include(first.available, 'subnets') // lecture par défaut

    const perm = await ObjectPermission.create({ name: `p${uniq()}`, objectTypes: ['device'], actions: ['view'], constraints: null, enabled: true })
    await basic.related('permissions').attach([perm.id])
    const second = (await search(client, basic, { q: 'sw-cache' })).body()
    assert.deepEqual(second.devices.map((d: any) => [d.name, d.device_type]), [['sw-cache-01', 'X1']])
    assert.include(second.available, 'devices')
  })

  test('recherche : authentification obligatoire', async ({ client }) => {
    ;(await client.get('/api/search').qs({ q: 'test' })).assertStatus(401)
  })

  test('circuits PABX : le port du PABX retrouve le circuit', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const port = `2/1/${uniq()}` // suffixe unique : ne doit pas se confondre avec des circuits déjà existants
    const name = `Bureau ${uniq()}`
    const circuit = await db.table('pabx_circuits').insert({ name, pabx_port: port, created_at: new Date() })
    const hopPort = uniq()
    await db.table('pabx_circuit_hops').insert([
      { circuit_id: circuit[0], position: 1, rack_label: 'A', port: hopPort, created_at: new Date() },
      { circuit_id: circuit[0], position: 2, rack_label: 'E', port: '18', created_at: new Date() },
    ])

    const body = (await search(client, admin, { q: port })).body()
    assert.deepEqual(body.circuits.map((c: any) => [c.name, c.pabx_port, c.chain]), [[name, port, `A/${hopPort} → E/18`]])

    // Retrouvable aussi par la baie/port d'une rocade, pas seulement par le port PABX.
    const byHop = (await search(client, admin, { q: hopPort })).body()
    assert.include(byHop.circuits.map((c: any) => c.name), name)
  })
})
