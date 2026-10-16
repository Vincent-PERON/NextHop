import { api } from '@/api/client'
import { addPendingOp, deletePhotoBlob, deleteRound, getRound, listPendingOps, listRounds, removePendingOp, saveRound, savePhotoBlob, type CachedEntry, type CachedRound } from '@/offline/db'

/** Télécharge une ronde (baies + checklist) dans IndexedDB avant un départ sans réseau. */
export async function downloadRound(roundId: number): Promise<CachedRound> {
  // L'endpoint /entries renvoie en bloc { round, checklist_items (actifs, ordonnés), entries } : une seule requête pour tout le contenu.
  const [round, bundle] = await Promise.all([
    api.get<any>(`/rack-inspection-rounds/${roundId}`),
    api.get<{ checklist_items: any[]; entries: any[] }>(`/rack-inspection-rounds/${roundId}/entries`),
  ])
  const entries: any[] = bundle.entries
  const items: any[] = bundle.checklist_items

  const cached: CachedRound = {
    id: round.id,
    site_id: round.site_id,
    site_name: round.site?.name ?? '',
    label: round.label,
    status: round.status,
    due_date: round.due_date,
    checklist_items: items
      .map((i) => ({ id: i.id, label: i.label, description: i.description ?? null, required: i.required, position: i.position }))
      .sort((a, b) => a.position - b.position),
    entries: entries.map((e) => ({
      id: e.id,
      rack_id: e.rack_id,
      status: e.status,
      checklist_values: e.checklist_values ?? {},
      comment: e.comment ?? null,
      rack: { id: e.rack.id, name: e.rack.name, location: e.rack.location ?? null },
      photos: (e.photos ?? []).map((p: any) => ({ id: p.id, client_uuid: p.client_uuid })),
    })),
    downloaded_at: new Date().toISOString(),
  }
  await saveRound(cached)
  return cached
}

export const getCachedRound = (roundId: number) => getRound(roundId)
export const listCachedRounds = () => listRounds()

/** Met à jour une entrée localement (optimiste) et empile l'opération à rejouer à la synchronisation. */
export async function updateEntryLocal(round: CachedRound, entryId: number, patch: Partial<Pick<CachedEntry, 'checklist_values' | 'comment' | 'status'>>): Promise<void> {
  const entry = round.entries.find((e) => e.id === entryId)
  if (!entry) return
  Object.assign(entry, patch)
  await saveRound(round)
  await addPendingOp({ type: 'update_entry', roundId: round.id, entryId, payload: patch, createdAt: new Date().toISOString() })
}

/** Ajoute une photo localement (fichier conservé dans IndexedDB) ; `client_uuid` sert de clé d'idempotence à la synchronisation. */
export async function addPhotoLocal(round: CachedRound, entryId: number, file: File): Promise<string> {
  const clientUuid = crypto.randomUUID()
  await savePhotoBlob(clientUuid, file, file.type)
  const entry = round.entries.find((e) => e.id === entryId)
  if (entry) {
    entry.photos.push({ id: -1, client_uuid: clientUuid })
    await saveRound(round)
  }
  await addPendingOp({ type: 'create_photo', roundId: round.id, entryId, clientUuid, mime: file.type, takenAt: new Date().toISOString(), createdAt: new Date().toISOString() })
  return clientUuid
}

/** Retire une photo (locale ou déjà synchronisée) de l'entrée. */
export async function removePhotoLocal(round: CachedRound, entryId: number, clientUuid: string): Promise<void> {
  const entry = round.entries.find((e) => e.id === entryId)
  if (!entry) return
  const idx = entry.photos.findIndex((p) => p.client_uuid === clientUuid)
  if (idx === -1) return
  const photo = entry.photos[idx]
  entry.photos.splice(idx, 1)
  await saveRound(round)
  if (photo.id > 0) {
    await addPendingOp({ type: 'delete_photo', roundId: round.id, entryId, photoId: photo.id, createdAt: new Date().toISOString() })
  } else {
    // Jamais encore envoyée : on supprime juste le blob local. L'opération `create_photo` correspondante,
    // si déjà en file, deviendra un no-op à la synchronisation (blob absent, voir sync.ts).
    await deletePhotoBlob(clientUuid)
  }
}

/**
 * Efface d'un appareil tout ce qui concerne une ronde : la ronde elle-même, ses opérations en attente et les photos qui n'ont pas
 * été envoyées. Sert quand la ronde est annulée (ici ou depuis un autre appareil) : ses modifications n'ont plus d'objet.
 */
export async function purgeRoundLocal(roundId: number): Promise<void> {
  for (const op of await listPendingOps()) {
    if (op.roundId !== roundId) continue
    if (op.type === 'create_photo') await deletePhotoBlob(op.clientUuid)
    if (op.id !== undefined) await removePendingOp(op.id)
  }
  await deleteRound(roundId)
}

/** Annule la ronde côté serveur (réseau requis : l'annulation est une décision définitive, pas une modification différée), puis l'efface de cet appareil. */
export async function cancelRoundRemote(roundId: number): Promise<void> {
  await api.post(`/rack-inspection-rounds/${roundId}/cancel`)
  await purgeRoundLocal(roundId)
}

/** Marque la ronde comme terminée localement ; la clôture réelle (PDF + e-mail) se fait au serveur à la synchronisation. */
export async function completeRoundLocal(round: CachedRound): Promise<void> {
  round.status = 'completed'
  await saveRound(round)
  await addPendingOp({ type: 'complete_round', roundId: round.id, createdAt: new Date().toISOString() })
}
