import { formatVlanSet, toCidr } from '#services/config_audit/model'
import { expandPorts, lines, newModel } from '#services/config_audit/drivers/common'
import { safeBlock } from '#services/config_audit/redact'
import type { ParseResult, SshDriver } from '#services/config_audit/drivers/types'

/**
 * Extreme EXOS : « show configuration » (suite de commandes) :
 *   create vlan "v120" / configure vlan v120 tag 120 / configure vlan v120 add ports 1:24 tagged
 *   configure vlan v120 ipaddress 10.10.120.1 255.255.255.0
 */
const NAME = '"?([^"\\s]+)"?'

function parse(output: string): ParseResult {
  const all = lines(output)
  const model = newModel()
  const tagOf = new Map<string, number>([['default', 1]])
  const display = new Map<string, string>([['default', 'Default']])
  const addrs = new Map<string, string[]>()
  const vlanLines = new Map<string, string[]>()
  const portLines: { vlan: string; line: string; ports: string[]; tagged: boolean }[] = []
  const members = new Map<string, Map<string, boolean>>() // vlan -> port -> tagged

  const see = (raw: string, line: string) => {
    const key = raw.toLowerCase()
    display.set(key, raw)
    vlanLines.set(key, [...(vlanLines.get(key) ?? []), line])
    return key
  }

  for (const raw of all) {
    const l = raw.trim()
    let m: RegExpExecArray | null
    if ((m = new RegExp(`^create vlan\\s+${NAME}(?:\\s+tag\\s+(\\d+))?`, 'i').exec(l))) {
      const key = see(m[1], l)
      if (m[2]) tagOf.set(key, Number(m[2]))
    } else if ((m = new RegExp(`^configure vlan\\s+${NAME}\\s+tag\\s+(\\d+)`, 'i').exec(l))) {
      tagOf.set(see(m[1], l), Number(m[2]))
    } else if ((m = new RegExp(`^configure vlan\\s+${NAME}\\s+ipaddress\\s+(\\S+)(?:\\s+(\\S+))?\\s*$`, 'i').exec(l))) {
      const key = see(m[1], l)
      const first = m[2]
      const second = m[3]
      const c = second ? toCidr(first, second) : /^\d+\.\d+\.\d+\.\d+\/\d+$/.test(first) ? toCidr(first.split('/')[0], first.split('/')[1]) : null
      if (c) addrs.set(key, [...(addrs.get(key) ?? []), c])
    } else if ((m = new RegExp(`^configure vlan\\s+${NAME}\\s+add ports?\\s+(\\S+)(?:\\s+(tagged|untagged))?\\s*$`, 'i').exec(l))) {
      const key = see(m[1], l)
      const ports = expandPorts(m[2])
      const tagged = (m[3] ?? 'untagged').toLowerCase() === 'tagged'
      portLines.push({ vlan: key, line: l, ports, tagged })
      if (!members.has(key)) members.set(key, new Map())
      for (const p of ports) members.get(key)!.set(p, tagged)
    } else if ((m = new RegExp(`^configure vlan\\s+${NAME}\\s+delete ports?\\s+(\\S+)`, 'i').exec(l))) {
      const key = see(m[1], l)
      for (const p of expandPorts(m[2])) members.get(key)?.delete(p)
    }
  }

  for (const [key, list] of addrs) {
    const vlan = tagOf.get(key)
    if (vlan === undefined) continue // VLAN sans étiquette (ex. « Mgmt », hors bande) : pas une interface VLAN routée
    const own = vlanLines.get(key) ?? []
    model.l3Vlans[String(vlan)] = {
      vlan, interface: display.get(key) ?? key, addresses: [...new Set(list)].sort(), shutdown: false,
      block: safeBlock(own.filter((x) => !/ add ports?/i.test(x)).join('\n')),
    }
  }

  const tagged = new Map<string, Set<number>>()
  const untagged = new Map<string, number>()
  for (const [key, ports] of members) {
    const vlan = tagOf.get(key)
    if (vlan === undefined) continue
    for (const [port, isTagged] of ports) {
      if (isTagged) {
        if (!tagged.has(port)) tagged.set(port, new Set())
        tagged.get(port)!.add(vlan)
      } else if (!untagged.has(port)) untagged.set(port, vlan)
    }
  }
  for (const [port, vlans] of tagged) {
    const own = portLines.filter((p) => p.tagged && p.ports.includes(port)).map((p) => p.line)
    model.trunks[port] = { port, tagged: formatVlanSet(vlans), native: untagged.get(port) ?? null, block: safeBlock(own.join('\n')) }
  }

  const complete = all.some((l) => /^create vlan\b/i.test(l.trim()) || /^configure vlan default\b/i.test(l.trim()) || /Module vlan configuration/i.test(l))
  return { model, complete, problem: complete ? undefined : "Aucune configuration de VLAN trouvée dans la sortie : configuration incomplète." }
}

export const extremeExos: SshDriver = {
  id: 'extreme_exos', label: 'Extreme EXOS', vendor: 'Extreme Networks', transport: 'ssh', defaultPort: 22, authTypes: ['password', 'key'], experimental: true,
  prelude: ['disable clipaging'], command: 'show configuration', parse,
}
