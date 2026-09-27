import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('outil recherche de fabricant MAC', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const mkUser = () => User.create({ email: `u${Math.random().toString(36).slice(2)}@exemple.fr`, password: PASSWORD, isSuperuser: false })

  test('accessible à tout utilisateur actif, sans autorisation particulière', async ({ client, assert }) => {
    const user = await mkUser()
    const res = await client.get('/api/tools/mac-vendor').qs({ mac: 'E8:0A:B9:11:22:33' }).loginAs(user)
    res.assertStatus(200)
    assert.equal(res.body().vendor, 'Cisco Systems, Inc')
  })

  test('adresse manquante ou invalide : 422', async ({ client }) => {
    const user = await mkUser()
    ;(await client.get('/api/tools/mac-vendor').loginAs(user)).assertStatus(422)
    ;(await client.get('/api/tools/mac-vendor').qs({ mac: 'pas une mac' }).loginAs(user)).assertStatus(422)
  })
})
