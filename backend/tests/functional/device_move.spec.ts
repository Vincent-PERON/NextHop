import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Rack from '#models/rack'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import DeviceType from '#models/device_type'
import Device from '#models/device'
import AuditLog from '#models/audit_log'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('device move (glisser-déposer dans la vue élévation)', (group) => {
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

  async function mkRackWithDevice(position: number) {
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    const rack = await Rack.create({ name: `R${uniq()}`, siteId: site.id, uHeight: 20 })
    const manufacturer = await Manufacturer.create({ name: `M${uniq()}`, slug: `m-${uniq()}` })
    const role = await DeviceRole.create({ name: `Ro${uniq()}`, slug: `ro-${uniq()}`, color: '2196f3' })
    const type = await DeviceType.create({ manufacturerId: manufacturer.id, model: `T${uniq()}`, slug: `t-${uniq()}`, uHeight: 2, isFullDepth: false })
    const device = await Device.create({
      name: `D${uniq()}`,
      deviceTypeId: type.id,
      roleId: role.id,
      siteId: site.id,
      rackId: rack.id,
      position,
      face: 'front',
      status: 'active',
    })
    return { site, rack, type, role, device }
  }

  test('sans le droit de modifier : refusé (403)', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['device'], actions: ['view'] }))
    const { device } = await mkRackWithDevice(1)
    const res = await client.put(`/api/devices/${device.id}/move`).json({ position: 5, face: 'front' }).loginAs(user).withCsrfToken()
    res.assertStatus(403)
  })

  test('avec le droit : déplace l’équipement et journalise le changement', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['device'], actions: ['view', 'change'] }))
    const { device } = await mkRackWithDevice(1)

    const res = await client.put(`/api/devices/${device.id}/move`).json({ position: 5, face: 'rear' }).loginAs(user).withCsrfToken()
    res.assertStatus(200)
    await device.refresh()
    assert.equal(Number(device.position), 5)
    assert.equal(device.face, 'rear')

    const log = await AuditLog.query().where('entity_type', 'device').where('entity_id', device.id).where('action', 'update').orderBy('id', 'desc').firstOrFail()
    const diff = log.changes as any
    assert.property(diff.diff, 'position')
  })

  test('emplacement déjà occupé par un autre équipement : rejeté (422), rien ne change', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['device'], actions: ['view', 'change'] }))
    const { rack, type, role, site, device } = await mkRackWithDevice(1)
    const other = await Device.create({ name: 'Autre', deviceTypeId: type.id, roleId: role.id, siteId: site.id, rackId: rack.id, position: 10, face: 'front', status: 'active' })

    const res = await client.put(`/api/devices/${device.id}/move`).json({ position: 10, face: 'front' }).loginAs(user).withCsrfToken()
    res.assertStatus(422)
    await device.refresh()
    assert.equal(Number(device.position), 1)
    void other
  })

  test('hors des limites de la baie : rejeté (422)', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['device'], actions: ['view', 'change'] }))
    const { device } = await mkRackWithDevice(1)
    const res = await client.put(`/api/devices/${device.id}/move`).json({ position: 25, face: 'front' }).loginAs(user).withCsrfToken()
    res.assertStatus(422)
  })
})
