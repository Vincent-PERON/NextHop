import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

/**
 * Récupération d'un petit fichier texte en HTTPS, pour une adresse saisie par un administrateur (manifeste de mise à jour).
 * Défenses contre le détournement du serveur vers son réseau interne (SSRF) :
 *  - https uniquement, sans identifiants dans l'adresse, certificat vérifié (TLS ≥ 1.2) ;
 *  - l'adresse IP VISÉE est contrôlée au moment de la connexion (et non seulement avant) : un nom qui change de cible
 *    entre la vérification et la connexion (« DNS rebinding ») est donc refusé ;
 *  - adresses privées, de boucle locale, de lien local, de multidiffusion ou réservées refusées ;
 *  - aucune redirection suivie, délai et taille de réponse bornés.
 */
export class SafeFetchError extends Error {}

const V4_BLOCKED: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]

const v4ToInt = (ip: string) => ip.split('.').reduce((acc, p) => (acc << 8) + Number(p), 0) >>> 0

function inV4Range(ip: string, base: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return (v4ToInt(ip) & mask) === (v4ToInt(base) & mask)
}

/** Développe une adresse IPv6 en 8 groupes de 16 bits (gère « :: » et une fin IPv4 intégrée). */
function expandV6(ip: string): number[] | null {
  let s = ip.split('%')[0].toLowerCase()
  const tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (tail) {
    const n = v4ToInt(tail[1])
    s = s.slice(0, -tail[1].length) + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16)
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const fill = 8 - head.length - rest.length
  if ((halves.length === 1 && head.length !== 8) || fill < 0 || (halves.length === 2 && fill < 1)) return null
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...rest].map((g) => Number.parseInt(g, 16))
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null
}

/** Vrai si l'adresse n'est pas une adresse publique routable (ou n'est pas une adresse IP valide). */
export function isPrivateAddress(address: string): boolean {
  const kind = net.isIP(address)
  if (kind === 4) return V4_BLOCKED.some(([base, bits]) => inV4Range(address, base, bits)) || address === '255.255.255.255'
  if (kind === 6) {
    const g = expandV6(address)
    if (!g) return true
    // IPv4 mappée (::ffff:a.b.c.d) ou traduite (64:ff9b::/96) : on juge l'IPv4 qu'elle contient
    const embedded = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isPrivateAddress(embedded)
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isPrivateAddress(embedded)
    if (g.every((x) => x === 0)) return true // ::
    if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true // ::1
    if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7 (adresses locales uniques)
    if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10 (lien local)
    if ((g[0] & 0xff00) === 0xff00) return true // ff00::/8 (multidiffusion)
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true // documentation
    return false
  }
  return true
}

export interface UrlPolicy {
  /**
   * Tolère http et les adresses internes. RÉSERVÉ AU DÉVELOPPEMENT LOCAL (manifeste servi par un conteneur voisin) : l'appelant
   * ne doit l'accorder que hors production — voir allowLocalManifest() dans update_service.ts.
   */
  allowLocal?: boolean
}

/** Valide une adresse de manifeste saisie par un administrateur ; renvoie l'URL normalisée. */
export function parseHttpsUrl(raw: string, policy: UrlPolicy = {}): URL {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new SafeFetchError("L'adresse n'est pas valide.")
  }
  if (policy.allowLocal ? url.protocol !== 'https:' && url.protocol !== 'http:' : url.protocol !== 'https:') {
    throw new SafeFetchError("L'adresse doit commencer par https://.")
  }
  if (url.username || url.password) throw new SafeFetchError("L'adresse ne doit pas contenir d'identifiants.")
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (!host || host.length > 253) throw new SafeFetchError("L'adresse n'est pas valide.")
  if (!policy.allowLocal && net.isIP(host) && isPrivateAddress(host)) throw new SafeFetchError('Cette adresse vise un réseau interne : elle est refusée.')
  return url
}

type LookupFn = (hostname: string, options: dns.LookupOptions, cb: (err: Error | null, addr: any, family?: number) => void) => void

/** `lookup` à passer à https.request : résout, puis refuse si UNE des adresses obtenues est non publique. */
export function guardedLookup(resolver: typeof dns.lookup = dns.lookup): LookupFn {
  return (hostname, options, cb) => {
    resolver(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err, '', 0)
      const list = addresses as unknown as dns.LookupAddress[]
      if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
        return cb(new SafeFetchError('Cette adresse vise un réseau interne : elle est refusée.'), '', 0)
      }
      if (options.all) return cb(null, list)
      cb(null, list[0].address, list[0].family)
    })
  }
}

export interface FetchTextOptions extends UrlPolicy {
  userAgent: string
  timeoutMs?: number
  maxBytes?: number
  lookup?: LookupFn
}

export async function fetchText(rawUrl: string, opts: FetchTextOptions): Promise<string> {
  const url = parseHttpsUrl(rawUrl, { allowLocal: opts.allowLocal })
  const timeoutMs = opts.timeoutMs ?? 8000
  const maxBytes = opts.maxBytes ?? 256 * 1024

  return new Promise<string>((resolve, reject) => {
    // Hors développement local : toujours https, TLS ≥ 1.2, résolution contrôlée à la connexion.
    const secure = url.protocol === 'https:'
    const req = (secure ? https : http).request(
      url,
      {
        method: 'GET',
        headers: { 'User-Agent': opts.userAgent, 'Accept': 'application/json', 'Accept-Encoding': 'identity' },
        ...(secure ? { minVersion: 'TLSv1.2' as const } : {}),
        ...(opts.allowLocal ? {} : { lookup: (opts.lookup ?? guardedLookup()) as any }),
        // aucune connexion persistante : une requête, une connexion
        agent: false,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          const redirected = res.statusCode !== undefined && res.statusCode >= 300 && res.statusCode < 400
          return reject(new SafeFetchError(redirected ? 'Le serveur redirige la requête : les redirections sont refusées.' : `Le serveur a répondu ${res.statusCode}.`))
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > maxBytes) {
            req.destroy(new SafeFetchError('La réponse est trop volumineuse.'))
            return
          }
          chunks.push(c)
        })
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
        res.on('error', reject)
      }
    )
    req.setTimeout(timeoutMs, () => req.destroy(new SafeFetchError("Le serveur n'a pas répondu à temps.")))
    req.on('error', (e) => reject(e instanceof SafeFetchError ? e : new SafeFetchError('Connexion impossible au serveur de mises à jour.')))
    req.end()
  })
}
