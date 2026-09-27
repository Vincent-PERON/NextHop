import Rack from '#models/rack'
import Device from '#models/device'
import DeviceType from '#models/device_type'
import RackReservation from '#models/rack_reservation'
import { unprocessable } from '#exceptions/unprocessable'

interface Placement {
  id?: number
  siteId: number
  rackId: number | null
  deviceTypeId: number
  position: number | null
  face: 'front' | 'rear' | null
  /** Hauteur propre à cet équipement, si elle remplace celle du type. */
  uHeightOverride?: number | null
}

const intersects = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd
/** Hauteur effective d'un équipement : sa propre surcharge si définie, sinon celle de son type. */
const effectiveHeight = (o: { uHeightOverride?: number | null; deviceType: { uHeight: number } }) => o.uHeightOverride ?? o.deviceType.uHeight

/** Valide l'emplacement d'un équipement dans une baie (comme NetBox : hauteur, faces, profondeur, réservations). */
export async function assertPlacement(p: Placement): Promise<void> {
  if (!p.rackId) {
    if (p.position !== null || p.face !== null) unprocessable('Une position ou une face nécessite une baie.')
    return
  }
  const rack = await Rack.find(p.rackId)
  if (!rack) return unprocessable('Baie introuvable.')
  if (rack.siteId !== p.siteId) return unprocessable('La baie doit appartenir au même site que l\'équipement.')

  const type = await DeviceType.findOrFail(p.deviceTypeId)
  const height = p.uHeightOverride ?? type.uHeight
  if (height === 0) return // équipement 0U : monté dans la baie sans occuper d'unité

  if (p.position === null || p.face === null) return unprocessable('Position et face requises pour un équipement occupant des unités.')

  const start = p.position
  const end = start + height
  const rackStart = rack.startingUnit
  const rackEnd = rack.startingUnit + rack.uHeight
  if (start < rackStart || end > rackEnd) return unprocessable(`L'équipement dépasse de la baie (unités ${rackStart} à ${rackEnd - 1}).`)

  const others = await Device.query()
    .where('rack_id', rack.id)
    .whereNotNull('position')
    .if(p.id, (q) => q.whereNot('id', p.id!))
    .preload('deviceType')
  for (const o of others) {
    const oHeight = effectiveHeight(o)
    if (oHeight === 0) continue
    const sharesFace = o.face === p.face || o.deviceType.isFullDepth || type.isFullDepth
    if (sharesFace && intersects(start, end, o.position!, o.position! + oHeight)) {
      return unprocessable(`Emplacement déjà occupé par « ${o.name ?? `équipement #${o.id}`} ».`)
    }
  }

  const reservations = await RackReservation.query().where('rack_id', rack.id)
  for (const r of reservations) {
    if (r.units.some((u) => intersects(start, end, u, u + 1))) {
      return unprocessable(`Unités réservées (« ${r.description} »).`)
    }
  }
}

/** Empêche de réduire une baie en dessous des équipements/réservations existants. */
export async function assertRackFits(rack: Pick<Rack, 'id' | 'startingUnit' | 'uHeight'>): Promise<void> {
  const devices = await Device.query().where('rack_id', rack.id).whereNotNull('position').preload('deviceType')
  const rackStart = rack.startingUnit
  const rackEnd = rack.startingUnit + rack.uHeight
  for (const d of devices) {
    const height = effectiveHeight(d)
    if (height === 0) continue
    if (d.position! < rackStart || d.position! + height > rackEnd) {
      return unprocessable(`« ${d.name ?? `équipement #${d.id}`} » ne rentrerait plus dans la baie.`)
    }
  }
  const reservations = await RackReservation.query().where('rack_id', rack.id)
  for (const r of reservations) {
    if (r.units.some((u) => u < rackStart || u >= rackEnd)) return unprocessable('Une réservation sort des unités de la baie.')
  }
}
