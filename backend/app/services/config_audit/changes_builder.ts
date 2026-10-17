import { formatVlanSet } from '#services/config_audit/model'
import type { DetectedEvent } from '#services/config_audit/diff'
import type { ChangeType } from '#services/network_changes'

/** Brouillon d'un changement à créer pour un événement détecté (le serveur y ajoute équipement, site, dates, source). */
export interface ChangeDraft {
  title: string
  type: ChangeType
  description: string
  configBefore: string | null
  configAfter: string | null
  rollbackPlan: string
}

const MAX_LIST = 60
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** « 10,20,30-40 » ; au-delà de MAX_LIST VLAN, on n'écrit que leur nombre. */
const list = (vlans: number[]) => (vlans.length > MAX_LIST ? `${vlans.length} VLAN` : formatVlanSet(new Set(vlans)))

export function draftFor(event: DetectedEvent, device: string): ChangeDraft {
  switch (event.kind) {
    case 'l3_vlan_added': {
      const a = event.after
      return {
        title: cut(`VLAN ${event.vlan} : interface de niveau 3 ajoutée sur ${device} (${a.addresses.join(', ')})`, 200),
        type: 'vlan',
        description: `Interface VLAN de niveau 3 « ${a.interface} » détectée sur ${device} : ${a.addresses.join(', ')}${a.shutdown ? ' (désactivée)' : ''}.`,
        configBefore: null,
        configAfter: a.block,
        rollbackPlan: `Supprimer l'interface « ${a.interface} » sur ${device}, ou rétablir la configuration précédente de l'équipement.`,
      }
    }
    case 'l3_vlan_modified': {
      const b = event.before
      const a = event.after
      const addrChanged = b.addresses.join(',') !== a.addresses.join(',')
      const what = addrChanged ? 'adresse de niveau 3 modifiée' : a.shutdown ? 'interface de niveau 3 désactivée' : 'interface de niveau 3 réactivée'
      return {
        title: cut(`VLAN ${event.vlan} : ${what} sur ${device}`, 200),
        type: 'vlan',
        description: [
          `Interface VLAN « ${a.interface} » de ${device} modifiée.`,
          addrChanged ? `Adresses : ${b.addresses.join(', ') || 'aucune'} → ${a.addresses.join(', ') || 'aucune'}.` : null,
          b.shutdown !== a.shutdown ? `État : ${b.shutdown ? 'désactivée' : 'active'} → ${a.shutdown ? 'désactivée' : 'active'}.` : null,
        ].filter(Boolean).join('\n'),
        configBefore: b.block,
        configAfter: a.block,
        rollbackPlan: `Rétablir la configuration précédente de l'interface « ${a.interface} » sur ${device} (voir « configuration avant »).`,
      }
    }
    case 'trunk_modified': {
      const { port, before, after, added, removed, nativeChanged } = event
      const parts: string[] = []
      if (added.length) parts.push(`VLAN ajoutés : ${list(added)}`)
      if (removed.length) parts.push(`VLAN retirés : ${list(removed)}`)
      if (nativeChanged) parts.push(`VLAN natif : ${before?.native ?? 'aucun'} → ${after?.native ?? 'aucun'}`)
      const headline = !before ? `Trunk ${port} créé` : !after ? `Port ${port} : trunk retiré` : `Trunk ${port} modifié`
      return {
        title: cut(`${headline} sur ${device}${parts.length ? ` — ${parts.join(' ; ')}` : ''}`, 200),
        type: 'vlan',
        description: [`Port « ${port} » de ${device} (802.1Q).`, ...parts.map((p) => `${p}.`)].join('\n'),
        configBefore: before?.block ?? null,
        configAfter: after?.block ?? null,
        rollbackPlan: before
          ? `Rétablir la liste des VLAN et le VLAN natif du port « ${port} » sur ${device} (voir « configuration avant »).`
          : `Retirer la configuration trunk du port « ${port} » sur ${device}.`,
      }
    }
    case 'firewall_rule_added': {
      const r = event.rule
      return {
        title: cut(`Règle de pare-feu ${r.id}${r.name ? ` « ${r.name} »` : ''} ajoutée sur ${device} (${r.summary})`, 200),
        type: 'firewall_rule',
        description: `Règle ${r.id}${r.name ? ` « ${r.name} »` : ''} détectée dans la politique de ${device} : ${r.summary}.`,
        configBefore: null,
        configAfter: r.block,
        rollbackPlan: `Supprimer (ou désactiver) la règle ${r.id} sur ${device}.`,
      }
    }
  }
}
