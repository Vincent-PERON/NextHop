import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import ResourceController from '#controllers/resource_controller'
import NetworkChange from '#models/network_change'
import NetworkIncident from '#models/network_incident'
import Device from '#models/device'
import { audit } from '#services/audit'
import { authorize, findScoped } from '#services/access'
import {
  assertNoSecrets, assertNotFrozen, canTransition, changeReference, displayName, parseDate, parseReferenceId, type ChangeStatus,
} from '#services/network_changes'
import { networkChangeStatusValidator, networkChangeUpdateValidator, networkChangeValidator } from '#validators/network_change'
import { conflict, unprocessable } from '#exceptions/unprocessable'

const STATUS_LABELS: Record<ChangeStatus, string> = { planned: 'planifié', done: 'réalisé', cancelled: 'annulé', rolled_back: 'retour arrière' }

// colonnes de la liste : on n'embarque pas les gros champs texte (configurations) tant qu'on n'ouvre pas la fiche
const LIST_COLUMNS = [
  'id', 'title', 'type', 'reason', 'status', 'incident_id', 'site_id', 'author_id', 'planned_for', 'performed_at', 'rolled_back_at',
  'external_ref', 'other_targets', 'source', 'needs_review', 'created_at', 'updated_at',
]

/**
 * Registre des modifications réseau (module Exploitation, licence `exploitation`). Déclaratif : l'utilisateur consigne ce qu'il a
 * fait. Droits : consulter / ajouter / modifier (avec contraintes) ; suppression réservée aux super-utilisateurs ; un changement
 * annulé ou annulé par retour arrière est figé. Les champs de configuration sont refusés s'ils contiennent un secret.
 */
export default class NetworkChangesController extends ResourceController {
  protected model = NetworkChange
  protected entity = 'network_change'
  protected validator = networkChangeValidator
  protected updateValidator = networkChangeUpdateValidator
  protected hasSlug = false
  protected searchColumns = ['title', 'description', 'external_ref', 'other_targets']
  protected filters = { type: 'type', status: 'status', reason: 'reason', site_id: 'site_id', incident_id: 'incident_id', author_id: 'author_id', source: 'source', needs_review: 'needs_review' }
  protected defaultSort = 'created_at'

  private pendingDevices: number[] | null = null

  protected decorate(q: any) {
    q.preload('devices', (d: any) => d.select('id', 'name'))
      .preload('author', (a: any) => a.select('id', 'first_name', 'last_name', 'email'))
      .preload('incident', (i: any) => i.select('id', 'title', 'status'))
      .preload('site', (s: any) => s.select('id', 'name'))
  }

  protected serializeRow(row: NetworkChange) {
    const o = row.serialize()
    o.author = row.author ? { id: row.author.id, name: displayName(row.author) } : null
    return o
  }

  protected extraSearch(sub: any, q: string) {
    const id = parseReferenceId(q, 'CHG')
    if (id !== null) sub.orWhere('network_changes.id', id)
  }

  /** Filtres du journal : équipement, période (sur la date effective du changement), tri chronologique. */
  protected refine(query: any, request: HttpContext['request']) {
    query.select(LIST_COLUMNS)
    const device = Number(request.input('device_id'))
    if (Number.isInteger(device) && device > 0) {
      query.whereExists(db.from('network_change_devices as d').whereRaw('d.change_id = network_changes.id').where('d.device_id', device).select(db.raw('1')))
    }
    // date effective : réalisé le… sinon prévu le… sinon déclaré le…
    const when = 'COALESCE(network_changes.performed_at, network_changes.planned_for, network_changes.created_at)'
    for (const [param, op] of [['from', '>='], ['to', '<=']] as const) {
      const d = DateTime.fromISO(String(request.input(param) ?? ''), { setZone: true })
      if (d.isValid) query.whereRaw(`${when} ${op} ?`, [(param === 'to' && !String(request.input(param)).includes('T') ? d.endOf('day') : d).toUTC().toSQL({ includeOffset: false })])
    }
    const sort = request.input('sort')
    if (!sort || sort === 'date') query.orderByRaw(`${when} ${request.input('order') === 'asc' ? 'ASC' : 'DESC'}`)
  }

  protected async prepare(payload: Record<string, any>, existing?: NetworkChange) {
    if (existing) assertNotFrozen(existing.status)
    const { deviceIds, ...rest } = payload

    // incident : doit exister ; un changement rattaché à un incident a pour motif « incident »
    if (rest.incidentId) {
      if (!(await NetworkIncident.find(rest.incidentId))) return unprocessable("L'incident indiqué n'existe pas.")
      rest.reason = 'incident'
    } else if (!rest.reason) rest.reason = existing?.reason ?? 'planned'

    const planned = parseDate(rest.plannedFor, 'Date prévue')
    const performed = parseDate(rest.performedAt, 'Date de réalisation')
    rest.plannedFor = planned
    const status: ChangeStatus = existing?.status ?? rest.status ?? 'planned'
    rest.status = status
    if (status === 'done') rest.performedAt = performed ?? existing?.performedAt ?? DateTime.now().toUTC()
    else delete rest.performedAt

    assertNoSecrets({ Commandes: rest.commands, 'Configuration avant': rest.configBefore, 'Configuration après': rest.configAfter })

    if (deviceIds !== undefined) {
      const ids = [...new Set<number>(deviceIds)]
      if (ids.length && (await Device.query().whereIn('id', ids).count('* as n').first())?.$extras.n !== ids.length) {
        return unprocessable("Un des équipements indiqués n'existe pas.")
      }
      this.pendingDevices = ids
    } else this.pendingDevices = existing ? null : []
    // un utilisateur qui complète un changement détecté automatiquement l'a relu : il n'est plus « à qualifier »
    if (existing?.source === 'auto') rest.needsReview = false
    if (existing) delete rest.status // le statut ne change que par la route dédiée
    return rest
  }

  protected async afterSave(row: NetworkChange, ctx: HttpContext) {
    // l'auteur est celui qui DÉCLARE (création) ; une modification ultérieure ne le change pas
    if (ctx.request.method() === 'POST' && !row.authorId) {
      row.authorId = ctx.auth.getUserOrFail().id
      await row.save()
    }
    if (this.pendingDevices) {
      const ids = this.pendingDevices
      this.pendingDevices = null
      await row.related('devices').sync(ids)
    }
  }

  protected async snapshot(row: NetworkChange): Promise<Record<string, unknown>> {
    const { created_at, updated_at, reference, ...rest } = row.serialize() as Record<string, unknown>
    void created_at, void updated_at, void reference
    const links = await db.from('network_change_devices').where('change_id', row.id).orderBy('device_id').select('device_id')
    return { ...rest, device_ids: links.map((l: { device_id: number }) => l.device_id) }
  }

  protected async auditLabel(row: NetworkChange) {
    return `${changeReference(row.id)} ${row.title}`
  }

  /**
   * Changement de statut : planifié → réalisé | annulé, réalisé → retour arrière. Le motif est obligatoire pour une annulation
   * ou un retour arrière ; la date de réalisation / du retour arrière se renseigne (défaut : maintenant).
   */
  async setStatus(ctx: HttpContext) {
    const grant = await authorize(ctx, 'change', this.entity)
    const row = (await findScoped(ctx, NetworkChange, this.entity, 'change', ctx.params.id)) as NetworkChange
    const { status, at, note } = await ctx.request.validateUsing(networkChangeStatusValidator)
    if (!canTransition(row.status, status)) {
      return conflict(`Un changement « ${STATUS_LABELS[row.status]} » ne peut pas passer à « ${STATUS_LABELS[status]} ».`)
    }
    if ((status === 'cancelled' || status === 'rolled_back') && (!note || note.length < 3)) return unprocessable('Un motif est obligatoire.')

    const before = await this.snapshot(row)
    const date = parseDate(at, 'Date')
    row.status = status
    if (status === 'done') row.performedAt = date ?? DateTime.now().toUTC()
    if (status === 'rolled_back') row.rolledBackAt = date ?? DateTime.now().toUTC()
    if (note) row.statusNote = note
    this.permitGet(grant, row)
    await row.save()
    const after = await this.snapshot(row)
    const diff: Record<string, [unknown, unknown]> = {}
    for (const k of Object.keys(after)) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) diff[k] = [before[k] ?? null, after[k] ?? null]
    await audit(ctx, 'update', this.entity, row.id, { label: await this.auditLabel(row), diff })
    return this.serializeRow(await this.query().where('id', row.id).firstOrFail())
  }

  /** Marque un changement détecté automatiquement comme relu (« qualifié ») sans le modifier. */
  async review(ctx: HttpContext) {
    await authorize(ctx, 'change', this.entity)
    const row = (await findScoped(ctx, NetworkChange, this.entity, 'change', ctx.params.id)) as NetworkChange
    if (row.source !== 'auto') return conflict("Seuls les changements détectés automatiquement se qualifient.")
    if (row.needsReview) {
      row.needsReview = false
      await row.save()
      await audit(ctx, 'update', this.entity, row.id, { label: await this.auditLabel(row), diff: { needs_review: [true, false] } })
    }
    return this.serializeRow(await this.query().where('id', row.id).firstOrFail())
  }
}
