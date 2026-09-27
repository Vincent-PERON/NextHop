import { test } from '@japa/runner'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import DeviceType from '#models/device_type'
import Device from '#models/device'
import DeviceImage from '#models/device_image'

const PASSWORD = 'Un-mot-de-passe-solide-1'
// PNG 1x1 valide (magic bytes réels : la détection du type est faite sur le contenu, pas sur le nom de fichier)
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)

test.group('device images', (group) => {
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

  async function mkDevice() {
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    const manufacturer = await Manufacturer.create({ name: `M${uniq()}`, slug: `m-${uniq()}` })
    const role = await DeviceRole.create({ name: `R${uniq()}`, slug: `r-${uniq()}`, color: '2196f3' })
    const type = await DeviceType.create({ manufacturerId: manufacturer.id, model: `T${uniq()}`, slug: `t-${uniq()}`, uHeight: 1, isFullDepth: false })
    return Device.create({ name: `D${uniq()}`, deviceTypeId: type.id, roleId: role.id, siteId: site.id, status: 'active' })
  }

  const pngPath = () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexthop-test-'))
    const file = join(dir, 'photo.png')
    writeFileSync(file, TINY_PNG)
    return file
  }
  const textPath = () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexthop-test-'))
    const file = join(dir, 'notes.png') // extension trompeuse : le contenu n'est pas une image
    writeFileSync(file, 'ceci n\'est pas une image')
    return file
  }

  test('lecture seule par défaut : un utilisateur sans autorisation voit quand même la photo', async ({ client, assert }) => {
    const admin = await mkUser()
    await grant(admin, await mkPerm({ types: ['device'], actions: ['change'] }))
    const device = await mkDevice()
    ;(await client.put(`/api/devices/${device.id}/image/front`).file('image', pngPath()).loginAs(admin).withCsrfToken()).assertStatus(200)

    const viewer = await mkUser() // aucune autorisation
    const res = await client.get(`/api/devices/${device.id}/image/front`).loginAs(viewer)
    res.assertStatus(200)
    assert.equal(res.response.headers['content-type'], 'image/png')
  })

  test('sans le droit de modifier : upload refusé (403)', async ({ client }) => {
    const user = await mkUser() // la consultation est en lecture seule par défaut, mais pas la modification
    const device = await mkDevice()
    const res = await client
      .put(`/api/devices/${device.id}/image/front`)
      .file('image', pngPath())
      .loginAs(user)
      .withCsrfToken()
    res.assertStatus(403)
  })

  test("avec le droit : upload accepté, servi avec le bon type, puis retirable", async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['device'], actions: ['change'] }))
    const device = await mkDevice()

    const up = await client.put(`/api/devices/${device.id}/image/front`).file('image', pngPath()).loginAs(user).withCsrfToken()
    up.assertStatus(200)

    const stored = await DeviceImage.query().where('device_id', device.id).where('face', 'front').firstOrFail()
    assert.equal(stored.mime, 'image/png')
    assert.isAbove(stored.size, 0)

    const got = await client.get(`/api/devices/${device.id}/image/front`).loginAs(user)
    got.assertStatus(200)
    assert.equal(got.response.headers['content-type'], 'image/png')

    const missing = await client.get(`/api/devices/${device.id}/image/rear`).loginAs(user)
    missing.assertStatus(404)

    const del = await client.delete(`/api/devices/${device.id}/image/front`).loginAs(user).withCsrfToken()
    del.assertStatus(200)
    const after = await client.get(`/api/devices/${device.id}/image/front`).loginAs(user)
    after.assertStatus(404)
  })

  test('fichier dont le contenu ne correspond pas à une image : rejeté (422), quelle que soit son extension', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['device'], actions: ['change'] }))
    const device = await mkDevice()
    const res = await client.put(`/api/devices/${device.id}/image/front`).file('image', textPath()).loginAs(user).withCsrfToken()
    res.assertStatus(422)
  })

  test('face inconnue : 404', async ({ client }) => {
    const user = await mkUser()
    await grant(user, await mkPerm({ types: ['device'], actions: ['change'] }))
    const device = await mkDevice()
    const res = await client.put(`/api/devices/${device.id}/image/side`).file('image', pngPath()).loginAs(user).withCsrfToken()
    res.assertStatus(404)
  })
})
