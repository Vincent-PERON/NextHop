import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Rack from '#models/rack'
import DeviceRole from '#models/device_role'
import EquipmentKind from '#models/equipment_kind'
import Device from '#models/device'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('hauteur (U) d’un équipement : placement, élévation, occupation de la baie', (group) => {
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

  async function mkSetup() {
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    const rack = await Rack.create({ name: `R${uniq()}`, siteId: site.id, uHeight: 20 })
    const role = await DeviceRole.create({ name: `Ro${uniq()}`, slug: `ro-${uniq()}`, color: '2196f3' })
    // Un équipement 4U (ex. monté avec des rails) ; les autres sont 1U.
    const type = await EquipmentKind.create({ name: `T${uniq()}`, slug: `t-${uniq()}`, category: 'Test' })
    return { site, rack, type, role }
  }

  test('la hauteur de l’équipement détermine le placement occupé : un autre équipement ne peut pas s’intercaler', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['device', 'rack'], actions: ['add', 'change'] }))
    const { site, rack, type, role } = await mkSetup()

    const big = await Device.create({ name: 'Gros', kindId: type.id, uHeight: 4, isFullDepth: false, roleId: role.id, siteId: site.id, rackId: rack.id, position: 5, face: 'front', status: 'active' })

    // U6 à U8 sont couverts par l’équipement de 4U (5..8), donc un autre équipement 1U à U7 doit être refusé.
    const conflict = await client
      .post('/api/devices')
      .json({ kind_id: type.id, u_height: 1, is_full_depth: false, role_id: role.id, site_id: site.id, rack_id: rack.id, position: 7, face: 'front', status: 'active' })
      .loginAs(user)
      .withCsrfToken()
    conflict.assertStatus(422)

    // U9, juste après, reste libre.
    const ok = await client
      .post('/api/devices')
      .json({ kind_id: type.id, u_height: 1, is_full_depth: false, role_id: role.id, site_id: site.id, rack_id: rack.id, position: 9, face: 'front', status: 'active' })
      .loginAs(user)
      .withCsrfToken()
    ok.assertStatus(201)
    void big
  })

  test('l’élévation et l’occupation de la baie reflètent la hauteur de chaque équipement', async ({ client, assert }) => {
    const user = await mkUser() // baie et équipement sont en lecture seule par défaut
    const { site, rack, type, role } = await mkSetup()
    await Device.create({ name: 'Gros', kindId: type.id, uHeight: 4, isFullDepth: false, roleId: role.id, siteId: site.id, rackId: rack.id, position: 5, face: 'front', status: 'active' })

    const elevation = (await client.get(`/api/racks/${rack.id}/elevation`).loginAs(user)).body()
    assert.equal(elevation.devices[0].u_height, 4)

    const list = (await client.get('/api/racks').loginAs(user)).body()
    const row = list.data.find((r: any) => r.id === rack.id)
    assert.equal(row.used_units, 4)
  })
})
