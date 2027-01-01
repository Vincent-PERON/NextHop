import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import Scan from '#models/scan'
import { parseCidr } from '#services/ip'
import { createSubnet, withSubnetLock } from '#services/subnet_service'
import { planScan, runScan } from '#services/scan_service'

// Transaction annulée à chaque test : la base de développement n'est pas modifiée.
test.group('scan service', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(20_000) // vrais pings ICMP

  const setup = async (cidr: string) => {
    // Écarte les sous-réseaux de la base de dev (annulé avec la transaction) pour éviter les chevauchements
    await Subnet.query().delete()
    const site = (await Site.first()) ?? (await Site.create({ name: 'S', slug: 's', status: 'active' }))
    return withSubnetLock((trx) => createSubnet(site.id, parseCidr(cidr)!, {}, trx))
  }
  const ip = (n: number) => BigInt(n)

  test('planScan refuse IPv6, scan d\'état sans adresse et SNMP sans équipement', async ({ assert }) => {
    const v6 = await setup('2001:db8:100::/64')
    await assert.rejects(() => planScan(v6, 'ping'), /IPv4/)
    const v4 = await setup('192.0.2.0/29')
    await assert.rejects(() => planScan(v4, 'status'), /Aucune adresse enregistrée/)
    await assert.rejects(() => planScan(v4, 'snmp'), /équipement de découverte/)
    await assert.rejects(() => planScan(v4, 'ping_snmp'), /équipement de découverte/)
  })

  test('planScan estime le total et une durée', async ({ assert }) => {
    const s = await setup('192.0.2.0/24')
    const plan = await planScan(s, 'ping')
    assert.equal(plan.total, 254)
    assert.isAbove(plan.estimatedSeconds, 5)
  })

  test('scan d\'état : distingue les hôtes qui répondent et met à jour last_seen', async ({ assert }) => {
    const s = await setup('127.0.0.0/30')
    const up = await IpAddress.create({ subnetId: s.id, address: ip(0x7f000001), state: 'active', hostname: 'lo' })
    const scan = await Scan.create({ subnetId: s.id, type: 'status', status: 'pending', total: 1 })
    await runScan(scan.id)
    await scan.refresh()
    assert.equal(scan.status, 'completed')
    assert.equal(scan.processed, 1)
    const res = scan.results as { ip: string; alive: boolean }[]
    assert.deepEqual(res.map((r) => [r.ip, r.alive]), [['127.0.0.1', true]])
    await up.refresh()
    assert.isNotNull(up.lastSeen)
  })

  test('scan d\'état : une adresse injoignable est marquée hors ligne', async ({ assert }) => {
    const s = await setup('192.0.2.0/29')
    await IpAddress.create({ subnetId: s.id, address: ip(0xc0000203), state: 'active' })
    const scan = await Scan.create({ subnetId: s.id, type: 'status', status: 'pending', total: 1 })
    await runScan(scan.id)
    await scan.refresh()
    assert.equal(scan.status, 'completed')
    assert.equal(scan.alive, 0)
    assert.isFalse((scan.results as { alive: boolean }[])[0].alive)
  })

  test('découverte ping : trouve l\'hôte local et le marque nouveau', async ({ assert }) => {
    const s = await setup('127.0.0.0/29')
    const scan = await Scan.create({ subnetId: s.id, type: 'ping', status: 'pending', total: 6 })
    await runScan(scan.id)
    await scan.refresh()
    assert.equal(scan.status, 'completed')
    assert.isNull(scan.phase)
    const hit = (scan.results as { ip: string; known: boolean }[]).find((r) => r.ip === '127.0.0.1')
    assert.isDefined(hit)
    assert.isFalse(hit!.known)
  })
})
