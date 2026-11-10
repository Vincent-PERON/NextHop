import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import ModuleSetting from '#models/module_setting'
import User from '#models/user'
import Site from '#models/site'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('SDA par site', (group) => {
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    // les SDA dépendent du module PABX, désactivé par défaut
    await db.from('module_settings').where('id', 1).delete()
    const row = new ModuleSetting()
    row.id = 1
    row.pabxCircuitEnabled = true
    await row.save()
    return rollback
  })
  group.each.timeout(30_000)
  const uniq = () => Math.random().toString(36).slice(2)

  async function setup() {
    const admin = await User.create({ email: `a${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser: true })
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    return { admin, site }
  }

  test('création, lecture avec le site, plage et chevauchement refusé', async ({ client, assert }) => {
    const { admin, site } = await setup()
    const post = (b: object) => client.post('/api/sda-numbers').loginAs(admin).withCsrfToken().json(b)
    const ok = await post({ site_id: site.id, number: '04 72 00 00 00', range_end: '04 72 00 00 09', label: 'Standard' })
    ok.assertStatus(201)
    assert.equal(ok.body().site.name, site.name)
    ;(await post({ site_id: site.id, number: '0472000005' })).assertStatus(422) // chevauche la plage
    ;(await post({ site_id: site.id, number: '04 72 00 00 10', range_end: '04 72 00 00 05' })).assertStatus(422) // fin < début
    ;(await post({ site_id: site.id, number: '04 72 00 00 10' })).assertStatus(201)
    const list = await client.get(`/api/sda-numbers?site_id=${site.id}`).loginAs(admin)
    assert.lengthOf(list.body().data, 2)
  })

  test('lecture seule par défaut : un utilisateur sans droit ne peut pas ajouter', async ({ client }) => {
    const { site } = await setup()
    const user = await User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser: false })
    ;(await client.get('/api/sda-numbers').loginAs(user)).assertStatus(200)
    ;(await client.post('/api/sda-numbers').loginAs(user).withCsrfToken().json({ site_id: site.id, number: '0472000000' })).assertStatus(403)
  })
})
