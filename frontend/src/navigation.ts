import { BadgeCheck, Boxes, Building2, GitCommitHorizontal, Radar, Siren, CircleArrowUp, Calculator, ClipboardCheck, ClipboardList, Fingerprint, KeyRound, SlidersHorizontal, Cpu, Factory, ListPlus, Mail, MapPin, Network, Phone, PhoneIncoming, ScrollText, ShieldCheck, Tags, UserRound, Users, Upload, Waypoints, Server, Zap } from 'lucide-vue-next'
import type { Requirement } from '@/stores/auth'


export type ModuleKey = 'pabx_circuit' | 'fiber_circuit' | 'phpipam_import' | 'rack_inspection' | 'exploitation'
export interface NavLeaf { to: string; label: string; icon: any; perms?: Requirement[]; superuser?: boolean; moduleKey?: ModuleKey; requiresLdapSso?: boolean }
export interface NavItem { label: string; icon: any; to?: string; children?: NavLeaf[]; perms?: Requirement[]; superuser?: boolean; moduleKey?: ModuleKey; requiresLdapSso?: boolean }
export interface NavSection { title: string; items: NavItem[] }

export const appNav: NavSection[] = [
  { title: 'Réseau', items: [
    { to: '/network/subnets', label: 'Adresses IP', icon: Network, perms: [['view', 'subnet']] },
    { to: '/network/vlans', label: 'Vlans', icon: Waypoints, perms: [['view', 'vlan']] },
    { to: '/fiber-circuits', label: 'Liaison Fibres', icon: Zap, perms: [['view', 'fiber_circuit']], moduleKey: 'fiber_circuit' },
  ] },
  { title: 'Téléphonie', items: [
    { to: '/toip/pabx-circuits', label: 'Équipements PABX', icon: Phone, perms: [['view', 'pabx_circuit']], moduleKey: 'pabx_circuit' },
    { to: '/toip/sda', label: 'SDA', icon: PhoneIncoming, perms: [['view', 'sda_number']], moduleKey: 'pabx_circuit' },
  ] },
  { title: 'Rack', items: [
    { to: '/racks', label: 'Baies', icon: Server, perms: [['view', 'rack']] },
    { to: '/ronde', label: 'Ronde des baies', icon: ClipboardCheck, perms: [['view', 'rack_inspection_round']], moduleKey: 'rack_inspection' },
  ] },
  { title: 'Exploitation', items: [
    { to: '/exploitation/changes', label: 'Journal des changements', icon: GitCommitHorizontal, perms: [['view', 'network_change']], moduleKey: 'exploitation' },
    { to: '/exploitation/incidents', label: 'Incidents', icon: Siren, perms: [['view', 'network_incident']], moduleKey: 'exploitation' },
  ] },
  { title: 'Outils', items: [
    { to: '/tools/subnet-calculator', label: 'Calculateur de masque', icon: Calculator },
    { to: '/tools/mac-vendor', label: 'MAC address lookup', icon: Fingerprint },
  ] },
]

// Tout l'espace Administration est réservé aux super-utilisateurs
export const adminNav: NavSection[] = [
  { title: 'Administration', items: [
    { label: 'Paramètres généraux', icon: SlidersHorizontal, superuser: true, children: [
      { to: '/admin/company', label: 'Société', icon: Building2, superuser: true },
      { to: '/admin/auth', label: 'Connexion (LDAP / SSO)', icon: KeyRound, superuser: true },
      { to: '/admin/email', label: 'Paramètres e-mails', icon: Mail, superuser: true },
    ] },
    { label: 'IPAM', icon: Network, superuser: true, children: [
      { to: '/admin/sites', label: 'Sites & groupes', icon: MapPin, superuser: true },
      { to: '/admin/subnets', label: 'Sous-réseaux', icon: Network, superuser: true },
      { to: '/admin/vlans', label: 'VLAN', icon: Waypoints, superuser: true },
      { to: '/admin/snmp-devices', label: 'Équipements de découverte SNMP', icon: Radar, superuser: true },
      { to: '/admin/custom-fields', label: 'Champs personnalisés', icon: ListPlus, superuser: true },
    ] },
    { label: 'Rondes de baies', icon: ClipboardList, superuser: true, children: [
      { to: '/admin/rack-inspection/checklist', label: 'Checklist', icon: ClipboardList, superuser: true, moduleKey: 'rack_inspection' },
      { to: '/admin/rack-inspection/schedules', label: 'Plannings', icon: ClipboardList, superuser: true, moduleKey: 'rack_inspection' },
      { to: '/admin/rack-inspection/recipients', label: 'Destinataires des comptes-rendus', icon: Mail, superuser: true, moduleKey: 'rack_inspection' },
      { to: '/admin/rack-inspection/rounds', label: 'Rondes générées', icon: ClipboardCheck, superuser: true, moduleKey: 'rack_inspection' },
    ] },
    { label: 'Exploitation', icon: Radar, superuser: true, children: [
      { to: '/admin/exploitation/sources', label: 'Collecte des configurations', icon: Radar, superuser: true, moduleKey: 'exploitation' },
    ] },
    { label: 'Baies', icon: Server, superuser: true, children: [
      { to: '/admin/racks/devices', label: 'Équipements', icon: Cpu, superuser: true },
      { to: '/admin/racks/manufacturers', label: 'Fabricants', icon: Factory, superuser: true },
      { to: '/admin/racks/kinds', label: "Types d'équipement", icon: Tags, superuser: true },
      { to: '/admin/racks/roles', label: 'Rôles', icon: Tags, superuser: true },
    ] },
    { label: 'Utilisateurs', icon: Users, superuser: true, children: [
      { to: '/admin/users', label: 'Utilisateurs', icon: UserRound, superuser: true },
      { to: '/admin/groups', label: 'Groupes', icon: Users, superuser: true },
      { to: '/admin/permissions', label: 'Autorisations', icon: ShieldCheck, superuser: true },
    ] },
    { to: '/admin/audit', label: "Journal d'audit", icon: ScrollText, superuser: true },
    { label: 'Import/Export', icon: Upload, superuser: true, children: [
      { to: '/admin/phpipam-import', label: 'Import phpIPAM', icon: Upload, superuser: true, moduleKey: 'phpipam_import' },
    ] },
    { to: '/admin/updates', label: 'Mises à jour', icon: CircleArrowUp, superuser: true },
    { to: '/admin/modules', label: 'Modules', icon: BadgeCheck, superuser: true },
  ] },
]

interface Gate { can: (a: string, t: string) => boolean; isSuperuser: boolean; enabledModules?: Partial<Record<ModuleKey, boolean>> }
const allowed = (n: { perms?: Requirement[]; superuser?: boolean; moduleKey?: ModuleKey; requiresLdapSso?: boolean }, auth: Gate) => {
  if (n.moduleKey && !(auth.enabledModules?.[n.moduleKey] ?? true)) return false
  return n.superuser ? auth.isSuperuser : (n.perms ?? []).every(([a, t]) => auth.can(a, t))
}

/** Menu filtré selon les droits (les groupes sans entrée visible disparaissent). */
export function visibleNav(nav: NavSection[], auth: Gate): NavSection[] {
  return nav
    .map((s) => ({
      ...s,
      items: s.items
        .map((i) => (i.children ? { ...i, children: i.children.filter((c) => allowed(c, auth)) } : i))
        .filter((i) => (i.children ? i.children.length > 0 : allowed(i, auth))),
    }))
    .filter((s) => s.items.length > 0)
}
