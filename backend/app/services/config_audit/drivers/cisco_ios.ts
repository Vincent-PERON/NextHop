import { expandVlans, formatVlanSet, parseVlanList, sortedUnique, toCidr, type Trunk } from '#services/config_audit/model'
import { blockText, indentedBlocks, lines, newModel } from '#services/config_audit/drivers/common'
import type { ParseResult, SshDriver } from '#services/config_audit/drivers/types'

/** Cisco IOS / IOS-XE (Catalyst) : « show running-config ». SVI = « interface VlanN » ; trunk = « switchport mode trunk ». */
function parse(output: string): ParseResult {
  const all = lines(output)
  const model = newModel()

  for (const b of indentedBlocks(all)) {
    const svi = /^interface\s+vlan\s*(\d{1,4})$/i.exec(b.header)
    if (svi) {
      const addresses: string[] = []
      for (const l of b.body) {
        const a = /^\s*ip address\s+(\S+)\s+(\S+)(?:\s+secondary)?\s*$/i.exec(l)
        const cidr = a ? toCidr(a[1], a[2]) : null
        if (cidr) addresses.push(cidr)
      }
      const vlan = Number(svi[1])
      if (addresses.length) model.l3Vlans[String(vlan)] = {
        vlan, interface: b.header.replace(/^interface\s+/i, ''), addresses: sortedUnique(addresses),
        shutdown: b.body.some((l) => /^\s*shutdown\s*$/i.test(l)), block: blockText(b),
      }
      continue
    }
    if (!/^interface\s+/i.test(b.header)) continue

    let trunk = false
    let allowed: Set<number> | 'all' = 'all'
    let native: number | null = null
    for (const l of b.body) {
      if (/^\s*switchport mode trunk\s*$/i.test(l)) trunk = true
      const n = /^\s*switchport trunk native vlan\s+(\d+)\s*$/i.exec(l)
      if (n) native = Number(n[1])
      const v = /^\s*switchport trunk allowed vlan\s+(.+?)\s*$/i.exec(l)
      if (!v) continue
      const arg = v[1]
      const op = /^(add|remove|except)\s+(.+)$/i.exec(arg)
      if (/^all$/i.test(arg)) allowed = 'all'
      else if (/^none$/i.test(arg)) allowed = new Set()
      else if (op) {
        const list = parseVlanList(op[2])
        if (list === null) continue
        const current: Set<number> = allowed === 'all' ? expandVlans('all') : new Set(allowed)
        const other = list === 'all' ? expandVlans('all') : list
        const kind = op[1].toLowerCase()
        if (kind === 'add') for (const x of other) current.add(x)
        else if (kind === 'remove') for (const x of other) current.delete(x)
        else allowed = new Set([...expandVlans('all')].filter((x) => !other.has(x)))
        if (kind !== 'except') allowed = current
      } else {
        const list = parseVlanList(arg)
        if (list !== null) allowed = list
      }
    }
    if (!trunk) continue
    const port = b.header.replace(/^interface\s+/i, '')
    const t: Trunk = { port, tagged: allowed === 'all' ? 'all' : formatVlanSet(allowed), native, block: blockText(b) }
    model.trunks[port] = t
  }

  const last = all.filter((l) => l.trim()).pop()?.trim()
  const complete = last === 'end'
  return { model, complete, problem: complete ? undefined : "La sortie ne se termine pas par « end » : configuration incomplète." }
}

export const ciscoIos: SshDriver = {
  id: 'cisco_ios', label: 'Cisco IOS / IOS-XE', vendor: 'Cisco', transport: 'ssh', defaultPort: 22, authTypes: ['password', 'key'], experimental: true,
  prelude: ['terminal length 0'], command: 'show running-config', parse,
}
