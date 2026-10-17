import { formatVlanSet, parseVlanList, toCidr, type Trunk } from '#services/config_audit/model'
import { blockText, indentedBlocks, lines, newModel } from '#services/config_audit/drivers/common'
import type { ParseResult, SshDriver } from '#services/config_audit/drivers/types'

/**
 * HPE 5130 / 5120 (Comware 7) : « display current-configuration ». Blocs séparés par « # » :
 *   interface Vlan-interface120 / ip address 10.10.120.1 255.255.255.0
 *   interface GigabitEthernet1/0/24 / port link-type trunk / port trunk permit vlan 10 20 30 to 40 / port trunk pvid vlan 5
 */
function parse(output: string): ParseResult {
  const all = lines(output)
  const model = newModel()

  for (const b of indentedBlocks(all)) {
    const svi = /^interface\s+vlan-interface\s*(\d{1,4})$/i.exec(b.header)
    if (svi) {
      const addresses: string[] = []
      for (const l of b.body) {
        const a = /^\s*ip address\s+(\S+)\s+(\S+)(?:\s+sub)?\s*$/i.exec(l)
        const cidr = a ? toCidr(a[1], a[2]) : null
        if (cidr) addresses.push(cidr)
      }
      const vlan = Number(svi[1])
      if (addresses.length) model.l3Vlans[String(vlan)] = {
        vlan, interface: `Vlan-interface${vlan}`, addresses: [...new Set(addresses)].sort(),
        shutdown: b.body.some((l) => /^\s*shutdown\s*$/i.test(l)), block: blockText(b),
      }
      continue
    }
    if (!/^interface\s+/i.test(b.header)) continue

    const linkType = b.body.map((l) => /^\s*port link-type\s+(\S+)/i.exec(l)?.[1]?.toLowerCase()).find(Boolean)
    if (linkType !== 'trunk' && linkType !== 'hybrid') continue
    const vlans = new Set<number>()
    let all_ = false
    let any = false
    let native: number | null = null
    for (const l of b.body) {
      const t = linkType === 'trunk' ? /^\s*port trunk permit vlan\s+(.+?)\s*$/i.exec(l) : /^\s*port hybrid vlan\s+(.+?)\s+tagged\s*$/i.exec(l)
      if (t) {
        const set = parseVlanList(t[1])
        any = true
        if (set === 'all') all_ = true
        else if (set) for (const v of set) vlans.add(v)
      }
      const p = (linkType === 'trunk' ? /^\s*port trunk pvid vlan\s+(\d+)/i : /^\s*port hybrid pvid vlan\s+(\d+)/i).exec(l)
      if (p) native = Number(p[1])
    }
    if (linkType === 'trunk' && !any) vlans.add(1) // par défaut un trunk Comware ne laisse passer que le VLAN 1
    const port = b.header.replace(/^interface\s+/i, '')
    const t: Trunk = { port, tagged: all_ ? 'all' : formatVlanSet(vlans), native, block: blockText(b) }
    model.trunks[port] = t
  }

  const last = all.filter((l) => l.trim()).pop()?.trim()
  const complete = last === 'return'
  return { model, complete, problem: complete ? undefined : "La sortie ne se termine pas par « return » : configuration incomplète." }
}

export const hpeComware: SshDriver = {
  id: 'hpe_comware', label: 'HPE 5130 / 5120 (Comware)', vendor: 'HPE', transport: 'ssh', defaultPort: 22, authTypes: ['password', 'key'], experimental: true,
  prelude: ['screen-length disable'], command: 'display current-configuration', parse,
}
