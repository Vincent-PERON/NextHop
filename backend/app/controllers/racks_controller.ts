import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import ResourceController from '#controllers/resource_controller'
import Rack from '#models/rack'
import Device from '#models/device'
import DeviceImage from '#models/device_image'
import RackReservation from '#models/rack_reservation'
import { rackValidator, reservationValidator } from '#validators/rack'
import { assertRackFits } from '#services/rack_service'
import { unprocessable } from '#exceptions/unprocessable'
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
        .join('device_types as t', 't.id', 'd.device_type_id')
        .whereIn('d.rack_id', ids)
        .whereNotNull('d.position')
        .groupBy('d.rack_id')
        .select('d.rack_id')
        .select(db.raw('sum(coalesce(d.u_height_override, t.u_height)) as used'))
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
      .preload('deviceType', (q) => q.preload('manufacturer'))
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
        u_height: d.uHeightOverride ?? d.deviceType.uHeight,
        is_full_depth: d.deviceType.isFullDepth,
        model: d.deviceType.model,
        manufacturer: d.deviceType.manufacturer?.name ?? null,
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
    const devices = await Device.query().where('rack_id', rack.id).whereNotNull('position').preload('deviceType')
    for (const d of devices) {
      const dStart = d.position!
      const dEnd = dStart + (d.uHeightOverride ?? d.deviceType.uHeight)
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
