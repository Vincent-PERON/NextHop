import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import ModuleSetting from '#models/module_setting'
import { setModuleLicenseCheck } from '#services/modules'

const PASSWORD = 'Un-mot-de-passe-solide-1'

test.group('exploitation — incidents réseau', (group) => {
  group.each.setup(async () => {
    const rollback = await testUtils.db().withGlobalTransaction()
    setModuleLicenseCheck(async (key) => key === 'exploitation')
    await db.from('module_settings').where('id', 1).delete()
    const row = new ModuleSetting()
    row.id = 1
    row.exploitationEnabled = true
    await row.save()
    return async () => {
      setModuleLicenseCheck(null)
      await rollback()
    }
  })
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = (isSuperuser = false) => User.create({ email: `u${uniq()}@exemple.fr`, password: PASSWORD, isSuperuser })
  const operator = async (types = ['network_incident', 'network_change'], actions = ['view', 'add', 'change']) => {
    const u = await mkUser()
    const g = await Group.create({ name: `g${uniq()}` })
    const p = await ObjectPermission.create({ name: `p${uniq()}`, objectTypes: types, actions, constraints: null, enabled: true })
    await g.related('users').attach([u.id])
    await g.related('permissions').attach([p.id])
    return u
  }
  const create = (client: any, user: User, over: object = {}) =>
    client.post('/api/network-incidents').json({ title: 'Coupure du lien fibre principal', started_at: '2026-10-15T06:10:00Z', ...over }).loginAs(user).withCsrfToken()

  test('droits : sans autorisation 403 ; « view » seul = lecture ; suppression réservée aux super-utilisateurs', async ({ client }) => {
    const nobody = await mkUser()
    ;(await client.get('/api/network-incidents').loginAs(nobody)).assertStatus(403)
    const reader = await operator(['network_incident'], ['view'])
    ;(await client.get('/api/network-incidents').loginAs(reader)).assertStatus(200)
    ;(await create(client, reader)).assertStatus(403)
    const op = await operator()
    const id = (await create(client, op)).body().id
    ;(await client.delete(`/api/network-incidents/${id}`).loginAs(op).withCsrfToken()).assertStatus(403)
    ;(await client.delete(`/api/network-incidents/${id}`).loginAs(await mkUser(true)).withCsrfToken()).assertStatus(204)
  })

  test('création : référence, statut « ouvert », début obligatoire', async ({ client, assert }) => {
    const op = await operator()
    const res = await create(client, op, { impact: 'Perte d\'Internet', external_ref: 'FAI-778812' })
    res.assertStatus(201)
    assert.match(res.body().reference, /^INC-\d{4,}$/)
    assert.equal(res.body().status, 'open')
    assert.isNull(res.body().resolved_at)
    ;(await client.post('/api/network-incidents').json({ title: 'Sans début' }).loginAs(op).withCsrfToken()).assertStatus(422)
    ;(await create(client, op, { started_at: 'hier' })).assertStatus(422)
    ;(await create(client, op, { title: 'x' })).assertStatus(422)
  })

  test('résolution : date de fin posée, jamais avant le début ; réouverture efface la fin', async ({ client, assert }) => {
    const op = await operator()
    const inc = (await create(client, op)).body()
    const put = (payload: object) => client.put(`/api/network-incidents/${inc.id}`).json({ title: inc.title, started_at: inc.started_at, ...payload }).loginAs(op).withCsrfToken()

    ;(await put({ status: 'resolved', resolved_at: '2026-10-15T05:00:00Z' })).assertStatus(422)
    const ok = await put({ status: 'resolved', resolved_at: '2026-10-15T13:40:00Z', root_cause: 'Coupure chez l\'opérateur' })
    ok.assertStatus(200)
    assert.equal(ok.body().status, 'resolved')
    assert.equal(new Date(ok.body().resolved_at).toISOString(), '2026-10-15T13:40:00.000Z')
    const reopened = await put({ status: 'open' })
    assert.isNull(reopened.body().resolved_at)
  })

  test('chronologie : événements ajoutés / retirés, journalisés ; l\'événement d\'un autre incident est introuvable', async ({ client, assert }) => {
    const op = await operator()
    const a = (await create(client, op)).body()
    const b = (await create(client, op, { title: 'Autre incident' })).body()
    const ev = await client.post(`/api/network-incidents/${a.id}/events`).json({ occurred_at: '2026-10-15T06:10:00Z', text: 'Perte de la liaison constatée (supervision)' }).loginAs(op).withCsrfToken()
    ev.assertStatus(201)
    ;(await client.post(`/api/network-incidents/${a.id}/events`).json({ occurred_at: 'bientôt', text: 'x ok' }).loginAs(op).withCsrfToken()).assertStatus(422)

    ;(await client.delete(`/api/network-incidents/${b.id}/events/${ev.body().id}`).loginAs(op).withCsrfToken()).assertStatus(404)
    const shown = (await client.get(`/api/network-incidents/${a.id}`).loginAs(op)).body()
    assert.lengthOf(shown.events, 1)
    assert.equal(shown.events[0].text, 'Perte de la liaison constatée (supervision)')
    ;(await client.delete(`/api/network-incidents/${a.id}/events/${ev.body().id}`).loginAs(op).withCsrfToken()).assertStatus(204)
    const log = await db.from('audit_logs').where('entity_type', 'network_incident').orderBy('id', 'desc').first()
    assert.include(JSON.stringify(log.changes), 'event_removed')
  })

  test('actions correctives : ajout, réalisation (date posée), retrait', async ({ client, assert }) => {
    const op = await operator()
    const inc = (await create(client, op)).body()
    const added = await client.post(`/api/network-incidents/${inc.id}/actions`).json({ text: 'Paramétrer le SD-WAN du pare-feu' }).loginAs(op).withCsrfToken()
    added.assertStatus(201)
    assert.equal(added.body().status, 'todo')
    const done = await client.put(`/api/network-incidents/${inc.id}/actions/${added.body().id}`).json({ text: 'Paramétrer le SD-WAN du pare-feu', status: 'done' }).loginAs(op).withCsrfToken()
    assert.equal(done.body().status, 'done')
    assert.isNotNull(done.body().done_at)
    ;(await client.delete(`/api/network-incidents/${inc.id}/actions/${added.body().id}`).loginAs(op).withCsrfToken()).assertStatus(204)
    ;(await client.put(`/api/network-incidents/${inc.id}/actions/999999`).json({ text: 'x ok' }).loginAs(op).withCsrfToken()).assertStatus(404)
  })

  test('fiche : changements rattachés visibles seulement avec le droit de consulter les changements', async ({ client, assert }) => {
    const full = await operator()
    const incidentsOnly = await operator(['network_incident'], ['view'])
    const inc = (await create(client, full)).body()
    ;(await client.post('/api/network-changes').json({ title: 'Bascule vers WAN2', type: 'route', rollback_plan: 'Revenir sur WAN1', status: 'done', incident_id: inc.id }).loginAs(full).withCsrfToken()).assertStatus(201)

    const withChanges = (await client.get(`/api/network-incidents/${inc.id}`).loginAs(full)).body()
    assert.lengthOf(withChanges.changes, 1)
    assert.equal(withChanges.changes[0].title, 'Bascule vers WAN2')
    const without = (await client.get(`/api/network-incidents/${inc.id}`).loginAs(incidentsOnly)).body()
    assert.deepEqual(without.changes, [])
    const list = (await client.get('/api/network-incidents').loginAs(full)).body().data
    assert.equal(list[0].changes_count, 1)
  })

  test('liste : filtre par statut, tri du plus récent, recherche par texte et référence', async ({ client, assert }) => {
    const op = await operator()
    const old = (await create(client, op, { title: 'Panne électrique salle serveurs', started_at: '2026-09-01T10:00:00Z', status: 'resolved', resolved_at: '2026-09-01T12:00:00Z' })).body()
    const recent = (await create(client, op)).body()
    const ids = async (qs: string) => (await client.get(`/api/network-incidents?${qs}`).loginAs(op)).body().data.map((i: any) => i.id)
    assert.deepEqual(await ids(''), [recent.id, old.id])
    assert.deepEqual(await ids('status=open'), [recent.id])
    assert.deepEqual(await ids('q=panne'), [old.id])
  })
})
