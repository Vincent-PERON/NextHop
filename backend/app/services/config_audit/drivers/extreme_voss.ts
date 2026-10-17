import { formatVlanSet, toCidr } from '#services/config_audit/model'
import { blockText, exitBlocks, expandPorts, lines, newModel } from '#services/config_audit/drivers/common'
import { safeBlock } from '#services/config_audit/redact'
import type { ParseResult, SshDriver } from '#services/config_audit/drivers/types'

/**
 * Extreme VOSS (Fabric Engine) : « show running-config ».
 *   vlan create 120 name "Visiteurs" type port-mstprstp 0      vlan members 120 1/1-1/10,1/24
 *   interface Vlan 120 / ip address 10.10.120.1 255.255.255.0 / exit
 *   interface GigabitEthernet 1/24 / encapsulation dot1q / default-vlan-id 5 / exit
 * L3 = « interface Vlan N » avec « ip address » ; trunk = port en « encapsulation dot1q » (VLAN transportés = VLAN dont il est membre).
 */
function parse(output: string): ParseResult {
  const all = lines(output)
  const model = newModel()
  const members = new Map<string, Set<number>>() // port -> vlans
  const memberLines = new Map<string, string[]>()

  for (const raw of all) {
    const l = raw.trim()
    const m = /^vlan members\s+(?:(add|remove)\s+)?(\d{1,4})\s+(\S+)(?:\s+portmember)?\s*$/i.exec(l)
    if (!m) continue
    const vlan = Number(m[2])
    for (const port of expandPorts(m[3])) {
      if (!members.has(port)) members.set(port, new Set())
      if ((m[1] ?? 'add').toLowerCase() === 'remove') members.get(port)!.delete(vlan)
      else {
        members.get(port)!.add(vlan)
        memberLines.set(port, [...(memberLines.get(port) ?? []), l])
      }
    }
  }

  const header = (l: string) => /^interface\s+/i.test(l)
  for (const b of exitBlocks(all, header)) {
    const svi = /^interface\s+vlan\s+(\d{1,4})$/i.exec(b.header)
    if (svi) {
      const addresses: string[] = []
      for (const l of b.body) {
        const a = /^ip address\s+(\S+)\s+(\S+)(?:\s+\d+)?\s*$/i.exec(l)
        const cidr = a ? toCidr(a[1], a[2]) : null
        if (cidr) addresses.push(cidr)
      }
      const vlan = Number(svi[1])
      if (addresses.length) model.l3Vlans[String(vlan)] = { vlan, interface: `Vlan ${vlan}`, addresses: [...new Set(addresses)].sort(), shutdown: b.body.some((l) => /^shutdown$/i.test(l)), block: blockText(b) }
      continue
    }
    const port = /^interface\s+(?:gigabitethernet|fastethernet|ethernet|mlt|[a-z]+ethernet)\s+(\S+)$/i.exec(b.header)?.[1]
    if (!port || !b.body.some((l) => /^encapsulation dot1q$/i.test(l))) continue
    const native = b.body.map((l) => /^default-vlan-id\s+(\d+)/i.exec(l)?.[1]).find(Boolean)
    model.trunks[port] = {
      port, tagged: formatVlanSet(members.get(port) ?? new Set()), native: native ? Number(native) : null,
      block: safeBlock([blockText(b), ...(memberLines.get(port) ?? [])].join('\n')),
    }
  }

  const complete = all.some((l) => /^vlan create\b/i.test(l.trim()) || /^interface\s+vlan\s+\d+/i.test(l.trim()))
  return { model, complete, problem: complete ? undefined : 'Aucune configuration de VLAN trouvée dans la sortie : configuration incomplète.' }
}

export const extremeVoss: SshDriver = {
  id: 'extreme_voss', label: 'Extreme VOSS (Fabric Engine)', vendor: 'Extreme Networks', transport: 'ssh', defaultPort: 22, authTypes: ['password', 'key'], experimental: true,
  prelude: ['terminal more disable'], command: 'show running-config', parse,
}
