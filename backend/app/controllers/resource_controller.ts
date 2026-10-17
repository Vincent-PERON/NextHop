import type { HttpContext } from '@adonisjs/core/http'
import type { LucidModel, LucidRow } from '@adonisjs/lucid/types/model'
import type { VineValidator } from '@vinejs/vine'
import { audit } from '#services/audit'
import { assertPermits, authorize, findScoped, scope, type Grant } from '#services/access'
import { escapeLike, slugify } from '#services/text'
import { Exception } from '@adonisjs/core/exceptions'

type Payload = Record<string, any>

const camel = (column: string) => column.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
/** Accesseur « colonne → valeur » sur un objet camelCase (ligne Lucid ou charge utile validée). */
export const columnGetter = (source: Record<string, any>) => (column: string) => source[camel(column)]

/**
 * Contrôleur CRUD générique : autorisations (type = `entity`, avec contraintes), validation Vine, pagination,
 * filtres en liste blanche, audit. Le contrôle d'accès passe AVANT la validation : un refus ne révèle rien.
 */
export default abstract class ResourceController {
  protected abstract model: LucidModel
  protected abstract entity: string
  protected abstract validator: VineValidator<any, any>
  /** Validateur de modification, s'il diffère de celui de création. */
  protected updateValidator?: VineValidator<any, any>

  protected searchColumns: string[] = ['name']
  /** paramètre de requête -> colonne SQL */
  protected filters: Record<string, string> = {}
  protected preloads: string[] = []
  protected defaultSort = 'name'
  protected hasSlug = true

  protected async prepare(payload: Payload, _existing?: LucidRow): Promise<Payload> {
    return payload
  }
  /** Filtres propres à un contrôleur (périodes, relations…) appliqués à la liste, après les filtres en liste blanche. */
  protected refine(_query: any, _request: HttpContext['request']): void {}
  /** Conditions de recherche supplémentaires (OU avec les colonnes de `searchColumns`) : ex. recherche par référence. */
  protected extraSearch(_sub: any, _q: string): void {}
  protected async beforeDelete(_row: LucidRow): Promise<void> {}
  protected async afterSave(_row: LucidRow, _ctx: HttpContext): Promise<void> {}

  /** État « métier » d'une ligne pour l'audit (sans horodatages ni secrets non sérialisés). */
  protected async snapshot(row: LucidRow): Promise<Record<string, unknown>> {
    const { created_at, updated_at, ...rest } = row.serialize() as Record<string, unknown>
    void created_at
    void updated_at
    return rest
  }
  protected async auditLabel(row: LucidRow): Promise<string | null> {
    return ((row as any).name ?? (row as any).model ?? null) as string | null
  }
  protected auditSubnetId(_row: LucidRow): number | null {
    return null
  }

  protected serializeRow(row: LucidRow) {
    return row.serialize()
  }

  protected decorate(_query: any): void {}

  protected get table(): string {
    ;(this.model as any).boot()
    return (this.model as any).table
  }

  /** Droit exigé + requête restreinte aux objets couverts par les contraintes. */
  protected async scoped(ctx: HttpContext, action: string, plain = false) {
    const grant = await authorize(ctx, action, this.entity)
    const base = plain ? (this.model as any).query() : this.query()
    return { grant, query: scope(base, this.table, this.entity, grant) as any }
  }

  protected permitGet(grant: Grant, source: Record<string, any>) {
    assertPermits(grant, this.entity, columnGetter(source))
  }

  protected query() {
    const q = (this.model as any).query()
    this.decorate(q)
    for (const p of this.preloads) q.preload(p)
    return q
  }

  async index(ctx: HttpContext) {
    const { request } = ctx
    const { page = 1, per_page = 50, q, sort, order } = request.qs()
    const { query } = await this.scoped(ctx, 'view')

    for (const [param, column] of Object.entries(this.filters)) {
      const v = request.input(param)
      if (v !== undefined && v !== '') query.where(column, v === 'null' ? null : String(v))
    }
    if (typeof q === 'string' && q.trim()) {
      const like = `%${escapeLike(q.trim())}%`
      query.where((sub: any) => {
        for (const c of this.searchColumns) sub.orWhereILike(c, like)
        this.extraSearch(sub, q.trim())
      })
    }
    this.refine(query, request)
    const sortable = new Set([this.defaultSort, 'id', 'created_at', ...Object.values(this.filters), ...this.searchColumns])
    const column = sortable.has(String(sort)) ? String(sort) : this.defaultSort
    query.orderBy(column, order === 'desc' ? 'desc' : 'asc')

    const perPage = Math.min(Math.max(Number(per_page) || 50, 1), 500)
    const result = await query.paginate(Math.max(Number(page) || 1, 1), perPage)
    return { data: result.all().map((r: LucidRow) => this.serializeRow(r)), meta: result.getMeta() }
  }

  async show(ctx: HttpContext) {
    const { query } = await this.scoped(ctx, 'view')
    const row = await query.where(`${this.table}.id`, ctx.params.id).firstOrFail()
    return this.serializeRow(row)
  }

  async store(ctx: HttpContext) {
    const grant = await authorize(ctx, 'add', this.entity)
    let payload: Payload = await ctx.request.validateUsing(this.validator)
    payload = await this.prepare(payload)
    this.permitGet(grant, payload)
    if (this.hasSlug && !payload.slug && payload.name) payload.slug = slugify(payload.name)
    const row = await (this.model as any).create(payload)
    await this.afterSave(row, ctx)
    await row.refresh()
    await audit(ctx, 'create', this.entity, row.id, { label: await this.auditLabel(row), values: await this.snapshot(row) }, this.auditSubnetId(row))
    ctx.response.status(201)
    return this.serializeRow(await this.query().where('id', row.id).firstOrFail())
  }

  async update(ctx: HttpContext) {
    const grant = await authorize(ctx, 'change', this.entity)
    const row = await findScoped(ctx, this.model as any, this.entity, 'change', ctx.params.id)
    let payload: Payload = await ctx.request.validateUsing(this.updateValidator ?? this.validator)
    payload = await this.prepare(payload, row)
    if (this.hasSlug && payload.name && !payload.slug) payload.slug = slugify(payload.name)
    const before = await this.snapshot(row)
    row.merge(payload)
    this.permitGet(grant, row) // l'objet modifié ne doit pas sortir du périmètre autorisé
    await row.save()
    await this.afterSave(row, ctx)
    await row.refresh()
    const after = await this.snapshot(row)
    const diff: Record<string, [unknown, unknown]> = {}
    for (const k of Object.keys(after)) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) diff[k] = [before[k] ?? null, after[k] ?? null]
    await audit(ctx, 'update', this.entity, row.id, { label: await this.auditLabel(row), diff }, this.auditSubnetId(row))
    return this.serializeRow(await this.query().where('id', row.id).firstOrFail())
  }

  async destroy(ctx: HttpContext) {
    const row = await findScoped(ctx, this.model as any, this.entity, 'delete', ctx.params.id)
    await this.beforeDelete(row)
    const values = await this.snapshot(row)
    const label = await this.auditLabel(row)
    await row.delete()
    await audit(ctx, 'delete', this.entity, row.id, { label, values }, this.auditSubnetId(row))
    return ctx.response.noContent()
  }

  protected conflict(message: string): never {
    throw new Exception(message, { status: 409, code: 'E_CONFLICT' })
  }
}
