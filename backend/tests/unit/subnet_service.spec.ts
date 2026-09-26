import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import { parseCidr, splitCidr } from '#services/ip'
import { createSubnet, splitSubnet, withSubnetLock } from '#services/subnet_service'

// Chaque test s'exécute dans une transaction annulée : la base de développement n'est pas modifiée.
test.group('subnet service', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const add = async (siteId: number, cidr: string) => {
    const c = parseCidr(cidr)!
    return withSubnetLock((trx) => createSubnet(siteId, c, {}, trx))
  }
  const site = (name: string) => Site.create({ name, slug: name.toLowerCase(), status: 'active' })

  test('refuse un /24 inclus dans un /23 existant', async ({ assert }) => {
    const s = await site('T1')
    await add(s.id, '203.0.112.0/23')
    await assert.rejects(() => add(s.id, '203.0.113.0/24'), /empiète sur 203\.0\.112\.0\/23/)
  })

  test('refuse un /23 qui englobe un /24 existant', async ({ assert }) => {
    const s = await site('T2')
    await add(s.id, '198.51.101.0/24')
    await assert.rejects(() => add(s.id, '198.51.100.0/23'), /empiète sur 198\.51\.101\.0\/24/)
  })

  test('refuse le chevauchement entre deux sites et signale le doublon exact', async ({ assert }) => {
    const a = await site('T3a')
    const b = await site('T3b')
    await add(a.id, '192.0.2.0/24')
    await assert.rejects(() => add(b.id, '192.0.2.128/25'), /site « T3a »/)
    await assert.rejects(() => add(b.id, '192.0.2.0/24'), /existe déjà/)
  })

  test('accepte des sous-réseaux adjacents et IPv4/IPv6 indépendants', async ({ assert }) => {
    const s = await site('T4')
    await add(s.id, '203.0.112.0/24')
    await add(s.id, '203.0.113.0/24')
    await add(s.id, '2001:db8:100::/48')
    await assert.rejects(() => add(s.id, '2001:db8:100:5::/64'), /empiète/)
  })

  test('le découpage remplace le parent et reporte les IP dans la bonne partie', async ({ assert }) => {
    const s = await site('T5')
    const parent = await add(s.id, '203.0.112.0/23')
    await IpAddress.create({ subnetId: parent.id, address: BigInt(0xcb007000 + 10), state: 'active' })
    await IpAddress.create({ subnetId: parent.id, address: BigInt(0xcb007000 + 256 + 20), state: 'active' })
    const parts = splitCidr({ version: 4, mask: parent.mask, start: parent.networkStart, end: parent.networkEnd }, 24)
    const children = await splitSubnet(parent, parts)

    assert.deepEqual(children.map((c) => c.cidr), ['203.0.112.0/24', '203.0.113.0/24'])
    assert.isNull(await Subnet.find(parent.id))
    const ips = await IpAddress.query().whereIn('subnet_id', children.map((c) => c.id)).orderBy('address')
    assert.deepEqual(ips.map((i) => i.subnetId), [children[0].id, children[1].id])
  })

  test('le découpage est refusé si une IP deviendrait adresse réseau', async ({ assert }) => {
    const s = await site('T6')
    const parent = await add(s.id, '203.0.112.0/24')
    await IpAddress.create({ subnetId: parent.id, address: BigInt(0xcb007000 + 128), state: 'active' })
    const parts = splitCidr({ version: 4, mask: 24, start: parent.networkStart, end: parent.networkEnd }, 25)
    await assert.rejects(() => splitSubnet(parent, parts), /adresse réseau ou broadcast/)
    assert.isNotNull(await Subnet.find(parent.id))
  })
})
