import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import FiberCircuit from '#models/fiber_circuit'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('circuits fibre (rocades optiques)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = () => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser: false })
  const mkPerm = (o: { types: string[]; actions: string[] }) =>
    ObjectPermission.create({ name: `p${uniq()}`, objectTypes: o.types, actions: o.actions, constraints: null, enabled: true })
  const grant = async (user: User, perm: ObjectPermission) => {
    const g = await Group.create({ name: `g${uniq()}` })
    await g.related('users').attach([user.id])
    await g.related('permissions').attach([perm.id])
  }

  test('lecture seule par défaut : tout utilisateur actif voit les circuits, sans droit particulier', async ({ client }) => {
    const user = await mkUser()
    ;(await client.get('/api/fiber-circuits').loginAs(user)).assertStatus(200)
  })

  test('sans le droit « add » : création refusée (403)', async ({ client }) => {
    const user = await mkUser()
    const res = await client
      .post('/api/fiber-circuits')
      .json({ name: 'Liaison bât. B', source_port: 'Gi0/1', hops: [{ rack_label: 'A', port: '23', connector: 'SC', fiber_type: 'OS2' }] })
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(403)
  })

  test('avec le droit : crée un circuit avec des connecteurs différents à chaque extrémité', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['fiber_circuit'], actions: ['add', 'change', 'delete'] }))

    const res = await client
      .post('/api/fiber-circuits')
      .json({
        name: 'Liaison bât. B',
        source_port: 'Gi0/1',
        endpoint_label: 'Baie serveurs bât. B',
        hops: [
          { rack_label: 'A', port: '23', connector: 'SC', fiber_type: 'OS2' },
          { rack_label: 'E', port: '18', connector: 'LC', fiber_type: 'OS2' },
        ],
      })
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(201)
    const body = res.body()
    assert.equal(body.hops.length, 2)
    assert.equal(body.hops[0].rack_label, 'A')
    assert.equal(body.hops[0].connector, 'SC')
    assert.equal(body.hops[0].fiber_type, 'OS2')
    assert.equal(body.hops[1].rack_label, 'E')
    assert.equal(body.hops[1].connector, 'LC')

    const got = (await client.get(`/api/fiber-circuits/${body.id}`).loginAs(user)).body()
    assert.equal(got.hops.length, 2)
  })

  test('connecteur ou type de fibre invalide : rejeté (422)', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['fiber_circuit'], actions: ['add'] }))
    const badConnector = await client
      .post('/api/fiber-circuits')
      .json({ name: 'X', source_port: 'Gi0/1', hops: [{ rack_label: 'A', port: '1', connector: 'RJ45', fiber_type: 'OS2' }] })
      .loginAs(user)
      .withCsrfToken()
    badConnector.assertStatus(422)

    const badFiber = await client
      .post('/api/fiber-circuits')
      .json({ name: 'Y', source_port: 'Gi0/2', hops: [{ rack_label: 'A', port: '1', connector: 'SC', fiber_type: 'CAT6' }] })
      .loginAs(user)
      .withCsrfToken()
    badFiber.assertStatus(422)
  })

  test('même rocade utilisée deux fois dans le même circuit : rejeté (422)', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['fiber_circuit'], actions: ['add'] }))
    const res = await client
      .post('/api/fiber-circuits')
      .json({
        name: 'X',
        source_port: 'Gi0/1',
        hops: [
          { rack_label: 'A', port: '1', connector: 'SC', fiber_type: 'OS2' },
          { rack_label: 'A', port: '1', connector: 'LC', fiber_type: 'OM3' },
        ],
      })
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(422)
  })

  test('rocade déjà utilisée par un autre circuit : rejeté (422) ; indépendant des circuits PABX', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['fiber_circuit', 'pabx_circuit'], actions: ['add', 'change'] }))
    const first = await client
      .post('/api/fiber-circuits')
      .json({ name: 'Premier', source_port: 'Gi0/1', hops: [{ rack_label: 'A', port: '5', connector: 'SC', fiber_type: 'OS2' }] })
      .loginAs(user)
      .withCsrfToken()
    first.assertStatus(201)

    const clash = await client
      .post('/api/fiber-circuits')
      .json({ name: 'Second', source_port: 'Gi0/2', hops: [{ rack_label: 'a', port: '5', connector: 'LC', fiber_type: 'OM3' }] })
      .loginAs(user)
      .withCsrfToken()
    clash.assertStatus(422)

    // Le même couple (baie, port) reste libre côté PABX : ce sont deux infrastructures distinctes.
    const pabx = await client
      .post('/api/pabx-circuits')
      .json({ name: 'Téléphonie', pabx_port: '2/1/9', equipment_type: 'analog_phone', hops: [{ rack_label: 'A', port: '5' }] })
      .loginAs(user)
      .withCsrfToken()
    pabx.assertStatus(201)

    // Mais reste modifiable sur le circuit fibre qui le détient déjà (pas d'auto-conflit).
    const selfUpdate = await client
      .put(`/api/fiber-circuits/${first.body().id}`)
      .json({ name: 'Premier (renommé)', source_port: 'Gi0/1', hops: [{ rack_label: 'A', port: '5', connector: 'SC', fiber_type: 'OS2' }] })
      .loginAs(user)
      .withCsrfToken()
    selfUpdate.assertStatus(200)
    assert.equal(selfUpdate.body().name, 'Premier (renommé)')
  })

  test('suppression du circuit : les rocades disparaissent avec lui, le port redevient libre', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['fiber_circuit'], actions: ['add', 'delete'] }))
    const created = await client
      .post('/api/fiber-circuits')
      .json({ name: 'X', source_port: 'Gi0/1', hops: [{ rack_label: 'A', port: '1', connector: 'SC', fiber_type: 'OS2' }] })
      .loginAs(user)
      .withCsrfToken()
    const id = created.body().id

    ;(await client.delete(`/api/fiber-circuits/${id}`).loginAs(user).withCsrfToken()).assertStatus(204)
    assert.isNull(await FiberCircuit.find(id))

    const again = await client
      .post('/api/fiber-circuits')
      .json({ name: 'Y', source_port: 'Gi0/3', hops: [{ rack_label: 'A', port: '1', connector: 'LC', fiber_type: 'OM4' }] })
      .loginAs(user)
      .withCsrfToken()
    again.assertStatus(201)
  })
})
