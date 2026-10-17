import { expandVlans, type ConfigModel, type FirewallRule, type L3Vlan, type Trunk } from '#services/config_audit/model'

/**
 * Détection des changements entre deux modèles normalisés. Périmètre fixé par l'exploitant — rien d'autre n'est détecté :
 *   - interface VLAN de niveau 3 : ajoutée, ou adresse(s) / état modifiés ;
 *   - port trunk 802.1Q : VLAN transportés ou VLAN natif modifiés (y compris un port qui devient trunk ou cesse de l'être) ;
 *   - règle de pare-feu : AJOUTÉE (une règle modifiée ou retirée n'est pas détectée).
 */
export type DetectedEvent =
  | { kind: 'l3_vlan_added'; vlan: number; before: null; after: L3Vlan }
  | { kind: 'l3_vlan_modified'; vlan: number; before: L3Vlan; after: L3Vlan }
  | { kind: 'trunk_modified'; port: string; before: Trunk | null; after: Trunk | null; added: number[]; removed: number[]; nativeChanged: boolean }
  | { kind: 'firewall_rule_added'; rule: FirewallRule }

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

/** Compare la référence `prev` au nouvel état `next`. Résultat trié de façon stable (VLAN, ports, règles). */
export function detect(prev: ConfigModel, next: ConfigModel): DetectedEvent[] {
  const events: DetectedEvent[] = []

  for (const key of Object.keys(next.l3Vlans).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    const after = next.l3Vlans[key]
    const before = prev.l3Vlans[key]
    if (!before) events.push({ kind: 'l3_vlan_added', vlan: after.vlan, before: null, after })
    else if (!sameList(before.addresses, after.addresses) || before.shutdown !== after.shutdown) {
      events.push({ kind: 'l3_vlan_modified', vlan: after.vlan, before, after })
    }
  }

  const ports = new Set([...Object.keys(prev.trunks), ...Object.keys(next.trunks)])
  for (const port of [...ports].sort(naturalCompare)) {
    const before = prev.trunks[port] ?? null
    const after = next.trunks[port] ?? null
    if (before && after && before.tagged === after.tagged && before.native === after.native) continue
    const was = before ? expandVlans(before.tagged) : new Set<number>()
    const now = after ? expandVlans(after.tagged) : new Set<number>()
    events.push({
      kind: 'trunk_modified',
      port,
      before,
      after,
      added: [...now].filter((v) => !was.has(v)).sort((a, b) => a - b),
      removed: [...was].filter((v) => !now.has(v)).sort((a, b) => a - b),
      nativeChanged: (before?.native ?? null) !== (after?.native ?? null),
    })
  }

  for (const id of Object.keys(next.rules).sort(naturalCompare)) {
    if (!prev.rules[id]) events.push({ kind: 'firewall_rule_added', rule: next.rules[id] })
  }
  return events
}
