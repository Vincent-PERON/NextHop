import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import CompanySetting from '#models/company_setting'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('société (nom et coordonnées)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (isSuperuser: boolean) => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser })

  test('lecture ouverte à tout utilisateur connecté, écriture réservée aux super-utilisateurs', async ({ client }) => {
    const user = await mkUser(false)
    ;(await client.get('/api/company').loginAs(user)).assertStatus(200)
    ;(await client.put('/api/admin/company').loginAs(user).withCsrfToken().json({ name: 'Pirate' })).assertStatus(403)
    ;(await client.get('/api/company')).assertStatus(401)
  })

  test('enregistrement, relecture, champ vidé effacé, e-mail contrôlé', async ({ client, assert }) => {
    const admin = await mkUser(true)
    const body = { name: 'ACME SAS', address: '1 rue de la Paix\nBât. B', postal_code: '35000', city: 'Rennes', country: 'France', phone: '02 99 00 00 00', email: 'contact@acme.fr', website: 'https://acme.fr', registration: 'SIRET 123 456 789 00012' }
    const put = await client.put('/api/admin/company').loginAs(admin).withCsrfToken().json(body)
    put.assertStatus(200)
    assert.equal(put.body().name, 'ACME SAS')
    assert.equal(put.body().address, '1 rue de la Paix\nBât. B')

    const get = await client.get('/api/company').loginAs(await mkUser(false))
    get.assertStatus(200)
    assert.equal(get.body().city, 'Rennes')

    const cleared = await client.put('/api/admin/company').loginAs(admin).withCsrfToken().json({ ...body, phone: '   ', website: null })
    cleared.assertStatus(200)
    assert.isNull(cleared.body().phone)
    assert.isNull(cleared.body().website)
    assert.equal((await CompanySetting.findOrFail(1)).name, 'ACME SAS')

    ;(await client.put('/api/admin/company').loginAs(admin).withCsrfToken().json({ ...body, email: 'pas-un-email' })).assertStatus(422)
  })

  test('sans paramétrage : tous les champs à null', async ({ client, assert }) => {
    await CompanySetting.query().delete()
    const res = await client.get('/api/company').loginAs(await mkUser(false))
    res.assertStatus(200)
    const { has_logo: hasLogo, logo_version: version, ...fields } = res.body()
    assert.deepEqual(Object.values(fields), Array(9).fill(null))
    assert.isFalse(hasLogo)
    assert.isNull(version)
  })
})
