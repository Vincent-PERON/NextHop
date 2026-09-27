// Calculateur de masque réseau IPv4, entièrement côté client (aucun appel serveur nécessaire).

export interface SubnetCalcResult {
  ip: string
  prefix: number
  netmask: string
  wildcard: string
  network: string
  broadcast: string
  firstHost: string
  lastHost: string
  usableHosts: number
  totalAddresses: number
  ipClass: string
}

function parseIp(s: string): number | null {
  const m = s.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return null
  const parts = m.slice(1, 5).map(Number)
  if (parts.some((p) => p < 0 || p > 255)) return null
  return (parts[0] * 2 ** 24 + parts[1] * 2 ** 16 + parts[2] * 2 ** 8 + parts[3]) >>> 0
}

function ipToStr(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
}

/** Longueur de préfixe si `s` est un masque décimal pointé valide (suite contiguë de 1 puis de 0), sinon null. */
function prefixFromMaskStr(s: string): number | null {
  const n = parseIp(s)
  if (n === null) return null
  let seenZero = false
  let count = 0
  for (let i = 31; i >= 0; i--) {
    const bit = (n >>> i) & 1
    if (bit === 1) {
      if (seenZero) return null
      count++
    } else seenZero = true
  }
  return count
}

function maskFromPrefix(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
}

function classOf(n: number): string {
  const first = (n >>> 24) & 255
  if (first < 128) return 'A'
  if (first < 192) return 'B'
  if (first < 224) return 'C'
  if (first < 240) return 'D (multidiffusion)'
  return 'E (réservée)'
}

export interface MaskTableRow {
  prefix: number
  netmask: string
  wildcard: string
  totalAddresses: number
  usableHosts: number
}

/** Table de référence des masques (aide-mémoire), indépendante de toute saisie. `from` : premier préfixe listé (/0 par défaut). */
export function subnetMaskTable(from = 0): MaskTableRow[] {
  const rows: MaskTableRow[] = []
  for (let prefix = from; prefix <= 32; prefix++) {
    const mask = maskFromPrefix(prefix)
    const total = 2 ** (32 - prefix)
    const usableHosts = prefix >= 31 ? (prefix === 32 ? 1 : 2) : total - 2
    rows.push({ prefix, netmask: ipToStr(mask), wildcard: ipToStr(~mask >>> 0), totalAddresses: total, usableHosts })
  }
  return rows
}

/** Accepte "ip/préfixe", "ip/masque", "ip masque" ou une adresse seule (traitée en /32). Renvoie null si invalide. */
export function calcSubnet(input: string): SubnetCalcResult | null {
  const raw = input.trim()
  if (!raw) return null

  const sep = raw.match(/^([^\s/]+)[\s/]+(.+)$/)
  const ipPart = sep ? sep[1] : raw
  const maskPart = sep ? sep[2].trim() : undefined

  const ipNum = parseIp(ipPart)
  if (ipNum === null) return null

  let prefix: number
  if (maskPart === undefined) {
    prefix = 32
  } else if (/^\d{1,2}$/.test(maskPart)) {
    prefix = Number(maskPart)
    if (prefix < 0 || prefix > 32) return null
  } else {
    const p = prefixFromMaskStr(maskPart)
    if (p === null) return null
    prefix = p
  }

  const mask = maskFromPrefix(prefix)
  const network = (ipNum & mask) >>> 0
  const wildcard = ~mask >>> 0
  const broadcast = (network | wildcard) >>> 0
  const total = 2 ** (32 - prefix)

  let usableHosts: number, first: number, last: number
  if (prefix >= 31) {
    usableHosts = prefix === 32 ? 1 : 2
    first = network
    last = broadcast
  } else {
    usableHosts = total - 2
    first = (network + 1) >>> 0
    last = (broadcast - 1) >>> 0
  }

  return {
    ip: ipToStr(ipNum),
    prefix,
    netmask: ipToStr(mask),
    wildcard: ipToStr(wildcard),
    network: ipToStr(network),
    broadcast: ipToStr(broadcast),
    firstHost: ipToStr(first),
    lastHost: ipToStr(last),
    usableHosts,
    totalAddresses: total,
    ipClass: classOf(ipNum),
  }
}
