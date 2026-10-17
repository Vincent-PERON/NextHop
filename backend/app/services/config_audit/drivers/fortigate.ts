import { sortedUnique, toCidr } from '#services/config_audit/model'
import { newModel } from '#services/config_audit/drivers/common'
import { safeBlock } from '#services/config_audit/redact'
import type { ParseResult, RestDriver } from '#services/config_audit/drivers/types'

/**
 * Fortinet FortiGate (FortiOS) par API REST (jeton d'un administrateur API en LECTURE SEULE) :
 *   GET /api/v2/cmdb/system/interface  → interfaces VLAN de niveau 3 (type « vlan », avec adresse IP)
 *   GET /api/v2/cmdb/firewall/policy   → règles de pare-feu
 * La réponse est du JSON structuré : pas d'analyse de texte. Seuls les champs utiles sont conservés (aucun secret n'est demandé).
 */
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const names = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str((x as { name?: unknown })?.name)).filter(Boolean) : [])
const q = (v: string) => `"${v.replace(/["\\]/g, '')}"`

function results(x: unknown): Record<string, unknown>[] | null {
  const r = (x as { results?: unknown })?.results
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : null
}

function parse(responses: Record<string, unknown>): ParseResult {
  const model = newModel()
  const interfaces = results(responses.interfaces)
  const policies = results(responses.policies)
  if (!interfaces || !policies) return { model, complete: false, problem: 'Réponse de l’API incomplète (interfaces ou règles absentes).' }

  const seen = new Map<number, number>()
  for (const i of interfaces) {
    const vlan = Number(i.vlanid)
    const name = str(i.name)
    if (!Number.isInteger(vlan) || vlan < 1 || vlan > 4094 || !name) continue
    const ip = str(i.ip).split(/\s+/)
    const addresses: string[] = []
    const main = ip.length === 2 && ip[0] !== '0.0.0.0' ? toCidr(ip[0], ip[1]) : null
    if (main) addresses.push(main)
    for (const s of Array.isArray(i.secondaryip) ? (i.secondaryip as Record<string, unknown>[]) : []) {
      const p = str(s.ip).split(/\s+/)
      const c = p.length === 2 ? toCidr(p[0], p[1]) : null
      if (c) addresses.push(c)
    }
    if (!addresses.length) continue // interface VLAN sans adresse : pas de niveau 3
    const n = (seen.get(vlan) ?? 0) + 1
    seen.set(vlan, n)
    const key = n === 1 ? String(vlan) : `${vlan}-${name}`
    const block = [
      'config system interface', `    edit ${q(name)}`, `        set vlanid ${vlan}`, `        set interface ${q(str(i.interface))}`,
      `        set ip ${str(i.ip)}`, ...(addresses.length > 1 ? [`        # adresses : ${addresses.join(', ')}`] : []), '    next', 'end',
    ].join('\n')
    model.l3Vlans[key] = { vlan, interface: name, addresses: sortedUnique(addresses), shutdown: str(i.status) === 'down', block: safeBlock(block) }
  }

  for (const p of policies) {
    const id = str(p.policyid)
    if (!id) continue
    const src = names(p.srcintf).join(' ')
    const dst = names(p.dstintf).join(' ')
    const action = str(p.action) || 'deny'
    const name = str(p.name) || null
    const block = [
      'config firewall policy', `    edit ${id}`, ...(name ? [`        set name ${q(name)}`] : []),
      `        set srcintf ${names(p.srcintf).map(q).join(' ')}`, `        set dstintf ${names(p.dstintf).map(q).join(' ')}`,
      `        set srcaddr ${names(p.srcaddr).map(q).join(' ')}`, `        set dstaddr ${names(p.dstaddr).map(q).join(' ')}`,
      `        set action ${action}`, `        set service ${names(p.service).map(q).join(' ')}`,
      ...(str(p.schedule) ? [`        set schedule ${q(str(p.schedule))}`] : []), ...(str(p.nat) ? [`        set nat ${str(p.nat)}`] : []),
      '    next', 'end',
    ].join('\n')
    model.rules[id] = { id, name, summary: `${src} → ${dst} · ${action}`, block: safeBlock(block) }
  }
  return { model, complete: true }
}

/** Nom de VDOM valide (jamais inséré tel quel dans une adresse sans contrôle). */
export const VDOM = /^[A-Za-z0-9_.-]{1,31}$/

export const fortigate: RestDriver = {
  id: 'fortigate', label: 'Fortinet FortiGate (API REST)', vendor: 'Fortinet', transport: 'rest', defaultPort: 443, authTypes: ['token'], experimental: true,
  note: 'Jeton d’un administrateur API avec un profil en lecture seule.',
  endpoints(vdom) {
    const qs = vdom && VDOM.test(vdom) ? `?vdom=${encodeURIComponent(vdom)}` : ''
    return [
      { key: 'interfaces', path: `/api/v2/cmdb/system/interface${qs}` },
      { key: 'policies', path: `/api/v2/cmdb/firewall/policy${qs}` },
    ]
  },
  parse,
}
