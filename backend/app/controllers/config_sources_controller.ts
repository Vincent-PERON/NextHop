import type { HttpContext } from '@adonisjs/core/http'
import encryption from '@adonisjs/core/services/encryption'
import Device from '#models/device'
import DeviceConfigSource from '#models/device_config_source'
import { audit } from '#services/audit'
import { DRIVERS, DRIVER_BY_ID, driverInfo } from '#services/config_audit/drivers/index'
import { messageOf, previewSource, probeSource, runSource } from '#services/config_audit/collector'
import { claim } from '#services/config_audit/scheduler'
import { readModel } from '#services/config_audit/model'
import { CollectError, resolveTarget } from '#services/config_audit/target'
import { configSourceCreateValidator, configSourceUpdateValidator, trustValidator } from '#validators/config_source'
import { conflict, notFound, unprocessable } from '#exceptions/unprocessable'

/**
 * Sources de configuration des équipements (module Exploitation) : réservé aux SUPER-UTILISATEURS, car on y dépose des identifiants
 * d'accès au réseau. Ces identifiants sont chiffrés, ne sont jamais renvoyés par l'API ni écrits dans le journal d'audit ; l'accès
 * à un équipement n'est possible qu'après approbation de son empreinte (SSH) ou de son certificat (API).
 */
export default class ConfigSourcesController {
  /** Vue publique d'une source : aucun secret, seulement l'indication qu'un secret est enregistré. */
  private view(s: DeviceConfigSource) {
    const driver = DRIVER_BY_ID.get(s.driver)
    return {
      id: s.id,
      device_id: s.deviceId,
      device: s.device ? { id: s.device.id, name: s.device.name } : null,
      driver: s.driver,
      driver_label: driver?.label ?? s.driver,
      transport: driver?.transport ?? null,
      host: s.host,
      port: s.port,
      username: s.username,
      auth_type: s.authType,
      has_secret: !!s.secretEnc,
      host_fingerprint: s.hostFingerprint,
      trusted: !!s.hostFingerprint,
      vdom: s.vdom,
      legacy_ssh: s.legacySsh,
      enabled: s.enabled,
      interval_minutes: s.intervalMinutes,
      next_run_at: s.nextRunAt?.toISO() ?? null,
      last_run_at: s.lastRunAt?.toISO() ?? null,
      last_status: s.lastStatus,
      last_error: s.lastError,
      last_changes_count: s.lastChangesCount,
      has_baseline: !!readModel(s.lastModel),
      running: !!s.runningSince,
    }
  }

  private async find(ctx: HttpContext) {
    const s = await DeviceConfigSource.query().where('id', ctx.params.id).preload('device').first()
    return s ?? notFound()
  }

  async drivers() {
    return DRIVERS.map(driverInfo)
  }

  async index() {
    const rows = await DeviceConfigSource.query().preload('device').orderBy('id')
    return { data: rows.map((r) => this.view(r)) }
  }

  /** Contrôles communs : cohérence pilote / authentification, cible contactable. */
  private async check(p: { driver: string; authType: string; username?: string | null; host: string; vdom?: string | null }) {
    const driver = DRIVER_BY_ID.get(p.driver)
    if (!driver) return unprocessable('Pilote inconnu.')
    if (!(driver.authTypes as string[]).includes(p.authType)) return unprocessable(`Ce pilote n'accepte pas l'authentification « ${p.authType} ».`)
    if (driver.transport === 'ssh' && !p.username?.trim()) return unprocessable("L'identifiant (compte en lecture seule) est obligatoire pour une connexion SSH.")
    if (driver.transport !== 'rest' && p.vdom) return unprocessable("Le VDOM ne concerne que l'API FortiGate.")
    try {
      await resolveTarget(p.host)
    } catch (e) {
      if (e instanceof CollectError) return unprocessable(e.message)
      throw e
    }
  }

  async store(ctx: HttpContext) {
    const p = await ctx.request.validateUsing(configSourceCreateValidator)
    if (!p.secret) return unprocessable('Le mot de passe, la clé ou le jeton est obligatoire.')
    const device = await Device.find(p.deviceId)
    if (!device) return unprocessable("Cet équipement n'existe pas.")
    if (await DeviceConfigSource.findBy('device_id', p.deviceId)) return unprocessable('Cet équipement a déjà une source de configuration.')
    await this.check(p)
    const s = await DeviceConfigSource.create({
      deviceId: p.deviceId, driver: p.driver, host: p.host, port: p.port, username: p.username?.trim() || null, authType: p.authType,
      secretEnc: encryption.encrypt(p.secret), vdom: p.vdom || null, legacySsh: p.legacySsh ?? false, enabled: p.enabled ?? true,
      intervalMinutes: p.intervalMinutes ?? 60, lastStatus: 'never',
    })
    await s.load('device')
    await audit(ctx, 'create', 'device_config_source', s.id, { label: device.name ?? `Équipement #${device.id}`, values: { driver: s.driver, host: s.host, port: s.port, username: s.username, auth_type: s.authType, enabled: s.enabled, interval_minutes: s.intervalMinutes, secret: 'enregistré' } })
    ctx.response.status(201)
    return this.view(s)
  }

  async update(ctx: HttpContext) {
    const s = await this.find(ctx)
    const p = await ctx.request.validateUsing(configSourceUpdateValidator)
    await this.check(p)
    const before = { driver: s.driver, host: s.host, port: s.port, username: s.username, auth_type: s.authType, vdom: s.vdom, legacy_ssh: s.legacySsh, enabled: s.enabled, interval_minutes: s.intervalMinutes }
    // Autre cible (pilote, adresse, port, VDOM, algorithmes) : l'ancienne empreinte et l'ancienne référence ne valent plus rien.
    const retarget = p.driver !== s.driver || p.host !== s.host || p.port !== s.port || (p.vdom || null) !== s.vdom || (p.legacySsh ?? s.legacySsh) !== s.legacySsh
    s.merge({
      driver: p.driver, host: p.host, port: p.port, username: p.username?.trim() || null, authType: p.authType, vdom: p.vdom || null,
      legacySsh: p.legacySsh ?? s.legacySsh, enabled: p.enabled ?? s.enabled, intervalMinutes: p.intervalMinutes ?? s.intervalMinutes,
    })
    if (p.secret) s.secretEnc = encryption.encrypt(p.secret)
    if (retarget) s.merge({ hostFingerprint: null, lastModel: null, lastStatus: 'never', lastError: null, nextRunAt: null })
    await s.save()
    const after = { driver: s.driver, host: s.host, port: s.port, username: s.username, auth_type: s.authType, vdom: s.vdom, legacy_ssh: s.legacySsh, enabled: s.enabled, interval_minutes: s.intervalMinutes }
    const diff: Record<string, [unknown, unknown]> = {}
    for (const k of Object.keys(after) as (keyof typeof after)[]) if (before[k] !== after[k]) diff[k] = [before[k], after[k]]
    if (p.secret) diff.secret = ['enregistré', 'remplacé']
    if (retarget) diff.empreinte = [before.host, 'à approuver de nouveau']
    await audit(ctx, 'update', 'device_config_source', s.id, { label: s.device?.name ?? `Équipement #${s.deviceId}`, diff })
    return this.view(s)
  }

  async destroy(ctx: HttpContext) {
    const s = await this.find(ctx)
    await s.delete()
    await audit(ctx, 'delete', 'device_config_source', s.id, { label: s.device?.name ?? `Équipement #${s.deviceId}`, values: { driver: s.driver, host: s.host } })
    return ctx.response.noContent()
  }

  /** Lit l'empreinte actuelle de l'équipement SANS s'authentifier, pour que l'administrateur la compare à celle qu'il connaît. */
  async probe(ctx: HttpContext) {
    const s = await this.find(ctx)
    try {
      const fingerprint = await probeSource(s)
      return { fingerprint, approved: s.hostFingerprint, matches: s.hostFingerprint === fingerprint }
    } catch (e) {
      return unprocessable(messageOf(e))
    }
  }

  /** Approuve l'empreinte : elle est relue côté serveur et doit être identique à celle que l'administrateur a vue (pas de substitution). */
  async trust(ctx: HttpContext) {
    const s = await this.find(ctx)
    const { fingerprint } = await ctx.request.validateUsing(trustValidator)
    let current: string
    try {
      current = await probeSource(s)
    } catch (e) {
      return unprocessable(messageOf(e))
    }
    if (current !== fingerprint) return conflict("L'empreinte a changé entre-temps : relisez-la avant de l'approuver.")
    const before = s.hostFingerprint
    s.hostFingerprint = current
    s.merge({ lastStatus: s.lastStatus === 'error' ? 'never' : s.lastStatus, lastError: null })
    await s.save()
    await audit(ctx, 'update', 'device_config_source', s.id, { label: s.device?.name ?? `Équipement #${s.deviceId}`, diff: { empreinte: [before, current] } })
    return this.view(s)
  }

  /** « Aperçu de l'analyse » : lit, analyse et montre ce qui est reconnu, sans rien enregistrer ni créer. */
  async preview(ctx: HttpContext) {
    const s = await this.find(ctx)
    try {
      return await previewSource(s)
    } catch (e) {
      return unprocessable(messageOf(e))
    }
  }

  async run(ctx: HttpContext) {
    return this.execute(ctx, false)
  }

  /** Prend l'état actuel pour référence, sans créer de changement (équipement remplacé, ou « trop de changements » ignorés). */
  async rebase(ctx: HttpContext) {
    return this.execute(ctx, true)
  }

  private async execute(ctx: HttpContext, rebase: boolean) {
    const s = await this.find(ctx)
    if (!s.hostFingerprint) return unprocessable("L'empreinte de l'équipement n'est pas approuvée : lancez « Tester la connexion ».")
    if (!(await claim(s.id))) return conflict('Une collecte est déjà en cours pour cet équipement.')
    const result = await runSource(s.id, { rebase })
    await audit(ctx, 'update', 'device_config_source', s.id, { label: s.device?.name ?? `Équipement #${s.deviceId}`, collecte: rebase ? 'référence réinitialisée' : 'collecte manuelle', changements: result.changes })
    const fresh = await DeviceConfigSource.query().where('id', s.id).preload('device').firstOrFail()
    return { result, source: this.view(fresh) }
  }
}
