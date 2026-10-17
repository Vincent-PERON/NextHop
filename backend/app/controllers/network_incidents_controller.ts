import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import ResourceController from '#controllers/resource_controller'
import NetworkIncident from '#models/network_incident'
import NetworkIncidentEvent from '#models/network_incident_event'
import NetworkIncidentAction from '#models/network_incident_action'
import NetworkChange from '#models/network_change'
import { audit } from '#services/audit'
import { accessFor, authorize, findScoped, scope } from '#services/access'
import { displayName, parseDate } from '#services/network_changes'
import { incidentActionValidator, incidentEventValidator, networkIncidentValidator } from '#validators/network_incident'
import { notFound, unprocessable } from '#exceptions/unprocessable'

/**
 * Incidents réseau (module Exploitation). Un incident regroupe des changements, une chronologie d'événements et des actions
 * correctives. Mêmes règles de droits que les changements : consulter / ajouter / modifier ; suppression réservée aux super-utilisateurs.
 */
export default class NetworkIncidentsController extends ResourceController {
  protected model = NetworkIncident
  protected entity = 'network_incident'
  protected validator = networkIncidentValidator
  protected hasSlug = false
  protected searchColumns = ['title', 'summary', 'impact', 'root_cause', 'external_ref']
  protected filters = { status: 'status', site_id: 'site_id' }
  protected defaultSort = 'started_at'

  protected decorate(q: any) {
    q.preload('author', (a: any) => a.select('id', 'first_name', 'last_name', 'email')).preload('site', (s: any) => s.select('id', 'name')).withCount('changes')
  }

  protected refine(query: any, request: HttpContext['request']) {
    const sort = request.input('sort')
    if (!sort || sort === 'started_at') query.orderBy('started_at', request.input('order') === 'asc' ? 'asc' : 'desc')
  }

  protected serializeRow(row: NetworkIncident) {
    const o = row.serialize()
    o.author = row.author ? { id: row.author.id, name: displayName(row.author) } : null
    o.changes_count = Number(row.$extras.changes_count ?? 0)
    return o
  }

  protected async prepare(payload: Record<string, any>, existing?: NetworkIncident) {
    const startedAt = parseDate(payload.startedAt, 'Début')
    if (!startedAt) return unprocessable('Le début de l’incident est obligatoire.')
    payload.startedAt = startedAt
    const status = payload.status ?? existing?.status ?? 'open'
    payload.status = status
    if (status === 'resolved') {
      const resolved = parseDate(payload.resolvedAt, 'Fin') ?? existing?.resolvedAt ?? DateTime.now().toUTC()
      if (resolved < startedAt) return unprocessable('La fin ne peut pas précéder le début.')
      payload.resolvedAt = resolved
    } else payload.resolvedAt = null
    return payload
  }

  protected async afterSave(row: NetworkIncident, ctx: HttpContext) {
    if (ctx.request.method() === 'POST' && !row.authorId) {
      row.authorId = ctx.auth.getUserOrFail().id
      await row.save()
    }
  }

  protected async snapshot(row: NetworkIncident): Promise<Record<string, unknown>> {
    const { created_at, updated_at, reference, ...rest } = row.serialize() as Record<string, unknown>
    void created_at, void updated_at, void reference
    return rest
  }

  protected async auditLabel(row: NetworkIncident) {
    return `INC-${String(row.id).padStart(4, '0')} ${row.title}`
  }

  /** Fiche incident : résumé, chronologie, actions correctives et changements rattachés (ceux que l'utilisateur a le droit de voir). */
  async show(ctx: HttpContext) {
    const incident = (await super.show(ctx)) as Record<string, any>
    const [events, actions] = await Promise.all([
      NetworkIncidentEvent.query().where('incident_id', incident.id).preload('author', (a) => a.select('id', 'first_name', 'last_name', 'email')).orderBy('occurred_at'),
      NetworkIncidentAction.query().where('incident_id', incident.id).orderBy('id'),
    ])
    incident.events = events.map((e) => ({ ...e.serialize(), author: e.author ? { id: e.author.id, name: displayName(e.author) } : null }))
    incident.actions = actions.map((a) => a.serialize())
    const grant = (await accessFor(ctx)).grant('view', 'network_change')
    incident.changes = grant
      ? (
          await scope(NetworkChange.query(), 'network_changes', 'network_change', grant)
            .where('incident_id', incident.id)
            .select('id', 'title', 'type', 'status', 'planned_for', 'performed_at', 'rolled_back_at', 'status_note')
            .orderByRaw('COALESCE(performed_at, planned_for, created_at)')
        ).map((c) => c.serialize())
      : []
    return incident
  }

  // ---- chronologie et actions correctives : droit « modifier » sur l'incident, journalisés ----

  private async editable(ctx: HttpContext) {
    await authorize(ctx, 'change', this.entity)
    return (await findScoped(ctx, NetworkIncident, this.entity, 'change', ctx.params.id)) as NetworkIncident
  }

  async addEvent(ctx: HttpContext) {
    const incident = await this.editable(ctx)
    const { occurredAt, text } = await ctx.request.validateUsing(incidentEventValidator)
    const when = parseDate(occurredAt, "Date de l'événement")
    if (!when) return unprocessable("La date de l'événement est obligatoire.")
    const event = await NetworkIncidentEvent.create({ incidentId: incident.id, occurredAt: when, text, authorId: ctx.auth.getUserOrFail().id })
    await audit(ctx, 'update', this.entity, incident.id, { label: await this.auditLabel(incident), event_added: text })
    ctx.response.status(201)
    return event.serialize()
  }

  async removeEvent(ctx: HttpContext) {
    const incident = await this.editable(ctx)
    const event = await NetworkIncidentEvent.query().where('id', ctx.params.eventId).where('incident_id', incident.id).first()
    if (!event) return notFound()
    await event.delete()
    await audit(ctx, 'update', this.entity, incident.id, { label: await this.auditLabel(incident), event_removed: event.text })
    return ctx.response.noContent()
  }

  async addAction(ctx: HttpContext) {
    const incident = await this.editable(ctx)
    const { text, status } = await ctx.request.validateUsing(incidentActionValidator)
    const action = await NetworkIncidentAction.create({ incidentId: incident.id, text, status: status ?? 'todo', doneAt: status === 'done' ? DateTime.now().toUTC() : null })
    await audit(ctx, 'update', this.entity, incident.id, { label: await this.auditLabel(incident), action_added: text })
    ctx.response.status(201)
    return action.serialize()
  }

  async updateAction(ctx: HttpContext) {
    const incident = await this.editable(ctx)
    const action = await NetworkIncidentAction.query().where('id', ctx.params.actionId).where('incident_id', incident.id).first()
    if (!action) return notFound()
    const { text, status } = await ctx.request.validateUsing(incidentActionValidator)
    const next = status ?? action.status
    action.merge({ text, status: next, doneAt: next === 'done' ? (action.doneAt ?? DateTime.now().toUTC()) : null })
    await action.save()
    await audit(ctx, 'update', this.entity, incident.id, { label: await this.auditLabel(incident), action_updated: text, action_status: next })
    return action.serialize()
  }

  async removeAction(ctx: HttpContext) {
    const incident = await this.editable(ctx)
    const action = await NetworkIncidentAction.query().where('id', ctx.params.actionId).where('incident_id', incident.id).first()
    if (!action) return notFound()
    await action.delete()
    await audit(ctx, 'update', this.entity, incident.id, { label: await this.auditLabel(incident), action_removed: action.text })
    return ctx.response.noContent()
  }
}
