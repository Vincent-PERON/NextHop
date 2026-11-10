import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Site from '#models/site'
import { parseCidr } from '#services/ip'
import { createSubnet, withSubnetLock } from '#services/subnet_service'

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
})
