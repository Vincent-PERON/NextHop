import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Site from '#models/site'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import EquipmentKind from '#models/equipment_kind'
import { slugify } from '#services/text'
import { KIND_CATEGORIES, MANUFACTURERS, ROLE_CATEGORIES, syncEquipmentCatalog, syncManufacturers } from '#services/equipment_catalog'

const count = (c: Record<string, { items: string[] }>) => Object.values(c).reduce((n, { items }) => n + items.length, 0)

// Chaque test s'exécute dans une transaction annulée : la base de développement n'est pas modifiée.
test.group('référentiels types / rôles d\'équipement', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = () => User.create({ email: `u${uniq()}@exemple.fr`, password: 'Un-mot-de-passe-solide-1', isSuperuser: true, isActive: true, mustChangeCredentials: false })

  test('le seed crée tous les types et rôles, classés par catégorie, sans doublon à la relance', async ({ assert }) => {
    await EquipmentKind.query().delete()
    await syncEquipmentCatalog(db.connection())
    assert.equal(Number((await EquipmentKind.query().count('* as n').first())!.$extras.n), count(KIND_CATEGORIES))
    const switchKind = await EquipmentKind.findByOrFail('slug', 'switch')
    assert.equal(switchKind.category, 'Réseau')
    const ups = await EquipmentKind.findByOrFail('slug', 'onduleur-ups')
    assert.equal(ups.category, 'Énergie')

    const again = await syncEquipmentCatalog(db.connection())
    assert.deepEqual(again, { kinds: 0, roles: 0 })
    assert.equal(Number((await EquipmentKind.query().count('* as n').first())!.$extras.n), count(KIND_CATEGORIES))

    const hyper = await DeviceRole.findByOrFail('slug', 'hyperviseur')
    assert.equal(hyper.category, 'Serveurs et services')
    assert.isAtLeast(Number((await DeviceRole.query().whereIn('category', Object.keys(ROLE_CATEGORIES)).count('* as n').first())!.$extras.n), count(ROLE_CATEGORIES))
  })

  test('une valeur personnalisée n\'est jamais écrasée par une relance du seed', async ({ assert }) => {
    await syncEquipmentCatalog(db.connection())
    await EquipmentKind.query().where('slug', 'switch').update({ name: 'Commutateur', color: '123456', category: 'Mon réseau' })
    // Rôle existant sans catégorie : la catégorie est renseignée, le reste (nom, couleur) est conservé.
    await DeviceRole.query().where('slug', 'spine').update({ name: 'Spine perso', color: 'abcdef', category: null })
    await syncEquipmentCatalog(db.connection())
    const kind = await EquipmentKind.findByOrFail('slug', 'switch')
    assert.deepInclude(kind.serialize(), { name: 'Commutateur', color: '123456', category: 'Mon réseau' })
    const role = await DeviceRole.findByOrFail('slug', 'spine')
    assert.deepInclude(role.serialize(), { name: 'Spine perso', color: 'abcdef', category: 'Réseau' })
    await DeviceRole.query().where('slug', 'spine').update({ category: 'Ma catégorie' })
    await syncEquipmentCatalog(db.connection())
    assert.equal((await DeviceRole.findByOrFail('slug', 'spine')).category, 'Ma catégorie')
  })

  test('API : liste filtrée par catégorie, création et validation d\'un type', async ({ client, assert }) => {
    await syncEquipmentCatalog(db.connection())
    const user = await mkUser()
    const list = await client.get('/api/equipment-kinds').qs({ category: 'Énergie', per_page: 100 }).loginAs(user)
    list.assertStatus(200)
    assert.deepEqual(list.body().data.map((k: any) => k.name).sort(), [...KIND_CATEGORIES['Énergie'].items].sort())

    const created = await client.post('/api/equipment-kinds').loginAs(user).withCsrfToken().json({ name: `Type ${uniq()}`, category: 'Test', color: '112233' })
    created.assertStatus(201)
    assert.equal(created.body().category, 'Test')
    const noCategory = await client.post('/api/equipment-kinds').loginAs(user).withCsrfToken().json({ name: `Type ${uniq()}`, color: '112233' })
    noCategory.assertStatus(422)
  })

  test('un équipement porte type, rôle et statut distincts (préproduction, test / lab acceptés)', async ({ client, assert }) => {
    await syncEquipmentCatalog(db.connection())
    const user = await mkUser()
    const site = await Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
    const manufacturer = await Manufacturer.findByOrFail('slug', 'cisco')
    const kind = await EquipmentKind.findByOrFail('slug', 'pare-feu')
    const role = await DeviceRole.findByOrFail('slug', 'pare-feu-perimetrique')

    for (const status of ['preproduction', 'lab', 'inventory']) {
      const res = await client
        .post('/api/devices')
        .loginAs(user)
        .withCsrfToken()
        .json({ name: `D${uniq()}`, kind_id: kind.id, manufacturer_id: manufacturer.id, u_height: 2, role_id: role.id, site_id: site.id, status })
      res.assertStatus(201)
      assert.equal(res.body().status, status)
      assert.equal(res.body().kind.slug, 'pare-feu')
      assert.equal(res.body().manufacturer.slug, 'cisco')
      assert.equal(res.body().u_height, 2)
      assert.equal(res.body().is_full_depth, true)
      assert.equal(res.body().role.slug, 'pare-feu-perimetrique')
    }
    const filtered = await client.get('/api/devices').qs({ kind_id: kind.id }).loginAs(user)
    assert.equal(filtered.body().data.length, 3)
    const bad = await client
      .post('/api/devices')
      .loginAs(user)
      .withCsrfToken()
      .json({ kind_id: kind.id, role_id: role.id, site_id: site.id, status: 'spare' })
    bad.assertStatus(422)
    // Le type est obligatoire.
    const noKind = await client.post('/api/devices').loginAs(user).withCsrfToken().json({ role_id: role.id, site_id: site.id, status: 'active' })
    noKind.assertStatus(422)
  })

  test('fabricants : seed sans doublon, valeurs existantes conservées, relance sans effet', async ({ assert }) => {
    const slugs = MANUFACTURERS.map(([name]) => slugify(name))
    assert.equal(new Set(slugs).size, slugs.length, 'deux fabricants de la liste partagent le même slug')

    await Manufacturer.query().whereIn('slug', slugs).whereNotIn('id', db.from('devices').whereNotNull('manufacturer_id').select('manufacturer_id')).delete()
    await Manufacturer.updateOrCreate({ slug: 'cisco' }, { name: 'Cisco', description: 'Ma description' })
    await syncManufacturers(db.connection())
    assert.equal((await Manufacturer.findByOrFail('slug', 'cisco')).description, 'Ma description')
    await Manufacturer.query().where('slug', 'fortinet').update({ name: 'Fortinet FR', description: 'Perso' })

    assert.equal(await syncManufacturers(db.connection()), 0)
    const fortinet = await Manufacturer.findByOrFail('slug', 'fortinet')
    assert.deepInclude(fortinet.serialize(), { name: 'Fortinet FR', description: 'Perso' })
    assert.equal(Number((await Manufacturer.query().whereIn('slug', slugs).count('* as n').first())!.$extras.n), slugs.length)
  })
})
