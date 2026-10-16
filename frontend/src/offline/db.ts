import { openDB, type IDBPDatabase } from 'idb'

export interface CachedChecklistItem {
  id: number
  label: string
  description: string | null
  required: boolean
  position: number
}

export interface CachedRack {
  id: number
  name: string
  location: string | null
}

export interface CachedPhoto {
  /** id réel côté serveur une fois synchronisée, -1 tant qu'elle n'existe encore que localement. */
  id: number
  client_uuid: string
}

export interface CachedEntry {
  id: number
  rack_id: number
  status: 'pending' | 'done'
  checklist_values: Record<number, boolean>
  comment: string | null
  rack: CachedRack
  photos: CachedPhoto[]
}

export interface CachedRound {
  id: number
  site_id: number
  site_name: string
  label: string
  status: 'pending' | 'in_progress' | 'completed'
  due_date: string
  checklist_items: CachedChecklistItem[]
  entries: CachedEntry[]
  downloaded_at: string
}

export type PendingOp =
  | { id?: number; type: 'update_entry'; roundId: number; entryId: number; payload: { checklist_values?: Record<number, boolean>; comment?: string | null; status?: 'pending' | 'done' }; createdAt: string }
  | { id?: number; type: 'create_photo'; roundId: number; entryId: number; clientUuid: string; mime: string; takenAt?: string; createdAt: string }
  | { id?: number; type: 'delete_photo'; roundId: number; entryId: number; photoId: number; createdAt: string }
  | { id?: number; type: 'complete_round'; roundId: number; createdAt: string }

// `Omit<Union, K>` n'est pas distributif (keyof d'une union = intersection des clés communes) : sans ce
// détour, `entryId`/`clientUuid`/… (absents de certains membres) disparaîtraient du type résultant.
type DistributiveOmit<T, K extends keyof any> = T extends any ? Omit<T, K> : never
export type NewPendingOp = DistributiveOmit<PendingOp, 'id'>

const DB_NAME = 'nexthop-rounds'
const DB_VERSION = 1

let dbPromise: Promise<IDBPDatabase> | null = null
function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('rounds')) db.createObjectStore('rounds', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('pendingOps')) db.createObjectStore('pendingOps', { keyPath: 'id', autoIncrement: true })
        if (!db.objectStoreNames.contains('photosBlob')) db.createObjectStore('photosBlob', { keyPath: 'clientUuid' })
      },
    })
  }
  return dbPromise
}

/**
 * Copie « à plat » avant d'écrire dans IndexedDB : les vues manipulent la ronde via un objet réactif Vue (Proxy), que
 * l'algorithme de clonage structuré d'IndexedDB refuse (DataCloneError) — sans cette copie, rien n'était enregistré ni
 * mis en file d'attente. Les données de ronde sont de simples valeurs JSON (texte, nombres, booléens, listes).
 */
const toPlain = <T>(value: T): T => JSON.parse(JSON.stringify(value))

export async function saveRound(round: CachedRound): Promise<void> {
  const db = await getDb()
  await db.put('rounds', toPlain(round))
}
export async function getRound(id: number): Promise<CachedRound | undefined> {
  const db = await getDb()
  return db.get('rounds', id)
}
export async function listRounds(): Promise<CachedRound[]> {
  const db = await getDb()
  return db.getAll('rounds')
}
export async function deleteRound(id: number): Promise<void> {
  const db = await getDb()
  await db.delete('rounds', id)
}

export async function addPendingOp(op: NewPendingOp): Promise<number> {
  const db = await getDb()
  return db.add('pendingOps', toPlain(op)) as Promise<number>
}
export async function listPendingOps(): Promise<PendingOp[]> {
  const db = await getDb()
  return db.getAll('pendingOps')
}
export async function removePendingOp(id: number): Promise<void> {
  const db = await getDb()
  await db.delete('pendingOps', id)
}
export async function countPendingOps(): Promise<number> {
  const db = await getDb()
  return db.count('pendingOps')
}

export async function savePhotoBlob(clientUuid: string, blob: Blob, mime: string): Promise<void> {
  const db = await getDb()
  await db.put('photosBlob', { clientUuid, blob, mime })
}
export async function getPhotoBlob(clientUuid: string): Promise<{ blob: Blob; mime: string } | undefined> {
  const db = await getDb()
  return db.get('photosBlob', clientUuid)
}
export async function deletePhotoBlob(clientUuid: string): Promise<void> {
  const db = await getDb()
  await db.delete('photosBlob', clientUuid)
}
