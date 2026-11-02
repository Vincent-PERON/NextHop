import type { HttpContext } from '@adonisjs/core/http'
import { readFile, unlink } from 'node:fs/promises'
import db from '@adonisjs/lucid/services/db'
import ResourceController from '#controllers/resource_controller'
import Rack from '#models/rack'
import Device from '#models/device'
import DeviceImage from '#models/device_image'
import RackReservation from '#models/rack_reservation'
import { rackValidator, reservationValidator } from '#validators/rack'
import { assertRackFits } from '#services/rack_service'
import RackInspectionPhoto from '#models/rack_inspection_photo'
import RackPhoto from '#models/rack_photo'
import { sniffImageMime } from '#services/image'
import { notFound, unprocessable } from '#exceptions/unprocessable'
import { audit } from '#services/audit'
import { accessFor, assertPermits, authorize, findScoped, scope } from '#services/access'
import { columnGetter } from '#controllers/resource_controller'

export default class RacksController extends ResourceController {
  protected model = Rack
  protected entity = 'rack'
  protected validator = rackValidator
  protected hasSlug = false
  protected searchColumns = ['name', 'facility_id', 'location', 'serial', 'asset_tag']
  protected filters = { site_id: 'site_id', status: 'status', role_id: 'role_id' }
  protected preloads = ['site', 'role']

  protected async prepare(payload: Record<string, any>, existing?: Rack) {
    if (payload.weight != null && !payload.weightUnit) return unprocessable('Unité de poids requise.')
    if ((payload.outerWidth != null || payload.outerDepth != null) && !payload.outerUnit) return unprocessable('Unité des dimensions requise.')
    if (existing) await assertRackFits({ id: existing.id, startingUnit: payload.startingUnit, uHeight: payload.uHeight })
    return payload
  }

  async index(ctx: HttpContext) {
    const result: any = await super.index(ctx)
    const ids: number[] = result.data.map((r: any) => r.id)
    if (ids.length) {
      const rows = await db
        .from('devices as d')
        .whereIn('d.rack_id', ids)
        .whereNotNull('d.position')
        .groupBy('d.rack_id')
        .select('d.rack_id')
        .select(db.raw('sum(d.u_height) as used'))
        .count('d.id as devices')
      const map = new Map(rows.map((r: any) => [r.rack_id, r]))
      for (const r of result.data) {
        const m: any = map.get(r.id)
        r.used_units = m ? Number(m.used) : 0
        r.device_count = m ? Number(m.devices) : 0
      }
    }
    return result
  }

  async beforeDelete(row: Rack) {
    const d = await Device.query().where('rack_id', row.id).first()
    if (d) this.conflict('Cette baie contient encore des équipements.')
  }

  async elevation(ctx: HttpContext) {
    const { params } = ctx
    const { query } = await this.scoped(ctx, 'view', true)
    const rack = await query.where('racks.id', params.id).preload('site').preload('role').firstOrFail()
    const access = await accessFor(ctx)
    const devices = await Device.query()
      .where('rack_id', rack.id)
      .preload('manufacturer')
      .preload('kind')
      .preload('role')
    // les réservations ne sont renvoyées qu'avec le droit de les consulter
    const reservations = access.can('view', 'rack_reservation') ? await RackReservation.query().where('rack_id', rack.id).preload('user') : []
    const deviceIds = devices.map((d) => d.id)
    const images = deviceIds.length ? await DeviceImage.query().whereIn('device_id', deviceIds).select('device_id', 'face', 'updated_at') : []
    const imageVersion = (deviceId: number, face: string) => images.find((i) => i.deviceId === deviceId && i.face === face)?.updatedAt?.toMillis() ?? null
    return {
      rack: rack.serialize(),
      units: rack.units,
      devices: devices.map((d) => ({
        id: d.id,
        name: d.name,
        position: d.position,
        face: d.face,
        status: d.status,
        u_height: d.uHeight,
        is_full_depth: d.isFullDepth,
        kind: d.kind?.name ?? null,
        manufacturer: d.manufacturer?.name ?? null,
        role_name: d.role.name,
        role_color: d.role.color,
        front_image: imageVersion(d.id, 'front'),
        rear_image: imageVersion(d.id, 'rear'),
      })),
      reservations: reservations.map((r) => ({
        id: r.id,
        units: r.units,
        description: r.description,
        user: r.user?.email ?? null,
      })),
    }
  }

  /**
   * Photos de la baie issues des rondes (module « ronde des baies », contrôlé par la route) : par défaut celles de la
   * dernière ronde (non annulée) ayant des photos pour cette baie ; `?round_id=` choisit une ronde plus ancienne.
   * Ne renvoie que des métadonnées : l'image se lit via `photo`.
   */
  async roundPhotos(ctx: HttpContext) {
    const rack = await findScoped(ctx, Rack, 'rack', 'view', ctx.params.id)
    const rounds = await db
      .from('rack_inspection_rack_entries as e')
      .join('rack_inspection_rounds as r', 'r.id', 'e.round_id')
      .join('rack_inspection_photos as p', 'p.rack_entry_id', 'e.id')
      .where('e.rack_id', rack.id)
      .whereNot('r.status', 'cancelled')
      .groupBy('r.id', 'r.label', 'r.due_date', 'r.completed_at', 'r.status')
      .select('r.id', 'r.label', 'r.due_date', 'r.completed_at', 'r.status')
      .count('p.id as photo_count')
      .orderBy('r.due_date', 'desc')
      .orderBy('r.id', 'desc')
    const wanted = Number(ctx.request.input('round_id'))
    const current = rounds.find((r) => r.id === wanted) ?? rounds[0] ?? null
    const photos = current
      ? await db
          .from('rack_inspection_photos as p')
          .join('rack_inspection_rack_entries as e', 'e.id', 'p.rack_entry_id')
          .where('e.rack_id', rack.id)
          .where('e.round_id', current.id)
          .orderBy('p.taken_at')
          .orderBy('p.id')
          .select('p.id', 'p.taken_at', 'p.size')
      : []
    return {
      round: current && { id: current.id, label: current.label, due_date: current.due_date, completed_at: current.completed_at, status: current.status },
      rounds: rounds.map((r) => ({ id: r.id, label: r.label, due_date: r.due_date, photo_count: Number(r.photo_count) })),
      photos: photos.map((p) => ({ id: p.id, taken_at: p.taken_at, size: p.size })),
    }
  }

  async roundPhoto(ctx: HttpContext) {
    const rack = await findScoped(ctx, Rack, 'rack', 'view', ctx.params.id)
    const photo = await RackInspectionPhoto.query()
      .where('id', ctx.params.photoId)
      .whereIn('rack_entry_id', db.from('rack_inspection_rack_entries').where('rack_id', rack.id).select('id'))
      .first()
    if (!photo) return notFound('Photo introuvable.')
    ctx.response.header('Content-Type', photo.mime)
    ctx.response.header('Cache-Control', 'private, max-age=300')
    ctx.response.header('Content-Disposition', 'inline')
    return ctx.response.send(photo.data)
  }

  /** Photos ajoutées à la main sur la fiche de la baie (métadonnées ; l'image se lit via `photo`). */
  async photos(ctx: HttpContext) {
    const rack = await findScoped(ctx, Rack, 'rack', 'view', ctx.params.id)
    const rows = await RackPhoto.query().where('rack_id', rack.id).select('id', 'caption', 'size', 'created_at').orderBy('id')
    return rows.map((p) => ({ id: p.id, caption: p.caption, size: p.size, created_at: p.createdAt }))
  }

  async photo(ctx: HttpContext) {
    const rack = await findScoped(ctx, Rack, 'rack', 'view', ctx.params.id)
    const photo = await RackPhoto.query().where('id', ctx.params.photoId).where('rack_id', rack.id).first()
    if (!photo) return notFound('Photo introuvable.')
    ctx.response.header('Content-Type', photo.mime)
    ctx.response.header('Cache-Control', 'private, max-age=300')
    ctx.response.header('Content-Disposition', 'inline')
    return ctx.response.send(photo.data)
  }

  /** Ajout d'une ou plusieurs photos (champ multipart `images`, 5 Mo max chacune, PNG / JPEG / WEBP). */
  async addPhotos(ctx: HttpContext) {
    const rack = await findScoped(ctx, Rack, 'rack', 'change', ctx.params.id)
    const files = ctx.request.files('images', { size: '5mb' })
    if (!files.length) return unprocessable('Aucune photo reçue.')
    const existing = Number((await RackPhoto.query().where('rack_id', rack.id).count('* as n').first())?.$extras.n ?? 0)
    if (existing + files.length > 50) return unprocessable('50 photos maximum par baie.')
    const created: number[] = []
    for (const file of files) {
      if (!file.isValid) return unprocessable(file.errors[0]?.message ?? 'Fichier invalide.')
      const data = await readFile(file.tmpPath!)
      await unlink(file.tmpPath!).catch(() => {}) // fichier temporaire : nettoyage best-effort
      const mime = sniffImageMime(data)
      if (!mime) return unprocessable('Format non supporté (PNG, JPEG ou WEBP attendu).')
      const photo = await RackPhoto.create({ rackId: rack.id, data, mime, size: data.byteLength, createdByUserId: ctx.auth.user?.id ?? null })
      created.push(photo.id)
    }
    await audit(ctx, 'update', 'rack', rack.id, { label: rack.name, diff: { photos: [null, `+${created.length} photo(s)`] } })
    ctx.response.status(201)
    return { ids: created }
  }

  async removePhoto(ctx: HttpContext) {
    const rack = await findScoped(ctx, Rack, 'rack', 'change', ctx.params.id)
    const deleted = await RackPhoto.query().where('id', ctx.params.photoId).where('rack_id', rack.id).delete()
    if (deleted[0]) await audit(ctx, 'update', 'rack', rack.id, { label: rack.name, diff: { photos: ['(photo)', null] } })
    return { ok: true }
  }

  async reservations(ctx: HttpContext) {
    const grant = await authorize(ctx, 'view', 'rack_reservation')
    const rack = await findScoped(ctx, Rack, 'rack', 'view', ctx.params.id)
    return scope(RackReservation.query(), 'rack_reservations', 'rack_reservation', grant).where('rack_id', rack.id).orderBy('id')
  }

  async addReservation(ctx: HttpContext) {
    const grant = await authorize(ctx, 'add', 'rack_reservation')
    const rack = await findScoped(ctx, Rack, 'rack', 'view', ctx.params.id)
    assertPermits(grant, 'rack_reservation', columnGetter({ rackId: rack.id }))
    const payload = await ctx.request.validateUsing(reservationValidator)
    const min = rack.startingUnit
    const max = rack.startingUnit + rack.uHeight - 1
    const units = [...new Set(payload.units)].sort((a, b) => a - b)
    if (units.some((u) => u < min || u > max)) return unprocessable(`Unités hors rack (${min}-${max}).`)
    const devices = await Device.query().where('rack_id', rack.id).whereNotNull('position')
    for (const d of devices) {
      const dStart = d.position!
      const dEnd = dStart + d.uHeight
      if (units.some((u) => u < dEnd && dStart < u + 1)) return unprocessable(`Unité déjà occupée par « ${d.name ?? `équipement #${d.id}`} ».`)
    }
    const r = await RackReservation.create({ rackId: rack.id, units, description: payload.description, userId: ctx.auth.user!.id })
    await audit(ctx, 'create', 'rack_reservation', r.id, { rack_id: rack.id, units })
    ctx.response.status(201)
    return r
  }

  async removeReservation(ctx: HttpContext) {
    const r = await findScoped(ctx, RackReservation, 'rack_reservation', 'delete', ctx.params.id)
    await r.delete()
    await audit(ctx, 'delete', 'rack_reservation', r.id, { rack_id: r.rackId })
    return ctx.response.noContent()
  }
}
