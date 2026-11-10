import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { useModules } from '@/stores/modules'
import type { ModuleKey } from '@/navigation'
import { toast } from '@/composables/useUi'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
    { path: '/sso/complete', name: 'sso-complete', component: () => import('@/views/SsoCompleteView.vue'), meta: { public: true } },
    { path: '/first-login', name: 'first-login', component: () => import('@/views/FirstLoginView.vue') },
    {
      // Plein écran, hors AppLayout : flux distraction-free adapté à un usage PDA/smartphone, avec
      // prise en charge hors-ligne (voir @/offline). `module`/`perms` posés ici se propagent aux enfants.
      path: '/ronde',
      component: () => import('@/views/ronde/RondeLayout.vue'),
      meta: { perms: [['view', 'rack_inspection_round']], module: 'rack_inspection' },
      children: [
        { path: '', name: 'ronde-list', component: () => import('@/views/ronde/RondeListView.vue') },
        { path: ':roundId', name: 'ronde-round', component: () => import('@/views/ronde/RondeRoundView.vue'), props: true },
        { path: ':roundId/racks/:entryId', name: 'ronde-entry', component: () => import('@/views/ronde/RondeEntryView.vue'), props: true },
      ],
    },
    {
      path: '/',
      component: () => import('@/components/AppLayout.vue'),
      children: [
        { path: '', name: 'dashboard', component: () => import('@/views/DashboardView.vue') },
        { path: 'sites', redirect: '/admin/sites' },
        { path: 'sites/:id', name: 'site', component: () => import('@/views/SiteDetailView.vue'), props: true, meta: { section: 'IPAM', perms: [['view', 'site']] } },
        { path: 'network/subnets', name: 'subnets', component: () => import('@/views/SubnetsView.vue'), meta: { section: 'IPAM', perms: [['view', 'subnet']] } },
        { path: 'network/subnets/:id', name: 'subnet', component: () => import('@/views/SubnetDetailView.vue'), props: true, meta: { perms: [['view', 'subnet']] } },
        { path: 'network/vlans', name: 'vlans', component: () => import('@/views/VlansView.vue'), meta: { section: 'IPAM', perms: [['view', 'vlan']] } },
        { path: 'toip/sda', name: 'sda', component: () => import('@/views/SdaView.vue'), meta: { section: 'IPAM', perms: [['view', 'sda_number']], module: 'pabx_circuit' } },
        { path: 'toip/pabx-circuits', name: 'pabx-circuits', component: () => import('@/views/PabxCircuitsView.vue'), meta: { section: 'IPAM', perms: [['view', 'pabx_circuit']], module: 'pabx_circuit' } },
        { path: 'fiber-circuits', name: 'fiber-circuits', component: () => import('@/views/FiberCircuitsView.vue'), meta: { section: 'IPAM', perms: [['view', 'fiber_circuit']], module: 'fiber_circuit' } },
        // Exploitation : registre des modifications réseau et incidents
        { path: 'exploitation', redirect: '/exploitation/changes' },
        { path: 'exploitation/changes', name: 'exploitation-changes', component: () => import('@/views/exploitation/ChangesView.vue'), meta: { section: 'Exploitation', perms: [['view', 'network_change']], module: 'exploitation' } },
        { path: 'exploitation/changes/new', name: 'exploitation-change-new', component: () => import('@/views/exploitation/ChangeFormView.vue'), meta: { section: 'Exploitation', perms: [['add', 'network_change']], module: 'exploitation' } },
        { path: 'exploitation/changes/:id', name: 'exploitation-change', component: () => import('@/views/exploitation/ChangeDetailView.vue'), props: true, meta: { section: 'Exploitation', perms: [['view', 'network_change']], module: 'exploitation' } },
        { path: 'exploitation/changes/:id/edit', name: 'exploitation-change-edit', component: () => import('@/views/exploitation/ChangeFormView.vue'), props: true, meta: { section: 'Exploitation', perms: [['change', 'network_change']], module: 'exploitation' } },
        { path: 'exploitation/incidents', name: 'exploitation-incidents', component: () => import('@/views/exploitation/IncidentsView.vue'), meta: { section: 'Exploitation', perms: [['view', 'network_incident']], module: 'exploitation' } },
        { path: 'exploitation/incidents/:id', name: 'exploitation-incident', component: () => import('@/views/exploitation/IncidentDetailView.vue'), props: true, meta: { section: 'Exploitation', perms: [['view', 'network_incident']], module: 'exploitation' } },
        { path: 'tools/subnet-calculator', name: 'subnet-calculator', component: () => import('@/views/SubnetCalculatorView.vue'), meta: { section: 'Outils' } },
        { path: 'tools/mac-vendor', name: 'mac-vendor', component: () => import('@/views/MacVendorView.vue'), meta: { section: 'Outils' } },
        { path: 'racks', name: 'racks', component: () => import('@/views/RacksView.vue'), meta: { section: 'Baies', perms: [['view', 'rack']] } },
        { path: 'racks/:id', name: 'rack', component: () => import('@/views/RackDetailView.vue'), props: true, meta: { perms: [['view', 'rack']] } },
        { path: 'devices/:id', name: 'device', component: () => import('@/views/DeviceDetailView.vue'), props: true, meta: { perms: [['view', 'device']] } },
        { path: 'search', name: 'search', component: () => import('@/views/SearchView.vue') },
        { path: 'account', name: 'account', component: () => import('@/views/AccountView.vue'), meta: { section: 'Compte' } },
        { path: 'admin', name: 'admin-home', component: () => import('@/views/admin/AdminHomeView.vue'), meta: { section: 'Administration', superuser: true } },
        { path: 'admin/sites', name: 'admin-sites', component: () => import('@/views/SitesView.vue'), meta: { section: ['Administration', 'IPAM'], superuser: true } },
        { path: 'admin/subnets', name: 'admin-subnets', component: () => import('@/views/admin/SubnetsAdminView.vue'), meta: { section: ['Administration', 'IPAM'], superuser: true } },
        { path: 'admin/vlans', name: 'admin-vlans', component: () => import('@/views/admin/VlansView.vue'), meta: { section: ['Administration', 'IPAM'], superuser: true } },
        { path: 'admin/snmp-devices', name: 'admin-snmp-devices', component: () => import('@/views/admin/SnmpDevicesView.vue'), meta: { section: ['Administration', 'IPAM'], superuser: true } },
        { path: 'admin/custom-fields', name: 'admin-custom-fields', component: () => import('@/views/admin/CustomFieldsView.vue'), meta: { section: ['Administration', 'IPAM'], superuser: true } },
        { path: 'admin/phpipam-import', name: 'admin-phpipam-import', component: () => import('@/views/admin/PhpIpamImportView.vue'), meta: { section: ['Administration', 'Import/Export'], superuser: true, module: 'phpipam_import' } },
        { path: 'admin/modules', name: 'admin-modules', component: () => import('@/views/admin/ModulesView.vue'), meta: { section: 'Administration', superuser: true } },
        { path: 'admin/updates', name: 'admin-updates', component: () => import('@/views/admin/UpdatesView.vue'), meta: { section: ['Administration'], superuser: true } },
        { path: 'admin/license', redirect: '/admin/modules' },
        { path: 'admin/rack-inspection/checklist', name: 'admin-rack-inspection-checklist', component: () => import('@/views/admin/RackInspectionChecklistView.vue'), meta: { section: ['Administration', 'Rondes de baies'], superuser: true, module: 'rack_inspection' } },
        { path: 'admin/rack-inspection/schedules', name: 'admin-rack-inspection-schedules', component: () => import('@/views/admin/RackInspectionSchedulesView.vue'), meta: { section: ['Administration', 'Rondes de baies'], superuser: true, module: 'rack_inspection' } },
        { path: 'admin/rack-inspection/recipients', name: 'admin-rack-inspection-recipients', component: () => import('@/views/admin/RackInspectionRecipientsView.vue'), meta: { section: ['Administration', 'Rondes de baies'], superuser: true, module: 'rack_inspection' } },
        { path: 'admin/rack-inspection/rounds', name: 'admin-rack-inspection-rounds', component: () => import('@/views/admin/RackInspectionRoundsView.vue'), meta: { section: ['Administration', 'Rondes de baies'], superuser: true, module: 'rack_inspection' } },
        { path: 'admin/exploitation/sources', name: 'admin-config-sources', component: () => import('@/views/admin/ConfigSourcesView.vue'), meta: { section: ['Administration', 'Exploitation'], superuser: true, module: 'exploitation' } },
        { path: 'admin/racks', redirect: '/admin/racks/devices' },
        { path: 'admin/racks/devices', name: 'admin-devices', component: () => import('@/views/DevicesView.vue'), meta: { section: ['Administration', 'Baies'], superuser: true } },
        { path: 'admin/racks/manufacturers', name: 'admin-manufacturers', component: () => import('@/views/ManufacturersView.vue'), meta: { section: ['Administration', 'Baies'], superuser: true } },
        { path: 'admin/racks/kinds', name: 'admin-kinds', component: () => import('@/views/EquipmentKindsView.vue'), meta: { section: ['Administration', 'Baies'], superuser: true } },
        { path: 'admin/racks/roles', name: 'admin-roles', component: () => import('@/views/RolesView.vue'), meta: { section: ['Administration', 'Baies'], superuser: true } },
        { path: 'devices', redirect: (to) => ({ path: '/admin/racks/devices', query: to.query }) },
        { path: 'manufacturers', redirect: '/admin/racks/manufacturers' },
        { path: 'pabx-circuits', redirect: '/toip/pabx-circuits' },
        { path: 'subnets', redirect: (to) => ({ path: '/network/subnets', query: to.query }) },
        { path: 'subnets/:id', redirect: (to) => ({ path: `/network/subnets/${to.params.id}`, query: to.query }) },
        { path: 'vlans', redirect: (to) => ({ path: '/network/vlans', query: to.query }) },
        { path: 'roles', redirect: '/admin/racks/roles' },
        { path: 'admin/users', name: 'admin-users', component: () => import('@/views/admin/UsersView.vue'), meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/users/new', name: 'admin-user-new', component: () => import('@/views/admin/UserFormView.vue'), meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/users/:id', name: 'admin-user', component: () => import('@/views/admin/UserFormView.vue'), props: true, meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/groups', name: 'admin-groups', component: () => import('@/views/admin/GroupsView.vue'), meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/groups/new', name: 'admin-group-new', component: () => import('@/views/admin/GroupFormView.vue'), meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/groups/:id', name: 'admin-group', component: () => import('@/views/admin/GroupFormView.vue'), props: true, meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/permissions', name: 'admin-permissions', component: () => import('@/views/admin/PermissionsView.vue'), meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/permissions/new', name: 'admin-permission-new', component: () => import('@/views/admin/PermissionFormView.vue'), meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/permissions/:id', name: 'admin-permission', component: () => import('@/views/admin/PermissionFormView.vue'), props: true, meta: { section: ['Administration', 'Utilisateurs'], superuser: true } },
        { path: 'admin/auth', name: 'admin-auth', component: () => import('@/views/admin/AuthProvidersView.vue'), meta: { section: ['Administration', 'Paramètres généraux'], superuser: true } },
        { path: 'admin/company', name: 'admin-company', component: () => import('@/views/admin/CompanyView.vue'), meta: { section: ['Administration', 'Paramètres généraux'], superuser: true } },
        { path: 'admin/email', name: 'admin-email', component: () => import('@/views/admin/EmailSettingsView.vue'), meta: { section: ['Administration', 'Paramètres généraux'], superuser: true } },
        { path: 'admin/audit', name: 'admin-audit', component: () => import('@/views/AuditView.vue'), meta: { section: 'Administration', superuser: true } },
        { path: 'audit', redirect: '/admin/audit' },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async (to, from) => {
  const auth = useAuth()
  if (!auth.ready) await auth.init()
  if (!to.meta.public && !auth.user) return { name: 'login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} }
  const modules = useModules()
  if (auth.user && !modules.ready) await modules.init()
  // Première connexion : aucune autre page tant que l'e-mail et le mot de passe par défaut n'ont pas été changés
  if (auth.user?.must_change_credentials && to.name !== 'first-login') return { name: 'first-login' }
  if (to.name === 'first-login' && !auth.user?.must_change_credentials) return { name: auth.user ? 'dashboard' : 'login' }
  if (to.name === 'login' && auth.user) return { name: 'dashboard' }

  // Droits (confort d'interface : le serveur refuse de toute façon les requêtes non autorisées)
  const denied = to.meta.superuser ? !auth.isSuperuser : !auth.canAll(to.meta.perms as [string, string][] | undefined)
  if (denied) {
    toast("Vous n'avez pas accès à cette page.", 'error')
    return from.name ? false : { name: 'dashboard' }
  }
  if (to.meta.module && !modules.enabledModules[to.meta.module]) {
    toast('Ce module est désactivé.', 'error')
    return from.name ? false : { name: 'dashboard' }
  }
})

export default router

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean
    section?: string | string[]
    /** droits requis : toutes les paires [action, type] */
    perms?: [action: string, type: string][]
    superuser?: boolean
    /** Page d'un module optionnel (Administration → Modules) : masquée/refusée si désactivé. */
    module?: ModuleKey
  }
}
