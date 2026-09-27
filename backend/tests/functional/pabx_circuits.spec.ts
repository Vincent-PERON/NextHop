import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import PabxCircuit from '#models/pabx_circuit'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('circuits PABX (rocades téléphoniques)', (group) => {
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
    ;(await client.get('/api/pabx-circuits').loginAs(user)).assertStatus(200)
  })

  test('sans le droit « add » : création refusée (403)', async ({ client }) => {
    const user = await mkUser()
    const res = await client
      .post('/api/pabx-circuits')
      .json({ name: 'Bureau 210', pabx_port: '2/1/4', equipment_type: 'analog_phone', hops: [{ rack_label: 'A', port: '23' }] })
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(403)
  })

  test('avec le droit : crée un circuit avec plusieurs rocades en texte libre, dans l’ordre', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['pabx_circuit'], actions: ['add', 'change', 'delete'] }))

    const res = await client
      .post('/api/pabx-circuits')
      .json({
        name: 'Bureau 210',
        pabx_port: '2/1/4',
        endpoint_label: 'Prise murale bureau 210',
        equipment_type: 'digital_phone',
        hops: [
          { rack_label: 'A', port: '23' },
          { rack_label: 'E', port: '18' },
        ],
      })
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(201)
    const body = res.body()
    assert.equal(body.equipment_type, 'digital_phone')
    assert.equal(body.hops.length, 2)
    assert.equal(body.hops[0].position, 1)
    assert.equal(body.hops[0].rack_label, 'A')
    assert.equal(body.hops[0].port, '23')
    assert.equal(body.hops[1].rack_label, 'E')
    assert.equal(body.hops[1].port, '18')

    const got = (await client.get(`/api/pabx-circuits/${body.id}`).loginAs(user)).body()
    assert.equal(got.hops.length, 2)
  })

  test('type d’équipement invalide : rejeté (422)', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['pabx_circuit'], actions: ['add'] }))
    const res = await client
      .post('/api/pabx-circuits')
      .json({ name: 'X', pabx_port: '2/1/4', equipment_type: 'fax_machine', hops: [] })
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(422)
  })

  test('baie qui n’existe pas dans l’inventaire : acceptée quand même (texte libre, non vérifié)', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['pabx_circuit'], actions: ['add'] }))
    const res = await client
      .post('/api/pabx-circuits')
      .json({ name: 'X', pabx_port: '2/1/4', equipment_type: 'ibs_beacon', hops: [{ rack_label: 'Baie fantôme', port: '1' }] })
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(201)
  })

  test('même rocade utilisée deux fois dans le même circuit : rejeté (422)', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['pabx_circuit'], actions: ['add'] }))
    const res = await client
      .post('/api/pabx-circuits')
      .json({ name: 'X', pabx_port: '2/1/4', equipment_type: 'analog_phone', hops: [{ rack_label: 'A', port: '1' }, { rack_label: 'A', port: '1' }] })
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(422)
  })

  test('rocade déjà utilisée par un autre circuit : rejeté (422)', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['pabx_circuit'], actions: ['add', 'change'] }))
    const first = await client
      .post('/api/pabx-circuits')
      .json({ name: 'Premier', pabx_port: '2/1/1', equipment_type: 'analog_phone', hops: [{ rack_label: 'A', port: '5' }] })
      .loginAs(user)
      .withCsrfToken()
    first.assertStatus(201)

    const clash = await client
      .post('/api/pabx-circuits')
      .json({ name: 'Second', pabx_port: '2/1/2', equipment_type: 'analog_phone', hops: [{ rack_label: 'A', port: '5' }] })
      .loginAs(user)
      .withCsrfToken()
    clash.assertStatus(422)

    // Insensible à la casse : « a » et « A » désignent la même rocade.
    const clashCase = await client
      .post('/api/pabx-circuits')
      .json({ name: 'Third', pabx_port: '2/1/6', equipment_type: 'analog_phone', hops: [{ rack_label: 'a', port: '5' }] })
      .loginAs(user)
      .withCsrfToken()
    clashCase.assertStatus(422)

    // Mais le même port reste modifiable sur le circuit qui le détient déjà (pas d'auto-conflit).
    const selfUpdate = await client
      .put(`/api/pabx-circuits/${first.body().id}`)
      .json({ name: 'Premier (renommé)', pabx_port: '2/1/1', equipment_type: 'analog_phone', hops: [{ rack_label: 'A', port: '5' }] })
      .loginAs(user)
      .withCsrfToken()
    selfUpdate.assertStatus(200)
    assert.equal(selfUpdate.body().name, 'Premier (renommé)')
  })

  test('suppression du circuit : les rocades disparaissent avec lui, le port redevient libre', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['pabx_circuit'], actions: ['add', 'delete'] }))
    const created = await client
      .post('/api/pabx-circuits')
      .json({ name: 'X', pabx_port: '2/1/4', equipment_type: 'analog_phone', hops: [{ rack_label: 'A', port: '1' }] })
      .loginAs(user)
      .withCsrfToken()
    const id = created.body().id

    ;(await client.delete(`/api/pabx-circuits/${id}`).loginAs(user).withCsrfToken()).assertStatus(204)
    assert.isNull(await PabxCircuit.find(id))

    const again = await client
      .post('/api/pabx-circuits')
      .json({ name: 'Y', pabx_port: '2/1/5', equipment_type: 'analog_phone', hops: [{ rack_label: 'A', port: '1' }] })
      .loginAs(user)
      .withCsrfToken()
    again.assertStatus(201)
  })
})
