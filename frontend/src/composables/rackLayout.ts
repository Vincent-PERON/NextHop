// Géométrie de la vue élévation d'une baie, partagée entre l'affichage à l'écran (RackElevation.vue)
// et l'export (composables/rackExport.ts), pour que les deux restent toujours visuellement identiques.

export const RACK_H = 22
export const RACK_LABEL = 30
export const RACK_W = 210

export function rackRows(data: any): number[] {
  return [...data.units].reverse() // haut -> bas
}

export function rackEndOf(rack: any): number {
  return rack.starting_unit + rack.u_height
}

export function yOf(rack: any, pos: number, height: number): number {
  return rack.desc_units ? (pos - rack.starting_unit) * RACK_H : (rackEndOf(rack) - pos - height) * RACK_H
}

/** Équipements visibles sur une face (les siens + les silhouettes pleine profondeur de l'autre face). */
export function onFaceDevices(data: any, face: 'front' | 'rear'): any[] {
  return data.devices.filter((d: any) => d.u_height > 0 && d.position !== null && (d.face === face || d.is_full_depth))
}

/** Unités déjà occupées sur une face (équipements + réservations), pour griser les créneaux libres. */
export function coveredUnits(data: any, face: 'front' | 'rear'): Set<number> {
  const set = new Set<number>()
  for (const d of onFaceDevices(data, face)) for (let u = Math.floor(d.position); u < d.position + d.u_height; u++) set.add(u)
  for (const r of data.reservations) for (const u of r.units) set.add(u)
  return set
}

/** Couleur de texte lisible (clair/sombre) sur un fond de couleur donnée. */
export function textColorOn(hex: string): string {
  const n = parseInt(hex, 16)
  const l = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)
  return l > 150 ? '#14171c' : '#ffffff'
}
