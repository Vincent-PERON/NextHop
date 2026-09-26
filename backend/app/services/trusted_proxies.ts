import { BlockList, isIP } from 'node:net'

const KEYWORDS: Record<string, [string, number, 'ipv4' | 'ipv6'][]> = {
  loopback: [['127.0.0.0', 8, 'ipv4'], ['::1', 128, 'ipv6']],
  linklocal: [['169.254.0.0', 16, 'ipv4'], ['fe80::', 10, 'ipv6']],
  uniquelocal: [['10.0.0.0', 8, 'ipv4'], ['172.16.0.0', 12, 'ipv4'], ['192.168.0.0', 16, 'ipv4'], ['fc00::', 7, 'ipv6']],
}

/**
 * Construit le test « cette adresse est-elle un proxy de confiance ? » à partir d'une liste séparée par des virgules
 * (mots-clés loopback / linklocal / uniquelocal, adresses IP ou CIDR, comme proxy-addr). Une entrée invalide fait échouer le démarrage.
 */
export function trustedProxies(spec: string): (address: string) => boolean {
  const list = new BlockList()
  for (const raw of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (KEYWORDS[raw]) {
      for (const [net, prefix, type] of KEYWORDS[raw]) list.addSubnet(net, prefix, type)
      continue
    }
    const [addr, prefix] = raw.split('/')
    const version = isIP(addr)
    if (!version) throw new Error(`TRUSTED_PROXIES : entrée invalide « ${raw} »`)
    const type = version === 4 ? 'ipv4' : 'ipv6'
    if (prefix === undefined) list.addAddress(addr, type)
    else list.addSubnet(addr, Number(prefix), type)
  }
  return (address) => {
    // adresse IPv4 présentée en IPv6 (::ffff:172.18.0.3)
    const a = address.startsWith('::ffff:') ? address.slice(7) : address
    const version = isIP(a)
    return version !== 0 && list.check(a, version === 4 ? 'ipv4' : 'ipv6')
  }
}
