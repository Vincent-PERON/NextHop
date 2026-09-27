import type { HttpContext } from '@adonisjs/core/http'
import { readFile, unlink } from 'node:fs/promises'
import encryption from '@adonisjs/core/services/encryption'
import ResourceController from '#controllers/resource_controller'
import Device from '#models/device'
import DeviceImage from '#models/device_image'
import AuditLog from '#models/audit_log'
import { deviceValidator, deviceMoveValidator } from '#validators/rack'
import { assertPlacement } from '#services/rack_service'
import { unprocessable, notFound } from '#exceptions/unprocessable'
import { audit, diffOf } from '#services/audit'
import { findScoped } from '#services/access'

const FACES = ['front', 'rear'] as const
type Face = (typeof FACES)[number]

/**
 * Détection du format à partir des premiers octets du fichier (indépendante du nom fourni par le client) :
 * si le contenu n'est pas reconnu, le bodyparser d'AdonisJS se rabat sur l'extension du nom de fichier client
 * (non fiable), d'où cette vérification maison avant tout stockage. Le type MIME renvoyé au navigateur vient
 * ensuite uniquement de cette liste blanche, jamais d'une donnée fournie par le client.
 */
function sniffImageMime(data: Buffer): string | null {
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png'
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

export default class DevicesController extends ResourceController {
  protected model = Device
  protected entity = 'device'
  protected validator = deviceValidator
  protected hasSlug = false
  protected searchColumns = ['name', 'serial', 'asset_tag', 'management_ip', 'description']
  protected filters = { site_id: 'site_id', rack_id: 'rack_id', role_id: 'role_id', status: 'status', device_type_id: 'device_type_id' }
  protected preloads = ['deviceType', 'role', 'site', 'rack']

  async show(ctx: HttpContext) {
    const result: any = await super.show(ctx)
    const images = await DeviceImage.query().where('device_id', result.id).select('face', 'updated_at')
    for (const face of FACES) {
      const img = images.find((i) => i.face === face)
      result[`${face}_image`] = img ? img.updatedAt?.toMillis() ?? true : null
    }
    return result
  }

  /** Historique des modifications de cet équipement (créations, changements, suppressions d'image). */
  async changelog(ctx: HttpContext) {
    const { params, request } = ctx
    await findScoped(ctx, Device, 'device', 'view', params.id)
    const { page = 1, per_page = 50 } = request.qs()
    const result = await AuditLog.query()
      .where('entity_type', 'device')
      .where('entity_id', params.id)
      .preload('user', (q) => q.select('id', 'email'))
      .orderBy('id', 'desc')
      .paginate(Math.max(Number(page) || 1, 1), Math.min(Math.max(Number(per_page) || 50, 1), 200))
    return {
      data: result.all().map((l) => ({ id: l.id, action: l.action, changes: l.changes, user: l.user?.email ?? null, created_at: l.createdAt })),
      meta: result.getMeta(),
    }
  }

  /** Glisser-déposer dans la vue élévation : ne touche qu'à la position et à la face, jamais aux autres champs. */
  async move(ctx: HttpContext) {
    const device = await findScoped(ctx, Device, 'device', 'change', ctx.params.id)
    const payload = await ctx.request.validateUsing(deviceMoveValidator)
    if (!device.rackId) return unprocessable("Cet équipement n'est pas monté dans une baie.")
    await assertPlacement({
      id: device.id,
      siteId: device.siteId,
      rackId: device.rackId,
      deviceTypeId: device.deviceTypeId,
      position: payload.position,
      face: payload.face,
      uHeightOverride: device.uHeightOverride,
    })
    const before = await this.snapshot(device)
    device.merge({ position: payload.position, face: payload.face })
    await device.save()
    const after = await this.snapshot(device)
    await audit(ctx, 'update', 'device', device.id, { label: await this.auditLabel(device), diff: diffOf(before, after) })
    return this.serializeRow(await this.query().where('id', device.id).firstOrFail())
  }

  private face(ctx: HttpContext): Face {
    const f = ctx.params.face
    if (!FACES.includes(f)) notFound('Face inconnue (avant/arrière attendu).')
    return f
  }

  async image(ctx: HttpContext) {
    const { params, response } = ctx
    const face = this.face(ctx)
    const device = await findScoped(ctx, Device, 'device', 'view', params.id)
    const img = await DeviceImage.query().where('device_id', device.id).where('face', face).first()
    if (!img) return notFound('Aucune image pour cette face.')
    response.header('Content-Type', img.mime)
    response.header('Cache-Control', 'private, max-age=60')
    response.header('Content-Disposition', 'inline')
    return response.send(img.data)
  }

  async uploadImage(ctx: HttpContext) {
    const { request } = ctx
    const face = this.face(ctx)
    const device = await findScoped(ctx, Device, 'device', 'change', ctx.params.id)
    const file = request.file('image', { size: '5mb' })
    if (!file) return unprocessable('Image manquante.')
    if (!file.isValid) return unprocessable(file.errors[0]?.message ?? 'Fichier invalide.')
    const data = await readFile(file.tmpPath!)
    await unlink(file.tmpPath!).catch(() => {}) // fichier temporaire (tmpfs) : nettoyage best-effort
    const mime = sniffImageMime(data)
    if (!mime) return unprocessable('Format non supporté (PNG, JPEG ou WEBP attendu).')

    const existing = await DeviceImage.query().where('device_id', device.id).where('face', face).first()
    if (existing) {
      existing.merge({ data, mime, size: data.byteLength })
      await existing.save()
    } else {
      await DeviceImage.create({ deviceId: device.id, face, data, mime, size: data.byteLength })
    }
    await audit(ctx, 'update', 'device', device.id, { label: await this.auditLabel(device), diff: { [`${face}_image`]: [existing ? '(image)' : null, '(image)'] } })
    return { ok: true }
  }

  async removeImage(ctx: HttpContext) {
    const face = this.face(ctx)
    const device = await findScoped(ctx, Device, 'device', 'change', ctx.params.id)
    const deleted = await DeviceImage.query().where('device_id', device.id).where('face', face).delete()
    if (deleted[0]) await audit(ctx, 'update', 'device', device.id, { label: await this.auditLabel(device), diff: { [`${face}_image`]: ['(image)', null] } })
    return { ok: true }
  }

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
      uHeightOverride: payload.uHeightOverride !== undefined ? payload.uHeightOverride : (existing?.uHeightOverride ?? null),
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
