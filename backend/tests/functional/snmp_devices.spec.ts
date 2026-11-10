import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Site from '#models/site'
import Subnet from '#models/subnet'
import SnmpDevice from '#models/snmp_device'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('équipements de découverte SNMP (Administration › IPAM)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (isSuperuser: boolean) => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser })

  test('réservé aux super-utilisateurs', async ({ client }) => {
    const user = await mkUser(false)
    ;(await client.get('/api/snmp-devices').loginAs(user)).assertStatus(403)
    ;(await client.post('/api/snmp-devices').loginAs(user).withCsrfToken().json({ name: 'x', host: '192.0.2.1', snmp_version: '2c', snmp_community: 'public' })).assertStatus(403)
  })

  test('création v2c : la communauté est chiffrée et jamais renvoyée', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const res = await client.post('/api/snmp-devices').loginAs(admin).withCsrfToken().json({ name: 'Routeur', host: '192.0.2.1', snmp_version: '2c', snmp_community: 'secret-public' })
    res.assertStatus(201)
    assert.notInclude(JSON.stringify(res.body()), 'secret-public')
    assert.isTrue(res.body().has_snmp_community)
    const row = await SnmpDevice.findOrFail(res.body().id)
    assert.notEqual(row.snmpCommunityEnc, 'secret-public')
  })

  test('v2c sans communauté et v3 incomplet sont refusés', async ({ client }) => {
    const admin = await mkUser(true)
    const post = (body: object) => client.post('/api/snmp-devices').loginAs(admin).withCsrfToken().json(body)
    ;(await post({ name: 'A', host: '192.0.2.1', snmp_version: '2c' })).assertStatus(422)
    ;(await post({ name: 'B', host: '192.0.2.1', snmp_version: '3', snmp_v3_username: 'u', snmp_v3_level: 'authNoPriv', snmp_v3_auth_protocol: 'sha' })).assertStatus(422)
    ;(await post({ name: 'C', host: '192.0.2.1', snmp_version: '3', snmp_v3_username: 'u', snmp_v3_level: 'authNoPriv', snmp_v3_auth_protocol: 'sha', snmp_v3_auth_key: 'cle-auth-1234' })).assertStatus(201)
  })

  test('liste minimale pour les paramètres d’un sous-réseau, sans secret', async ({ client, assert }) => {
    const admin = await mkUser(true)
    await client.post('/api/snmp-devices').loginAs(admin).withCsrfToken().json({ name: 'Routeur', host: '192.0.2.1', snmp_version: '2c', snmp_community: 'secret-public' })
    const res = await client.get('/api/snmp-devices/options').loginAs(admin)
    res.assertStatus(200)
    assert.deepEqual(Object.keys(res.body().data[0]).sort(), ['host', 'id', 'name'])
  })

  test('un équipement utilisé par un sous-réseau ne peut pas être supprimé', async ({ client }) => {
    const admin = await mkUser(true)
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    const dev = await SnmpDevice.create({ name: 'R', host: '192.0.2.1', snmpVersion: '2c', snmpCommunityEnc: 'x' })
    await Subnet.create({ siteId: site.id, version: 4, mask: 24, networkStart: 3325256704n, networkEnd: 3325256959n, scanDeviceId: dev.id } as any)
    ;(await client.delete(`/api/snmp-devices/${dev.id}`).loginAs(admin).withCsrfToken()).assertStatus(409)
  })
})

test.group('équipements de découverte SNMP : forme de l’API', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  test('les champs SNMP v3 sont exposés en snmp_v3_*, sans clé', async ({ client, assert }) => {
    const admin = await User.create({ email: `a${Math.random().toString(36).slice(2)}@exemple.fr`, password: PASSWORD, isSuperuser: true })
    const res = await client.post('/api/snmp-devices').loginAs(admin).withCsrfToken().json({
      name: 'V3', host: '192.0.2.9', snmp_version: '3', snmp_v3_username: 'nexthop', snmp_v3_level: 'authPriv',
      snmp_v3_auth_protocol: 'sha256', snmp_v3_auth_key: 'cle-auth-1234', snmp_v3_priv_protocol: 'aes', snmp_v3_priv_key: 'cle-priv-1234',
    })
    res.assertStatus(201)
    const b = res.body()
    assert.equal(b.snmp_v3_username, 'nexthop')
    assert.equal(b.snmp_v3_level, 'authPriv')
    assert.equal(b.snmp_v3_auth_protocol, 'sha256')
    assert.isTrue(b.has_snmp_v3_auth_key)
    assert.isTrue(b.has_snmp_v3_priv_key)
    assert.notInclude(JSON.stringify(b), 'cle-auth-1234')
    assert.notInclude(JSON.stringify(b), 'cle-priv-1234')
  })
})
