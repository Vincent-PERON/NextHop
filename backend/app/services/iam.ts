import type { LucidModel } from '@adonisjs/lucid/types/model'
import { unprocessable } from '#exceptions/unprocessable'

/** Identifiants dédoublonnés ; refuse ceux qui n'existent pas (422 plutôt qu'une erreur de clé étrangère). */
export async function existingIds(model: LucidModel, ids: number[] | undefined, noun: string): Promise<number[] | undefined> {
  if (ids === undefined) return undefined
  const unique = [...new Set(ids)]
  if (!unique.length) return []
  const rows = await (model as any).query().whereIn('id', unique).select('id')
  if (rows.length !== unique.length) return unprocessable(`${noun} introuvable.`)
  return unique
}

export function pageParams(qs: Record<string, unknown>) {
  return {
    page: Math.max(Number(qs.page) || 1, 1),
    perPage: Math.min(Math.max(Number(qs.per_page) || 50, 1), 500),
    q: typeof qs.q === 'string' ? qs.q.trim() : '',
    desc: qs.order === 'desc',
    sort: typeof qs.sort === 'string' ? qs.sort : '',
  }
}
