import { test } from '@japa/runner'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Rack from '#models/rack'

const PASSWORD = 'Un-mot-de-passe-solide-1'
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)

test.group('photos de baie', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = () => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser: false })
  const grant = async (user: User, actions: string[]) => {
    const perm = await ObjectPermission.create({ name: `p${uniq()}`, objectTypes: ['rack'], actions, constraints: null, enabled: true })
    const g = await Group.create({ name: `g${uniq()}` })
    await g.related('users').attach([user.id])
    await g.related('permissions').attach([perm.id])
  }
  const mkRack = async () => {
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    return Rack.create({ name: `B${uniq()}`, siteId: site.id, status: 'active', uHeight: 42 } as any)
  }
  const file = (name: string, content: Buffer | string) => {
    const p = join(mkdtempSync(join(tmpdir(), 'nexthop-test-')), name)
    writeFileSync(p, content)
    return p
  }

  test('ajout, liste, lecture et suppression d\'une photo', async ({ client, assert }) => {
    const user = await mkUser()
    await grant(user, ['change'])
    const rack = await mkRack()

    ;(await client.post(`/api/racks/${rack.id}/photos`).file('images', file('a.png', TINY_PNG)).loginAs(user).withCsrfToken()).assertStatus(201)
    const list = await client.get(`/api/racks/${rack.id}/photos`).loginAs(user)
    list.assertStatus(200)
    assert.lengthOf(list.body(), 1)
    const id = list.body()[0].id

    const img = await client.get(`/api/racks/${rack.id}/photos/${id}`).loginAs(user)
    img.assertStatus(200)
    assert.equal(img.header('content-type'), 'image/png')

    ;(await client.delete(`/api/racks/${rack.id}/photos/${id}`).loginAs(user).withCsrfToken()).assertStatus(200)
    assert.lengthOf((await client.get(`/api/racks/${rack.id}/photos`).loginAs(user)).body(), 0)
  })

  test('un fichier qui n\'est pas une image est refusé', async ({ client }) => {
    const user = await mkUser()
    await grant(user, ['change'])
    const rack = await mkRack()
    ;(await client.post(`/api/racks/${rack.id}/photos`).file('images', file('x.png', "ceci n'est pas une image")).loginAs(user).withCsrfToken()).assertStatus(422)
  })

  test('sans droit de modification : lecture seule', async ({ client }) => {
    const user = await mkUser()
    const rack = await mkRack()
    ;(await client.post(`/api/racks/${rack.id}/photos`).file('images', file('a.png', TINY_PNG)).loginAs(user).withCsrfToken()).assertStatus(403)
    ;(await client.get(`/api/racks/${rack.id}/photos`).loginAs(user)).assertStatus(200)
  })
})
