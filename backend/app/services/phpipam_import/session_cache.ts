import { randomUUID } from 'node:crypto'

/**
 * Petit cache mémoire pour l'écran d'import phpIPAM : garde le jeu de données normalisé entre
 * l'aperçu (preview) et la confirmation, sans passer par une table de base de données pour un état
 * transitoire (un seul processus backend, pas de replicas — voir docker-compose.yml — et un usage
 * rare, mono-opérateur, superuser uniquement). Perdre une session en cours si le backend redémarre
 * est acceptable : rien n'a encore été écrit en base à ce stade.
 */

const TTL_MS = 15 * 60 * 1000
const MAX_SESSIONS = 3

interface Entry<T> {
  userId: number
  createdAt: number
  dataset: T
}

export class ImportSessionCache<T> {
  private sessions = new Map<string, Entry<T>>()
  private sweeper: ReturnType<typeof setInterval> | undefined

  private ensureSweeper() {
    if (this.sweeper) return
    this.sweeper = setInterval(() => this.sweep(), 60_000)
    this.sweeper.unref?.()
  }

  private sweep() {
    const now = Date.now()
    for (const [id, entry] of this.sessions) if (now - entry.createdAt > TTL_MS) this.sessions.delete(id)
  }

  put(dataset: T, userId: number): string {
    this.ensureSweeper()
    this.sweep()
    while (this.sessions.size >= MAX_SESSIONS) {
      const oldest = [...this.sessions.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt)[0]
      if (!oldest) break
      this.sessions.delete(oldest[0])
    }
    const id = randomUUID()
    this.sessions.set(id, { userId, createdAt: Date.now(), dataset })
    return id
  }

  /** `null` si absente, expirée, ou appartenant à un autre utilisateur (mêmes deux cas, volontairement indistincts). */
  get(sessionId: string, userId: number): T | null {
    const entry = this.sessions.get(sessionId)
    if (!entry) return null
    if (Date.now() - entry.createdAt > TTL_MS) {
      this.sessions.delete(sessionId)
      return null
    }
    if (entry.userId !== userId) return null
    return entry.dataset
  }

  discard(sessionId: string) {
    this.sessions.delete(sessionId)
  }
}
