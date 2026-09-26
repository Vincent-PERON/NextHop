import { isIP } from 'node:net'

export type IpVersion = 4 | 6

export interface ParsedCidr {
  version: IpVersion
  mask: number
  start: bigint
  end: bigint
}

const bits = (v: IpVersion) => (v === 4 ? 32 : 128)

export function parseIp(input: string): { version: IpVersion; value: bigint } | null {
  const s = input.trim()
  const kind = isIP(s)
  if (kind === 4) {
    const parts = s.split('.').map(Number)
    return { version: 4, value: parts.reduce((acc, p) => (acc << 8n) | BigInt(p), 0n) }
  }
  if (kind === 6) {
    let addr = s.split('%')[0].toLowerCase()
    const v4 = addr.match(/(\d+\.\d+\.\d+\.\d+)$/)
    if (v4) {
      const n = parseIp(v4[1])!.value
      addr = addr.replace(v4[1], `${((n >> 16n) & 0xffffn).toString(16)}:${(n & 0xffffn).toString(16)}`)
    }
    const [head, tail] = addr.split('::')
    const h = head ? head.split(':') : []
    const t = tail !== undefined && tail ? tail.split(':') : []
    const missing = tail === undefined ? 0 : 8 - h.length - t.length
    const groups = [...h, ...Array(missing).fill('0'), ...t]
    return { version: 6, value: groups.reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g, 16)), 0n) }
  }
  return null
}

export function formatIp(value: bigint, version: IpVersion): string {
  if (version === 4) {
    return [24n, 16n, 8n, 0n].map((sh) => ((value >> sh) & 0xffn).toString()).join('.')
  }
  const groups: string[] = []
  for (let i = 7; i >= 0; i--) groups.push(((value >> BigInt(i * 16)) & 0xffffn).toString(16))
  // compression RFC 5952 : plus longue suite de groupes nuls (>= 2)
  let bestStart = -1
  let bestLen = 0
  for (let i = 0; i < 8; ) {
    if (groups[i] !== '0') {
      i++
      continue
    }
    let j = i
    while (j < 8 && groups[j] === '0') j++
    if (j - i > bestLen) {
      bestStart = i
      bestLen = j - i
    }
    i = j
  }
  if (bestLen < 2) return groups.join(':')
  const left = groups.slice(0, bestStart).join(':')
  const right = groups.slice(bestStart + bestLen).join(':')
  return `${left}::${right}`
}

export function parseCidr(input: string): ParsedCidr | null {
  const m = input.trim().match(/^([^/\s]+)\/(\d{1,3})$/)
  if (!m) return null
  const ip = parseIp(m[1])
  if (!ip) return null
  const mask = Number(m[2])
  const total = bits(ip.version)
  if (mask < 0 || mask > total) return null
  const hostBits = BigInt(total - mask)
  const size = 1n << hostBits
  const start = (ip.value >> hostBits) << hostBits
  if (start !== ip.value) return null
  return { version: ip.version, mask, start, end: start + size - 1n }
}

export const cidrString = (c: ParsedCidr) => `${formatIp(c.start, c.version)}/${c.mask}`

export const subnetSize = (c: Pick<ParsedCidr, 'version' | 'mask'>): bigint => 1n << BigInt(bits(c.version) - c.mask)

/** Plage d'adresses utilisables pour des hôtes (exclut réseau/broadcast en IPv4 pour mask <= 30). */
export function usableRange(c: ParsedCidr): { first: bigint; last: bigint } {
  if (c.version === 4 && c.mask <= 30) return { first: c.start + 1n, last: c.end - 1n }
  if (c.version === 6 && c.mask <= 126) return { first: c.start + 1n, last: c.end }
  return { first: c.start, last: c.end }
}

export const contains = (outer: Pick<ParsedCidr, 'start' | 'end'>, inner: Pick<ParsedCidr, 'start' | 'end'>) =>
  outer.start <= inner.start && outer.end >= inner.end

export const overlaps = (a: Pick<ParsedCidr, 'start' | 'end'>, b: Pick<ParsedCidr, 'start' | 'end'>) =>
  a.start <= b.end && a.end >= b.start

/** Découpe un CIDR en sous-réseaux de longueur newMask (limité à `limit` résultats). */
export function splitCidr(c: ParsedCidr, newMask: number, limit = 256): ParsedCidr[] {
  if (newMask <= c.mask || newMask > bits(c.version)) return []
  const step = 1n << BigInt(bits(c.version) - newMask)
  const out: ParsedCidr[] = []
  for (let s = c.start; s <= c.end && out.length < limit; s += step) {
    out.push({ version: c.version, mask: newMask, start: s, end: s + step - 1n })
  }
  return out
}

export function ipsInRange(first: bigint, last: bigint, max: number): bigint[] {
  const out: bigint[] = []
  for (let a = first; a <= last && out.length < max; a++) out.push(a)
  return out
}
