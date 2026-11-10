import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttle, scanThrottle, smtpTestThrottle, authTestThrottle, externalLoginThrottle, phpipamImportThrottle, updateCheckThrottle, backupThrottle, applyUpdateThrottle, configCollectThrottle } from '#start/limiter'
import { requires } from '#middleware/can_middleware'
import { requireModule } from '#middleware/module_middleware'

const AuthController = () => import('#controllers/auth_controller')
const RacksController = () => import('#controllers/racks_controller')
const DevicesController = () => import('#controllers/devices_controller')
const SubnetsController = () => import('#controllers/subnets_controller')
const ScansController = () => import('#controllers/scans_controller')
const RackInspectionRoundsController = () => import('#controllers/rack_inspection_rounds_controller')
const RackInspectionSchedulesController = () => import('#controllers/rack_inspection_schedules_controller')
const NetworkChangesController = () => import('#controllers/network_changes_controller')
const NetworkIncidentsController = () => import('#controllers/network_incidents_controller')

router
  .group(() => {
    router.get('health', async () => ({ status: 'ok' }))
    router.post('auth/login', [AuthController, 'login'])

    // Connexion externe (LDAP, Microsoft, Google) : routes publiques, protégées par des limites de tentatives
    router.get('auth/providers', '#controllers/external_auth_controller.providers')
    router
      .group(() => {
        router.post('auth/ldap/login', '#controllers/external_auth_controller.ldapLogin')
        router.get('auth/sso/:type/start', '#controllers/external_auth_controller.ssoStart')
        router.get('auth/sso/:type/callback', '#controllers/external_auth_controller.ssoCallback')
        router.post('auth/sso/exchange', '#controllers/external_auth_controller.ssoExchange')
      })
      .use(externalLoginThrottle)

    router
      .group(() => {
        router.get('auth/me', [AuthController, 'me'])
        router.post('auth/logout', [AuthController, 'logout'])
        router.post('auth/credentials', [AuthController, 'changeCredentials'])

      })
      .use(middleware.auth())

    // Tout le reste est inaccessible tant que les identifiants par défaut n'ont pas été changés
    router
      .group(() => {
        // --- Sans droit particulier : chaque contrôleur ne renvoie que ce que l'utilisateur peut consulter
        router.get('stats', '#controllers/stats_controller')
        router.get('search', '#controllers/search_controller')
        router.get('tools/mac-vendor', '#controllers/tools_controller.macVendor')
        router.get('modules', '#controllers/modules_controller.show')

        // --- Administration (comptes, groupes, autorisations, SMTP, journal d'audit) : super-utilisateurs uniquement
        router
          .group(() => {
            router.get('admin/smtp', '#controllers/smtp_controller.show')
            router.put('admin/smtp', '#controllers/smtp_controller.update')
            router.post('admin/smtp/test', '#controllers/smtp_controller.test').use(smtpTestThrottle)
            router.get('audit-logs', '#controllers/audit_logs_controller.index')
            router.get('admin/auth-providers', '#controllers/auth_providers_controller.index')
            router.put('admin/auth-providers/:type', '#controllers/auth_providers_controller.update')
            router.post('admin/auth-providers/:type/test', '#controllers/auth_providers_controller.test').use(authTestThrottle)
            router.get('admin/object-types', '#controllers/object_permissions_controller.types')
            router.post('admin/phpipam-import/preview', '#controllers/phpipam_import_controller.preview').use([phpipamImportThrottle, requireModule('phpipam_import')])
            router.post('admin/phpipam-import/confirm', '#controllers/phpipam_import_controller.confirm').use([phpipamImportThrottle, requireModule('phpipam_import')])
            router.put('admin/modules', '#controllers/modules_controller.update')
            router.resource('admin/rack-inspection-schedules', '#controllers/rack_inspection_schedules_controller').apiOnly()
            router.post('admin/rack-inspection-schedules/:id/create-now', [RackInspectionSchedulesController, 'createNow'])
            router.get('admin/rack-inspection-report-settings', '#controllers/rack_inspection_report_settings_controller.show')
            router.put('admin/rack-inspection-report-settings', '#controllers/rack_inspection_report_settings_controller.update')
            // Exploitation : sources de configuration des équipements (identifiants d'accès au réseau → super-utilisateurs)
            router.get('admin/config-sources/drivers', '#controllers/config_sources_controller.drivers').use(requireModule('exploitation'))
            router.get('admin/config-sources', '#controllers/config_sources_controller.index').use(requireModule('exploitation'))
            router.post('admin/config-sources', '#controllers/config_sources_controller.store').use(requireModule('exploitation'))
            router.put('admin/config-sources/:id', '#controllers/config_sources_controller.update').use(requireModule('exploitation'))
            router.delete('admin/config-sources/:id', '#controllers/config_sources_controller.destroy').use(requireModule('exploitation'))
            router.post('admin/config-sources/:id/probe', '#controllers/config_sources_controller.probe').use([requireModule('exploitation'), configCollectThrottle])
            router.post('admin/config-sources/:id/trust', '#controllers/config_sources_controller.trust').use([requireModule('exploitation'), configCollectThrottle])
            router.post('admin/config-sources/:id/preview', '#controllers/config_sources_controller.preview').use([requireModule('exploitation'), configCollectThrottle])
            router.post('admin/config-sources/:id/run', '#controllers/config_sources_controller.run').use([requireModule('exploitation'), configCollectThrottle])
            router.post('admin/config-sources/:id/rebase', '#controllers/config_sources_controller.rebase').use([requireModule('exploitation'), configCollectThrottle])
            router.get('admin/updates', '#controllers/updates_controller.show')
            router.post('admin/updates/check', '#controllers/updates_controller.check').use(updateCheckThrottle)
            router.put('admin/updates/settings', '#controllers/updates_controller.settings')
            router.get('admin/updates/progress', '#controllers/updates_controller.progress')
            router.post('admin/updates/apply', '#controllers/updates_controller.apply').use(applyUpdateThrottle)
            router.post('admin/updates/backup', '#controllers/updates_controller.backup').use(backupThrottle)
            router.resource('users', '#controllers/users_controller').apiOnly()
            router.resource('groups', '#controllers/groups_controller').apiOnly()
            router.resource('object-permissions', '#controllers/object_permissions_controller').apiOnly()
          })
          .use(middleware.superuser())

        // --- Ressources CRUD : le droit (view/add/change/delete + contraintes) est contrôlé dans ResourceController
        router.resource('vlans', '#controllers/vlans_controller').apiOnly()
        router.resource('sda-numbers', '#controllers/sda_numbers_controller').apiOnly().use('*', requireModule('pabx_circuit'))
        router.resource('pabx-circuits', '#controllers/pabx_circuits_controller').apiOnly().use('*', requireModule('pabx_circuit'))
        router.resource('fiber-circuits', '#controllers/fiber_circuits_controller').apiOnly().use('*', requireModule('fiber_circuit'))

        // --- Ronde des baies (module)
        router.resource('rack-inspection-checklist-items', '#controllers/rack_inspection_checklist_items_controller').apiOnly().use('*', requireModule('rack_inspection'))
        router.get('rack-inspection-rounds', [RackInspectionRoundsController, 'index']).use([requires(['view', 'rack_inspection_round']), requireModule('rack_inspection')])
        router.get('rack-inspection-rounds/:id', [RackInspectionRoundsController, 'show']).use([requires(['view', 'rack_inspection_round']), requireModule('rack_inspection')])
        router.get('rack-inspection-rounds/:id/entries', [RackInspectionRoundsController, 'entries']).use([requires(['view', 'rack_inspection_round']), requireModule('rack_inspection')])
        router.put('rack-inspection-rounds/:id/entries/:entryId', [RackInspectionRoundsController, 'updateEntry']).use([requires(['change', 'rack_inspection_round']), requireModule('rack_inspection')])
        router.post('rack-inspection-rounds/:id/entries/:entryId/photos', [RackInspectionRoundsController, 'uploadPhoto']).use([requires(['change', 'rack_inspection_round']), requireModule('rack_inspection')])
        router.get('rack-inspection-rounds/:id/photos/:photoId', [RackInspectionRoundsController, 'photo']).use([requires(['view', 'rack_inspection_round']), requireModule('rack_inspection')])
        router.delete('rack-inspection-rounds/:id/photos/:photoId', [RackInspectionRoundsController, 'removePhoto']).use([requires(['change', 'rack_inspection_round']), requireModule('rack_inspection')])
        router.post('rack-inspection-rounds/:id/cancel', [RackInspectionRoundsController, 'cancel']).use([requires(['cancel', 'rack_inspection_round']), requireModule('rack_inspection')])
        router.post('rack-inspection-rounds/:id/complete', [RackInspectionRoundsController, 'complete']).use([requires(['change', 'rack_inspection_round']), requireModule('rack_inspection'), smtpTestThrottle])
        router.post('rack-inspection-rounds/:id/resend-report', [RackInspectionRoundsController, 'resendReport']).use([requires(['change', 'rack_inspection_round']), requireModule('rack_inspection'), smtpTestThrottle])
        router.get('rack-inspection-rounds/:id/report.pdf', [RackInspectionRoundsController, 'report']).use([requires(['view', 'rack_inspection_round']), requireModule('rack_inspection')])
        // --- Exploitation (module) : registre des modifications réseau et incidents
        router.resource('network-changes', '#controllers/network_changes_controller').apiOnly().use('*', requireModule('exploitation'))
        router.post('network-changes/:id/status', [NetworkChangesController, 'setStatus']).use([requires(['change', 'network_change']), requireModule('exploitation')])
        router.post('network-changes/:id/review', [NetworkChangesController, 'review']).use([requires(['change', 'network_change']), requireModule('exploitation')])
        router.resource('network-incidents', '#controllers/network_incidents_controller').apiOnly().use('*', requireModule('exploitation'))
        router.post('network-incidents/:id/events', [NetworkIncidentsController, 'addEvent']).use([requires(['change', 'network_incident']), requireModule('exploitation')])
        router.delete('network-incidents/:id/events/:eventId', [NetworkIncidentsController, 'removeEvent']).use([requires(['change', 'network_incident']), requireModule('exploitation')])
        router.post('network-incidents/:id/actions', [NetworkIncidentsController, 'addAction']).use([requires(['change', 'network_incident']), requireModule('exploitation')])
        router.put('network-incidents/:id/actions/:actionId', [NetworkIncidentsController, 'updateAction']).use([requires(['change', 'network_incident']), requireModule('exploitation')])
        router.delete('network-incidents/:id/actions/:actionId', [NetworkIncidentsController, 'removeAction']).use([requires(['change', 'network_incident']), requireModule('exploitation')])
        router.get('custom-fields/definitions', '#controllers/custom_fields_controller.definitions').use(requires(['view', 'ip_address']))
        router.resource('custom-fields', '#controllers/custom_fields_controller').apiOnly() // super-utilisateurs (type non attribuable)
        router.get('snmp-devices/options', '#controllers/snmp_devices_controller.options').use(requires(['change', 'subnet']))
        router.resource('snmp-devices','#controllers/snmp_devices_controller').apiOnly() // super-utilisateurs (type non attribuable)
        router.resource('site-groups', '#controllers/site_groups_controller').apiOnly()
        router.resource('sites', '#controllers/sites_controller').apiOnly()
        router.resource('manufacturers', '#controllers/manufacturers_controller').apiOnly()
        router.resource('device-roles', '#controllers/device_roles_controller').apiOnly()
        router.resource('equipment-kinds', '#controllers/equipment_kinds_controller').apiOnly()
        router.resource('rack-roles', '#controllers/rack_roles_controller').apiOnly()
        router.resource('devices', '#controllers/devices_controller').apiOnly()
        router.put('devices/:id/move', [DevicesController, 'move']).use(requires(['change', 'device']))
        router.get('devices/:id/changelog', [DevicesController, 'changelog']).use(requires(['view', 'device']))
        router.get('devices/:id/image/:face', [DevicesController, 'image']).use(requires(['view', 'device']))
        router.put('devices/:id/image/:face', [DevicesController, 'uploadImage']).use(requires(['change', 'device']))
        router.delete('devices/:id/image/:face', [DevicesController, 'removeImage']).use(requires(['change', 'device']))
        router.resource('ip-addresses', '#controllers/ip_addresses_controller').apiOnly()

        router.resource('racks', RacksController).apiOnly()
        router.get('racks/:id/elevation', [RacksController, 'elevation']).use(requires(['view', 'rack']))
        router.get('racks/:id/round-photos', [RacksController, 'roundPhotos']).use([requires(['view', 'rack']), requireModule('rack_inspection')])
        router.get('racks/:id/round-photos/:photoId', [RacksController, 'roundPhoto']).use([requires(['view', 'rack']), requireModule('rack_inspection')])
        router.get('racks/:id/photos', [RacksController, 'photos']).use(requires(['view', 'rack']))
        router.post('racks/:id/photos', [RacksController, 'addPhotos']).use(requires(['change', 'rack']))
        router.get('racks/:id/photos/:photoId', [RacksController, 'photo']).use(requires(['view', 'rack']))
        router.delete('racks/:id/photos/:photoId', [RacksController, 'removePhoto']).use(requires(['change', 'rack']))
        router.get('racks/:id/reservations', [RacksController, 'reservations']).use(requires(['view', 'rack_reservation']))
        router.post('racks/:id/reservations', [RacksController, 'addReservation']).use(requires(['add', 'rack_reservation']))
        router.delete('rack-reservations/:id', [RacksController, 'removeReservation']).use(requires(['delete', 'rack_reservation']))

        router.resource('subnets', SubnetsController).apiOnly()
        router.get('subnets/:id/free', [SubnetsController, 'free']).use(requires(['view', 'subnet'], ['view', 'ip_address']))
        router.get('subnets/:id/map', [SubnetsController, 'map']).use(requires(['view', 'subnet'], ['view', 'ip_address']))
        router.post('subnets/:id/split', [SubnetsController, 'split']).use(requires(['split', 'subnet']))
        router.get('subnets/:id/changelog', [SubnetsController, 'changelog']).use(requires(['view', 'subnet'], ['view', 'ip_address']))

        router.get('subnets/:id/scans', [ScansController, 'forSubnet']).use(requires(['view', 'subnet']))
        router.post('subnets/:id/scans', [ScansController, 'start']).use([requires(['scan', 'subnet']), scanThrottle])
        router.get('scans/:id', [ScansController, 'show']).use(requires(['view', 'subnet']))
        router.post('scans/:id/apply', [ScansController, 'apply']).use(requires(['scan', 'subnet'], ['add', 'ip_address']))
      })
      .use([middleware.auth(), middleware.credentials()])
  })
  .prefix('/api')
  .use(throttle)
