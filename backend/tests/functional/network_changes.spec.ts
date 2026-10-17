import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import Site from '#models/site'
import Manufacturer from '#models/manufacturer'
import DeviceRole from '#models/device_role'
import DeviceType from '#models/device_type'
import Device from '#models/device'
import ModuleSetting from '#models/module_setting'
import NetworkChange from '#models/network_change'
import { setModuleLicenseCheck } from '#services/modules'

const PASSWORD = 'Un-mot-de-passe-solide-1'
const PLAN = 'Rebasculer la route par défaut vers WAN1 : `config router static / edit 1 / set device wan1`.'

test.group('exploitation — registre des modifications réseau', (group) => {
  let rollback: () => Promise<void>
  group.each.setup(async () => {
    rollback = await testUtils.db().withGlobalTransaction()
    // licence et interrupteur du module : simulés (une licence signée ne se fabrique pas dans un test)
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
  const mkUser = (isSuperuser = false) => User.create({ email: `u${uniq()}@exemple.fr`, firstName: 'Alice', lastName: 'Martin', password: PASSWORD, isSuperuser })
  const mkPerm = (actions: string[], constraints: unknown = null) =>
    ObjectPermission.create({ name: `p${uniq()}`, objectTypes: ['network_change', 'network_incident'], actions, constraints, enabled: true })
  const grant = async (user: User, perm: ObjectPermission) => {
    const g = await Group.create({ name: `g${uniq()}` })
    await g.related('users').attach([user.id])
    await g.related('permissions').attach([perm.id])
  }
  const operator = async (actions = ['view', 'add', 'change'], constraints: unknown = null) => {
    const u = await mkUser()
    await grant(u, await mkPerm(actions, constraints))
    return u
  }
  const mkSite = () => Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
  const mkDevice = async (siteId: number, name = `FW-${uniq()}`) => {
    const m = await Manufacturer.create({ name: `M${uniq()}`, slug: `m-${uniq()}` })
    const role = await DeviceRole.create({ name: `Ro${uniq()}`, slug: `ro-${uniq()}`, color: '2196f3' })
    const type = await DeviceType.create({ manufacturerId: m.id, model: `T${uniq()}`, slug: `t-${uniq()}`, uHeight: 1, isFullDepth: false })
    return Device.create({ name, deviceTypeId: type.id, roleId: role.id, siteId, status: 'active' })
  }
  const body = (over: Record<string, unknown> = {}) => ({ title: 'Bascule de la route par défaut vers WAN2', type: 'route', rollback_plan: PLAN, ...over })
  const post = (client: any, user: User, payload: object) => client.post('/api/network-changes').json(payload).loginAs(user).withCsrfToken()
  const status = (client: any, user: User, id: number, payload: object) => client.post(`/api/network-changes/${id}/status`).json(payload).loginAs(user).withCsrfToken()

  test('module désactivé ou sans licence : tout est refusé, même pour un super-utilisateur', async ({ client }) => {
    const admin = await mkUser(true)
    ;(await client.get('/api/network-changes').loginAs(admin)).assertStatus(200)
    await db.from('module_settings').where('id', 1).update({ exploitation_enabled: false })
    ;(await client.get('/api/network-changes').loginAs(admin)).assertStatus(403)
    ;(await post(client, admin, body())).assertStatus(403)
    await db.from('module_settings').where('id', 1).update({ exploitation_enabled: true })
    setModuleLicenseCheck(async () => false)
    ;(await client.get('/api/network-changes').loginAs(admin)).assertStatus(403)
    ;(await client.get('/api/network-incidents').loginAs(admin)).assertStatus(403)
  })

  test('la consultation n\'est pas accordée d\'office : sans autorisation 403, avec « view » seulement lecture', async ({ client }) => {
    const nobody = await mkUser()
    ;(await client.get('/api/network-changes').loginAs(nobody)).assertStatus(403)
    ;(await post(client, nobody, body())).assertStatus(403)

    const reader = await operator(['view'])
    ;(await client.get('/api/network-changes').loginAs(reader)).assertStatus(200)
    ;(await post(client, reader, body())).assertStatus(403)
  })

  test('déclaration : référence, auteur (nom sans e-mail), équipements, statut « planifié »', async ({ client, assert }) => {
    const user = await operator()
    const site = await mkSite()
    const fw = await mkDevice(site.id, 'FW-BRS-01')
    const sw = await mkDevice(site.id, 'SW-CORE-01')
    const res = await post(client, user, body({ site_id: site.id, device_ids: [fw.id, sw.id], external_ref: 'TKT-4521', other_targets: 'Routeur FAI' }))
    res.assertStatus(201)
    const c = res.body()
    assert.match(c.reference, /^CHG-\d{4,}$/)
    assert.equal(c.status, 'planned')
    assert.equal(c.reason, 'planned')
    assert.isNull(c.performed_at)
    assert.equal(c.author.name, 'Alice Martin')
    assert.notProperty(c.author, 'email')
    assert.sameMembers(c.devices.map((d: any) => d.name), ['FW-BRS-01', 'SW-CORE-01'])
    assert.equal(c.site.id, site.id)
    assert.equal(c.external_ref, 'TKT-4521')
  })

  test('le plan de retour arrière, le titre et le type sont obligatoires ; type et statut inconnus refusés', async ({ client }) => {
    const user = await operator()
    ;(await post(client, user, { title: 'Sans plan', type: 'route' })).assertStatus(422)
    ;(await post(client, user, body({ rollback_plan: '  ' }))).assertStatus(422)
    ;(await post(client, user, body({ title: 'ab' }))).assertStatus(422)
    ;(await post(client, user, body({ type: 'magie' }))).assertStatus(422)
    ;(await post(client, user, body({ status: 'rolled_back' }))).assertStatus(422)
    ;(await post(client, user, body({ planned_for: 'demain' }))).assertStatus(422)
  })

  test('déclaré « réalisé » : date de réalisation posée (maintenant, ou celle indiquée)', async ({ client, assert }) => {
    const user = await operator()
    const a = (await post(client, user, body({ status: 'done' }))).body()
    assert.equal(a.status, 'done')
    assert.isNotNull(a.performed_at)
    const b = (await post(client, user, body({ status: 'done', performed_at: '2026-10-15T08:30:00+02:00' }))).body()
    assert.equal(new Date(b.performed_at).toISOString(), '2026-10-15T06:30:00.000Z')
  })

  test('rattaché à un incident : le motif devient « incident » ; incident ou équipement inconnu refusé', async ({ client, assert }) => {
    const user = await operator()
    const inc = (await client.post('/api/network-incidents').json({ title: 'Coupure fibre FAI', started_at: '2026-10-15T06:10:00Z' }).loginAs(user).withCsrfToken()).body()
    const res = await post(client, user, body({ incident_id: inc.id, reason: 'planned' }))
    res.assertStatus(201)
    assert.equal(res.body().reason, 'incident')
    assert.equal(res.body().incident.id, inc.id)
    ;(await post(client, user, body({ incident_id: 999999 }))).assertStatus(422)
    ;(await post(client, user, body({ device_ids: [999999] }))).assertStatus(422)
  })

  test('les secrets sont refusés dans les commandes et configurations (lignes indiquées, jamais la valeur) ; masqués, ils passent', async ({ client, assert }) => {
    const user = await operator()
    const bad = await post(client, user, body({ commands: 'config vpn ipsec phase1-interface\n set psksecret ENC SuperSecretValue123\nend' }))
    bad.assertStatus(422)
    assert.include(bad.body().message, 'ligne 2')
    assert.notInclude(JSON.stringify(bad.body()), 'SuperSecretValue123')
    ;(await post(client, user, body({ config_before: 'enable secret 5 $1$abc$def' }))).assertStatus(422)
    ;(await post(client, user, body({ config_after: 'set passwd hunter2' }))).assertStatus(422)
    assert.equal(await NetworkChange.query().count('* as n').then((r) => Number(r[0].$extras.n)), 0, 'rien n\'est enregistré')

    const ok = await post(client, user, body({ commands: 'config vpn ipsec phase1-interface\n set psksecret ***\nend', config_before: 'set device wan1', config_after: 'set device wan2' }))
    ok.assertStatus(201)
  })

  test('modification : champs modifiables, auteur et statut inchangés ; l\'audit garde l\'avant / après', async ({ client, assert }) => {
    const author = await operator()
    const other = await operator()
    const id = (await post(client, author, body())).body().id
    const res = await client.put(`/api/network-changes/${id}`).json(body({ title: 'Bascule vers WAN2 (ajustée)', description: 'Détail', status: 'done' })).loginAs(other).withCsrfToken()
    res.assertStatus(200)
    assert.equal(res.body().title, 'Bascule vers WAN2 (ajustée)')
    assert.equal(res.body().status, 'planned', 'le statut ne se change pas par la modification')
    assert.equal(res.body().author.id, author.id)
    const log = await db.from('audit_logs').where('entity_type', 'network_change').where('action', 'update').orderBy('id', 'desc').first()
    assert.equal(log.user_id, other.id)
    assert.include(JSON.stringify(log.changes), 'Bascule vers WAN2 (ajustée)')
  })

  test('statuts : planifié → réalisé ; réalisé → retour arrière (motif obligatoire) ; transitions invalides refusées', async ({ client, assert }) => {
    const user = await operator()
    const id = (await post(client, user, body())).body().id

    ;(await status(client, user, id, { status: 'rolled_back', note: 'test' })).assertStatus(409) // pas encore réalisé
    const done = await status(client, user, id, { status: 'done', at: '2026-10-15T07:00:00Z' })
    done.assertStatus(200)
    assert.equal(done.body().status, 'done')
    assert.equal(new Date(done.body().performed_at).toISOString(), '2026-10-15T07:00:00.000Z')

    ;(await status(client, user, id, { status: 'rolled_back' })).assertStatus(422) // motif obligatoire
    ;(await status(client, user, id, { status: 'rolled_back', note: 'ok' })).assertStatus(422) // motif trop court
    const back = await status(client, user, id, { status: 'rolled_back', note: 'Le FAI a rétabli le lien 1.' })
    back.assertStatus(200)
    assert.equal(back.body().status, 'rolled_back')
    assert.isNotNull(back.body().rolled_back_at)
    assert.equal(back.body().status_note, 'Le FAI a rétabli le lien 1.')
    ;(await status(client, user, id, { status: 'done' })).assertStatus(409)
  })

  test('annulation : motif obligatoire ; un changement clos est figé (modification refusée)', async ({ client }) => {
    const user = await operator()
    const id = (await post(client, user, body())).body().id
    ;(await status(client, user, id, { status: 'cancelled' })).assertStatus(422)
    ;(await status(client, user, id, { status: 'cancelled', note: 'Remplacé par CHG-0150.' })).assertStatus(200)
    ;(await client.put(`/api/network-changes/${id}`).json(body({ title: 'Tentative' })).loginAs(user).withCsrfToken()).assertStatus(409)
    ;(await status(client, user, id, { status: 'done' })).assertStatus(409)
  })

  test('le changement de statut exige le droit « change »', async ({ client }) => {
    const adder = await operator(['view', 'add'])
    const id = (await post(client, adder, body())).body().id
    ;(await status(client, adder, id, { status: 'done' })).assertStatus(403)
  })

  test('suppression : jamais attribuable (403) ; un super-utilisateur peut supprimer, l\'audit en garde la trace', async ({ client, assert }) => {
    const user = await operator(['view', 'add', 'change', 'delete'])
    const admin = await mkUser(true)
    const id = (await post(client, user, body())).body().id
    ;(await client.delete(`/api/network-changes/${id}`).loginAs(user).withCsrfToken()).assertStatus(403)
    ;(await client.delete(`/api/network-changes/${id}`).loginAs(admin).withCsrfToken()).assertStatus(204)
    const log = await db.from('audit_logs').where('entity_type', 'network_change').where('action', 'delete').first()
    assert.isNotNull(log)
  })

  test('contraintes : un opérateur limité à un site ne voit ni ne crée hors de ce site', async ({ client, assert }) => {
    const mine = await mkSite()
    const theirs = await mkSite()
    const user = await operator(['view', 'add', 'change'], [{ site_id: mine.id }])
    const admin = await mkUser(true)
    const foreign = (await post(client, admin, body({ site_id: theirs.id }))).body()
    ;(await post(client, user, body({ site_id: theirs.id }))).assertStatus(403)
    ;(await post(client, user, body({ site_id: mine.id }))).assertStatus(201)
    const list = (await client.get('/api/network-changes').loginAs(user)).body()
    assert.isTrue(list.data.every((c: any) => c.site_id === mine.id))
    assert.notInclude(list.data.map((c: any) => c.id), foreign.id)
    ;(await client.get(`/api/network-changes/${foreign.id}`).loginAs(user)).assertStatus(404)
  })

  test('journal : filtres (type, statut, équipement, site, motif, période, recherche, référence), tri chronologique', async ({ client, assert }) => {
    const user = await operator()
    const site = await mkSite()
    const fw = await mkDevice(site.id)
    const a = (await post(client, user, body({ title: 'Ajout du VLAN 120', type: 'vlan', status: 'done', performed_at: '2026-10-01T09:00:00Z', device_ids: [fw.id], site_id: site.id }))).body()
    const b = (await post(client, user, body({ title: 'Règle NAT sortante', type: 'nat', status: 'done', performed_at: '2026-10-10T09:00:00Z' }))).body()
    const c = (await post(client, user, body({ title: 'Mise à jour firmware FW', type: 'firmware', planned_for: '2026-11-05T22:00:00Z' }))).body()
    const get = async (qs: string) => (await client.get(`/api/network-changes?${qs}`).loginAs(user)).body().data.map((x: any) => x.id)

    assert.deepEqual(await get(''), [c.id, b.id, a.id], 'plus récent d\'abord (réalisé / prévu / déclaré)')
    assert.deepEqual(await get('order=asc'), [a.id, b.id, c.id])
    assert.deepEqual(await get('type=vlan'), [a.id])
    assert.deepEqual(await get('status=planned'), [c.id])
    assert.deepEqual(await get(`device_id=${fw.id}`), [a.id])
    assert.deepEqual(await get(`site_id=${site.id}`), [a.id])
    assert.deepEqual(await get('q=nat'), [b.id])
    assert.deepEqual(await get(`q=${encodeURIComponent(a.reference)}`), [a.id])
    assert.deepEqual(await get(`q=${a.id}`), [a.id])
    assert.deepEqual(await get('from=2026-10-05&to=2026-10-31'), [b.id])
    assert.deepEqual(await get('from=2026-10-10&to=2026-10-10'), [b.id], 'borne « to » incluse jusqu\'à la fin de la journée')
  })

  test('liste légère (sans configurations) ; la fiche contient le détail', async ({ client, assert }) => {
    const user = await operator()
    const id = (await post(client, user, body({ config_before: 'set device wan1', config_after: 'set device wan2', commands: 'set device wan2' }))).body().id
    const list = (await client.get('/api/network-changes').loginAs(user)).body().data[0]
    assert.notProperty(list, 'config_before')
    assert.notProperty(list, 'commands')
    assert.property(list, 'reference')
    const one = (await client.get(`/api/network-changes/${id}`).loginAs(user)).body()
    assert.equal(one.config_before, 'set device wan1')
    assert.equal(one.config_after, 'set device wan2')
    assert.equal(one.rollback_plan, PLAN)
  })
})
