import encryption from '@adonisjs/core/services/encryption'
import ResourceController from '#controllers/resource_controller'
import Device from '#models/device'
import { deviceValidator } from '#validators/rack'
import { assertPlacement } from '#services/rack_service'
import { unprocessable } from '#exceptions/unprocessable'

export default class DevicesController extends ResourceController {
  protected model = Device
  protected entity = 'device'
  protected validator = deviceValidator
  protected hasSlug = false
  protected searchColumns = ['name', 'serial', 'asset_tag', 'management_ip', 'description']
  protected filters = { site_id: 'site_id', rack_id: 'rack_id', role_id: 'role_id', status: 'status', device_type_id: 'device_type_id' }
  protected preloads = ['deviceType', 'role', 'site', 'rack']

  protected async prepare(payload: Record<string, any>, existing?: Device) {
    payload.rackId ??= null
    payload.position ??= null
    payload.face ??= null
    if (!payload.rackId) {
      payload.position = null
      payload.face = null
    }
    await assertPlacement({
      id: existing?.id,
      siteId: payload.siteId,
      rackId: payload.rackId,
      deviceTypeId: payload.deviceTypeId,
      position: payload.position,
      face: payload.face,
    })

    // La communauté SNMP est en écriture seule : chiffrée au repos, jamais renvoyée.
    if ('snmpCommunity' in payload) {
      const community = payload.snmpCommunity
      delete payload.snmpCommunity
      payload.snmpCommunityEnc = community ? encryption.encrypt(community) : null
    }
    if (payload.snmpCommunityEnc === undefined && payload.snmpVersion === null) payload.snmpCommunityEnc = null
    if (payload.snmpVersion && !(payload.snmpCommunityEnc ?? existing?.snmpCommunityEnc)) {
      return unprocessable('Une communauté SNMP est requise avec une version SNMP.')
    }
    return payload
  }

}
