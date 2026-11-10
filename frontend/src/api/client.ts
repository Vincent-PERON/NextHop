export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public fieldErrors: Record<string, string> = {}
  ) {
    super(message)
  }
}

let onUnauthorized: () => void = () => {}
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn)
let onCredentialsRequired: () => void = () => {}
export const setCredentialsRequiredHandler = (fn: () => void) => (onCredentialsRequired = fn)

function xsrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)
  return m ? decodeURIComponent(m[1]) : ''
}

// Garantit la présence du cookie XSRF-TOKEN avant une requête modifiante.
async function ensureXsrf() {
  if (!xsrfToken()) await fetch('/api/health', { credentials: 'same-origin' })
}

export type Query = Record<string, string | number | boolean | null | undefined>

async function toResult<T>(res: Response, path: string): Promise<T> {
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login')) onUnauthorized()
    if (res.status === 403 && data?.code === 'E_CREDENTIALS_CHANGE_REQUIRED') onCredentialsRequired()
    const fieldErrors: Record<string, string> = {}
    let message = data?.message as string | undefined
    if (Array.isArray(data?.errors)) {
      for (const e of data.errors) if (e.field) fieldErrors[e.field] = e.message
      message ??= data.errors[0]?.message
    }
    if (res.status === 422 && Object.keys(fieldErrors).length) message = 'Certains champs sont invalides.'
    throw new ApiError(message ?? 'Une erreur est survenue.', res.status, fieldErrors)
  }
  return data as T
}

export async function request<T = any>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  const url = new URL('/api' + path, window.location.origin)
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (method !== 'GET') {
    await ensureXsrf()
    headers['X-XSRF-TOKEN'] = xsrfToken()
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const res = await fetch(url, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) })
  return toResult<T>(res, path)
}

/** Envoi d'un fichier (multipart) : le navigateur pose lui-même le Content-Type (avec sa frontière), il ne faut pas le fixer à la main. */
export async function uploadFile<T = any>(method: 'POST' | 'PUT', path: string, file: File, fieldName = 'file', fields: Record<string, string> = {}): Promise<T> {
  await ensureXsrf()
  const url = new URL('/api' + path, window.location.origin)
  const form = new FormData()
  form.append(fieldName, file)
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  const res = await fetch(url, { method, headers: { Accept: 'application/json', 'X-XSRF-TOKEN': xsrfToken() }, credentials: 'same-origin', body: form })
  return toResult<T>(res, path)
}

/**
 * Téléchargement d'un fichier produit par une requête POST (le corps contient des secrets : jamais dans l'adresse).
 * Le fichier est reçu en mémoire puis proposé à l'enregistrement : adapté à une sauvegarde de quelques dizaines de Mo.
 */
export async function downloadPost(path: string, body: unknown): Promise<{ blob: Blob; filename: string }> {
  await ensureXsrf()
  const res = await fetch(new URL('/api' + path, window.location.origin), {
    method: 'POST',
    headers: { Accept: '*/*', 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrfToken() },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  if (!res.ok) await toResult(res, path) // lève ApiError avec le message du serveur
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'sauvegarde.enc'
  return { blob: await res.blob(), filename: name.replace(/[^A-Za-z0-9._-]/g, '_') }
}

/** Téléchargement d'un fichier produit par une requête GET (ex. export Excel) : reçu en mémoire puis proposé à l'enregistrement. */
export async function downloadGet(path: string, fallbackName = 'export.xlsx'): Promise<void> {
  const res = await fetch(new URL('/api' + path, window.location.origin), { headers: { Accept: '*/*' }, credentials: 'same-origin' })
  if (!res.ok) await toResult(res, path) // lève ApiError avec le message du serveur
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[^A-Za-z0-9._-]/g, '_')
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const api = {
  get: <T = any>(path: string, query?: Query) => request<T>('GET', path, undefined, query),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T = any>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: (path: string) => request<void>('DELETE', path),
}

export interface Page<T> {
  data: T[]
  meta: { total: number; per_page: number; current_page: number; last_page: number }
}

/** Charge toutes les lignes d'une ressource (listes déroulantes). */
export async function listAll<T = any>(resource: string, query: Query = {}): Promise<T[]> {
  const res = await api.get<Page<T>>(`/${resource}`, { per_page: 500, ...query })
  return res.data
}
