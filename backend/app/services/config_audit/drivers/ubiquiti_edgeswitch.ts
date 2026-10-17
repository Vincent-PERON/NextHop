import { formatVlanSet, parseVlanList, toCidr } from '#services/config_audit/model'
import { blockText, exitBlocks, lines, newModel } from '#services/config_audit/drivers/common'
import type { ParseResult, SshDriver } from '#services/config_audit/drivers/types'

/**
 * Ubiquiti EdgeSwitch (CLI de type FASTPATH) : « show running-config ».
 *   interface vlan 120 / routing / ip address 10.10.120.1 255.255.255.0 / exit
 *   interface 0/24 / vlan participation include 10,20 / vlan tagging 10,20 / vlan pvid 5 / exit
 * Les commutateurs UniFi (gérés par contrôleur, sans CLI de configuration complète) ne sont PAS pris en charge.
 */
function parse(output: string): ParseResult {
  const all = lines(output)
  const model = newModel()

  for (const b of exitBlocks(all, (l) => /^interface\s+/i.test(l))) {
    const svi = /^interface\s+vlan\s+(\d{1,4})$/i.exec(b.header)
    if (svi) {
      const addresses: string[] = []
      for (const l of b.body) {
        const a = /^ip address\s+(\S+)\s+(\S+)\s*$/i.exec(l)
        const cidr = a ? toCidr(a[1], a[2]) : null
        if (cidr) addresses.push(cidr)
      }
      const vlan = Number(svi[1])
      if (addresses.length) model.l3Vlans[String(vlan)] = { vlan, interface: `vlan ${vlan}`, addresses: [...new Set(addresses)].sort(), shutdown: b.body.some((l) => /^shutdown$/i.test(l)), block: blockText(b) }
      continue
    }
    const port = /^interface\s+(\d+\/\d+)$/i.exec(b.header)?.[1]
    if (!port) continue
    const tagged = new Set<number>()
    let native: number | null = null
    for (const l of b.body) {
      const t = /^vlan tagging\s+(.+)$/i.exec(l)
      if (t) {
        const set = parseVlanList(t[1])
        if (set && set !== 'all') for (const v of set) tagged.add(v)
      }
      const p = /^vlan pvid\s+(\d+)$/i.exec(l)
      if (p) native = Number(p[1])
    }
    if (tagged.size) model.trunks[port] = { port, tagged: formatVlanSet(tagged), native, block: blockText(b) }
  }

  const complete = all.some((l) => /^vlan database\b/i.test(l.trim()) || /^interface\s+/i.test(l.trim()))
  return { model, complete, problem: complete ? undefined : 'La sortie ne ressemble pas à une configuration : configuration incomplète.' }
}

export const ubiquitiEdgeswitch: SshDriver = {
  id: 'ubiquiti_edgeswitch', label: 'Ubiquiti EdgeSwitch', vendor: 'Ubiquiti', transport: 'ssh', defaultPort: 22, authTypes: ['password', 'key'], experimental: true,
  note: 'Commutateurs UniFi non pris en charge (pas de CLI de configuration complète).',
  prelude: ['terminal length 0'], command: 'show running-config', parse,
}
