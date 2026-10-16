import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import User from '#models/user'
import Site from '#models/site'
import Rack from '#models/rack'
import RackInspectionSchedule from '#models/rack_inspection_schedule'
import RackInspectionRound from '#models/rack_inspection_round'
import RackInspectionRackEntry from '#models/rack_inspection_rack_entry'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import { loadAccess } from '#services/access'
import { actionsOf, TYPE_BY_KEY } from '#services/permissions'
import { assertRoundNotCancelled, cancelRound, generateDueRounds } from '#services/rack_inspection'

test.group('ronde des baies — annulation (la trace est conservée)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.timeout(30_000)

  const uniq = () => Math.random().toString(36).slice(2)
  const mkUser = () => User.create({ email: `u${uniq()}@exemple.fr`, password: 'Un-mot-de-passe-solide-1', isSuperuser: false })
  const mkSite = () => Site.create({ name: `S${uniq()}`, slug: `s-${uniq()}`, status: 'active' })
  const mkRound = async (status: RackInspectionRound['status'] = 'pending') => {
    const site = await mkSite()
    const rack = await Rack.create({ name: `R${uniq()}`, siteId: site.id, uHeight: 20 })
    const round = await RackInspectionRound.create({ siteId: site.id, dueDate: DateTime.fromISO('2026-10-31'), label: "Ronde d'octobre 2026", status })
    await RackInspectionRackEntry.create({ roundId: round.id, rackId: rack.id, status: 'pending', checklistValues: {} })
    return round
  }

  test('annuler : statut « cancelled », auteur et date enregistrés, la ronde et ses baies restent en base', async ({ assert }) => {
    const user = await mkUser()
    const round = await mkRound('in_progress')
    await cancelRound(round, user.id)

    const stored = await RackInspectionRound.findOrFail(round.id)
    assert.equal(stored.status, 'cancelled')
    assert.equal(stored.cancelledByUserId, user.id)
    assert.isNotNull(stored.cancelledAt)
    assert.equal((await RackInspectionRackEntry.query().where('round_id', round.id)).length, 1, 'la trace (baies comprises) est conservée')
  })

  test('annuler deux fois ne change rien (idempotent)', async ({ assert }) => {
    const first = await mkUser()
    const second = await mkUser()
    const round = await mkRound()
    await cancelRound(round, first.id)
    const at = (await RackInspectionRound.findOrFail(round.id)).cancelledAt!.toMillis()
    await cancelRound(round, second.id)
    const stored = await RackInspectionRound.findOrFail(round.id)
    assert.equal(stored.cancelledByUserId, first.id)
    assert.equal(stored.cancelledAt!.toMillis(), at)
  })

  test('une ronde terminée ne peut pas être annulée (son compte-rendu existe)', async ({ assert }) => {
    const round = await mkRound('completed')
    await assert.rejects(() => cancelRound(round, null), /terminée/)
    assert.equal((await RackInspectionRound.findOrFail(round.id)).status, 'completed')
  })

  test('une ronde annulée est figée : modifications, photos, clôture et téléchargement refusés', async ({ assert }) => {
    const round = await mkRound()
    assert.doesNotThrow(() => assertRoundNotCancelled(round))
    await cancelRound(round, null)
    assert.throws(() => assertRoundNotCancelled(round), /annulée/)
  })

  test('une ronde annulée ne bloque pas le planificateur : la suivante est générée', async ({ assert }) => {
    const site = await mkSite()
    await Rack.create({ name: `R${uniq()}`, siteId: site.id, uHeight: 20 })
    const today = DateTime.now().startOf('day')
    const schedule = await RackInspectionSchedule.create({ siteId: site.id, intervalMonths: 1, nextDueDate: today.minus({ days: 1 }), active: true })

    assert.equal((await generateDueRounds()).created >= 1, true)
    const round = await RackInspectionRound.query().where('schedule_id', schedule.id).firstOrFail()

    // Tant que la ronde est ouverte, le planificateur n'en crée pas d'autre…
    await RackInspectionSchedule.query().where('id', schedule.id).update({ next_due_date: today.minus({ days: 2 }).toSQLDate()! })
    const before = (await RackInspectionRound.query().where('schedule_id', schedule.id)).length
    await generateDueRounds()
    assert.equal((await RackInspectionRound.query().where('schedule_id', schedule.id)).length, before)

    // …une fois annulée, elle ne compte plus comme « en cours » : la suivante peut être générée.
    await cancelRound(round, null)
    await generateDueRounds()
    assert.equal((await RackInspectionRound.query().where('schedule_id', schedule.id)).length, before + 1)
    assert.equal((await RackInspectionRound.findOrFail(round.id)).status, 'cancelled', 'la ronde annulée reste, comme trace')
  })

  test('permission dédiée « cancel » : « change » ne suffit pas, seule l\'autorisation « cancel » (ou un super-utilisateur) peut annuler', async ({ assert }) => {
    assert.include(actionsOf(TYPE_BY_KEY.get('rack_inspection_round')!), 'cancel')
    const grant = async (user: User, actions: string[]) => {
      const perm = await ObjectPermission.create({ name: `p${uniq()}`, objectTypes: ['rack_inspection_round'], actions, constraints: null, enabled: true })
      const g = await Group.create({ name: `g${uniq()}` })
      await g.related('users').attach([user.id])
      await g.related('permissions').attach([perm.id])
    }
    const noRights = await mkUser()
    const writer = await mkUser()
    const canceller = await mkUser()
    const admin = await User.create({ email: `a${uniq()}@exemple.fr`, password: 'Un-mot-de-passe-solide-1', isSuperuser: true })
    await grant(writer, ['add', 'change'])
    await grant(canceller, ['cancel'])

    const can = async (u: User) => (await loadAccess(u)).can('cancel', 'rack_inspection_round')
    assert.isFalse(await can(noRights))
    assert.isFalse(await can(writer), 'modifier / ajouter une ronde ne donne pas le droit de l\'annuler')
    assert.isTrue(await can(canceller))
    assert.isTrue(await can(admin))
    // « cancel » seul n'ouvre pas la saisie
    assert.isFalse((await loadAccess(canceller)).can('change', 'rack_inspection_round'))
  })
})
