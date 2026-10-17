import { formatVlanSet, toCidr, type ConfigModel } from '#services/config_audit/model'
import { blockText, exitBlocks, expandPorts, lines, newModel } from '#services/config_audit/drivers/common'
import { safeBlock } from '#services/config_audit/redact'
import type { ParseResult, SshDriver } from '#services/config_audit/drivers/types'

/**
 * HPE 2530 (ArubaOS-Switch / ProCurve) : « show running-config ». Tout est organisé par VLAN :
 *   vlan 120 / name … / untagged 1-10 / tagged 24,Trk1 / ip address 10.10.120.1 255.255.255.0 / exit
 * L3 = « ip address » dans le bloc du VLAN ; trunk = port « tagged » dans au moins un VLAN (le VLAN « untagged » du port est son natif).
 */
function parse(output: string): ParseResult {
  const all = lines(output)
  const model: ConfigModel = newModel()
  const tagged = new Map<string, Set<number>>()
  const untagged = new Map<string, number>()
  const excerpts = new Map<string, string[]>()

  for (const b of exitBlocks(all, (l) => /^vlan\s+\d+$/i.test(l))) {
    const vlan = Number(/^vlan\s+(\d+)/i.exec(b.header)![1])
    const addresses: string[] = []
    for (const l of b.body) {
      const ip = /^ip address\s+(\S+)\s+(\S+)\s*$/i.exec(l.trim())
      const cidr = ip ? toCidr(ip[1], ip[2]) : null
      if (cidr) addresses.push(cidr)
      const t = /^(tagged|untagged)\s+(.+)$/i.exec(l.trim())
      if (!t) continue
      for (const port of expandPorts(t[2])) {
        if (t[1].toLowerCase() === 'tagged') {
          if (!tagged.has(port)) tagged.set(port, new Set())
          tagged.get(port)!.add(vlan)
          excerpts.set(port, [...(excerpts.get(port) ?? []), `vlan ${vlan}\n   tagged ${port}`])
        } else if (!untagged.has(port)) untagged.set(port, vlan)
      }
    }
    if (addresses.length) {
      model.l3Vlans[String(vlan)] = { vlan, interface: `vlan ${vlan}`, addresses: [...new Set(addresses)].sort(), shutdown: false, block: blockText(b) }
    }
  }

  for (const [port, vlans] of tagged) {
    model.trunks[port] = { port, tagged: formatVlanSet(vlans), native: untagged.get(port) ?? null, block: safeBlock(excerpts.get(port)!.join('\n')) }
  }
  const complete = all.some((l) => /^hostname\s+/i.test(l.trim())) && all.some((l) => /^vlan\s+1\b/i.test(l.trim()))
  return { model, complete, problem: complete ? undefined : "La sortie ne ressemble pas à une configuration complète (nom d'hôte ou VLAN 1 absents)." }
}

export const hpeProcurve: SshDriver = {
  id: 'hpe_procurve', label: 'HPE 2530 (ArubaOS-Switch / ProCurve)', vendor: 'HPE', transport: 'ssh', defaultPort: 22, authTypes: ['password', 'key'], experimental: true,
  note: 'Le compte doit avoir le niveau « manager » (invite « # »).',
  prelude: ['no page'], command: 'show running-config', parse,
}
