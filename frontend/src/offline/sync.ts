import { api, ApiError, uploadFile } from '@/api/client'
import { deletePhotoBlob, getPhotoBlob, listPendingOps, removePendingOp, type PendingOp } from '@/offline/db'

export interface SyncResult {
  synced: number
  remaining: number
  blockedByAuth: boolean
  error?: string
}

async function runOp(op: PendingOp): Promise<void> {
  switch (op.type) {
    case 'update_entry':
      await api.put(`/rack-inspection-rounds/${op.roundId}/entries/${op.entryId}`, op.payload)
      return
    case 'create_photo': {
      const stored = await getPhotoBlob(op.clientUuid)
      if (!stored) return // blob disparu localement (ex. stockage nettoyé) : rien à envoyer, on retire l'opération
      const ext = stored.mime === 'image/png' ? 'png' : 'jpg'
      const file = new File([stored.blob], `${op.clientUuid}.${ext}`, { type: stored.mime })
      await uploadFile('POST', `/rack-inspection-rounds/${op.roundId}/entries/${op.entryId}/photos`, file, 'photo', {
        client_uuid: op.clientUuid,
        ...(op.takenAt ? { taken_at: op.takenAt } : {}),
      })
      return
    }
    case 'delete_photo':
      await api.del(`/rack-inspection-rounds/${op.roundId}/photos/${op.photoId}`)
      return
    case 'complete_round':
      await api.post(`/rack-inspection-rounds/${op.roundId}/complete`)
      return
  }
}

/**
 * Rejoue la file d'opérations en attente, dans l'ordre, un à un. Jamais automatique (déclenché par
 * un clic sur « Synchroniser »). Chaque opération est idempotente côté serveur (PUT, ou upsert par
 * `client_uuid` pour les photos) : une interruption en plein envoi peut être rejouée sans risque.
 */
export async function syncPendingOps(): Promise<SyncResult> {
  const ops = await listPendingOps()
  let synced = 0
  for (const op of ops) {
    try {
      await runOp(op)
      if (op.type === 'create_photo') await deletePhotoBlob(op.clientUuid)
      if (op.id !== undefined) await removePendingOp(op.id)
      synced++
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        // Session expirée pendant la période hors-ligne : on arrête sans vider la file, elle survit
        // dans IndexedDB indépendamment du cookie de session et pourra être rejouée après reconnexion.
        return { synced, remaining: ops.length - synced, blockedByAuth: true }
      }
      const message = e instanceof ApiError ? e.message : 'Synchronisation interrompue (réseau indisponible ?).'
      return { synced, remaining: ops.length - synced, blockedByAuth: false, error: message }
    }
  }
  return { synced, remaining: 0, blockedByAuth: false }
}
