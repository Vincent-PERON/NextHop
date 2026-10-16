import { pipeline, PassThrough } from 'node:stream'
import type { HttpContext } from '@adonisjs/core/http'
import hash from '@adonisjs/core/services/hash'
import logger from '@adonisjs/core/services/logger'
import { audit } from '#services/audit'
import { applyContext, checkNow, getStatus, saveSettings } from '#services/update_service'
import { RequestError, buildApplyRequest, checkApplyRequest } from '#services/update_request'
import { UpdaterBusyError, summary as updaterSummary, writeRequest } from '#services/updater_state'
import { SafeFetchError } from '#services/safe_fetch'
import { BackupUnavailableError, backupFilename, startBackup } from '#services/database_backup'
import { createEncryptor } from '#services/backup_crypto'
import { applyUpdateValidator, updateSettingsValidator } from '#validators/update'
import { backupValidator } from '#validators/backup'
import { unprocessable } from '#exceptions/unprocessable'

/** Module de mise à jour : réservé aux super-utilisateurs (route protégée par le middleware `superuser`). */
export default class UpdatesController {
  async show() {
    return { ...(await getStatus()), updater: updaterSummary() }
  }

  /** Avancement de la mise à jour automatique (appelé en boucle par l'écran pendant l'opération : aucune requête sortante). */
  async progress() {
    return updaterSummary()
  }

  /** Vérification immédiate (bouton « Vérifier maintenant ») ; sans effet si la vérification n'est pas activée. */
  async check() {
    await checkNow()
    return { ...(await getStatus({ refresh: false })), updater: updaterSummary() }
  }

  async settings(ctx: HttpContext) {
    const { enabled, manifestUrl } = await ctx.request.validateUsing(updateSettingsValidator)
    try {
      const { before, after } = await saveSettings({ enabled, manifestUrl: manifestUrl || null })
      const diff: Record<string, [unknown, unknown]> = {}
      for (const k of Object.keys(after)) if (before[k] !== after[k]) diff[k] = [before[k] ?? null, after[k] ?? null]
      await audit(ctx, 'update', 'update_settings', 1, { label: 'vérification des mises à jour', diff })
    } catch (e) {
      if (e instanceof SafeFetchError) return unprocessable(e.message)
      throw e
    }
    return { ...(await getStatus({ refresh: false })), updater: updaterSummary() }
  }

  /**
   * Mise à jour automatique : dépose une demande pour l'agent installé sur le serveur (voir update_request.ts). L'application ne
   * touche pas à Docker et ne décide de rien : l'agent revérifie la signature du manifeste et la version avant d'agir, fait lui-même
   * la sauvegarde, puis remplace les conteneurs. Ré-authentification par le mot de passe du compte (l'application va redémarrer).
   */
  async apply(ctx: HttpContext) {
    const user = ctx.auth.getUserOrFail()
    const { password, target } = await ctx.request.validateUsing(applyUpdateValidator)

    if (!(await hash.verify(user.password, password))) {
      logger.warn({ userId: user.id }, 'mise à jour refusée : mot de passe du compte incorrect')
      return ctx.response.badRequest({ message: 'Mot de passe du compte incorrect.' })
    }
    const state = updaterSummary()
    if (!state.available) return unprocessable("La mise à jour automatique n'est pas disponible sur ce serveur : suivez la procédure manuelle.")
    if (state.busy) return unprocessable('Une mise à jour est déjà en cours.')

    const status = await getStatus({ refresh: false })
    if (status.state !== 'available' || status.update?.target !== target) return unprocessable("Cette version n'est pas proposée : actualisez la page.")

    const c = await applyContext()
    if (!c.manifest) return unprocessable('Le fichier de mises à jour doit être revérifié : cliquez sur « Vérifier maintenant ».')
    const request = buildApplyRequest({ target, manifest: c.manifest, now: c.now })
    try {
      // Mêmes contrôles que ceux de l'agent : on n'écrit jamais une demande qu'il refuserait.
      checkApplyRequest(JSON.stringify(request), c)
      writeRequest(request)
    } catch (e) {
      if (e instanceof UpdaterBusyError) return unprocessable('Une mise à jour est déjà en cours.')
      if (e instanceof RequestError) return unprocessable(e.message)
      throw e
    }
    await audit(ctx, 'update', 'system_update', null, { label: `mise à jour automatique vers ${target}`, diff: { version: [status.current_version, target] } })
    ctx.response.accepted({ request_id: request.id, updater: updaterSummary() })
  }

  /**
   * Sauvegarde SQL compressée ET chiffrée de la base (étape « Sauvegarder » de la mise à jour). Elle contient toutes les données
   * et les hachages de mots de passe : ré-authentification par le mot de passe du compte, puis chiffrement AES-256-GCM avec une
   * phrase secrète choisie à l'instant et jamais conservée. Rien n'est écrit sur le disque du serveur.
   */
  async backup(ctx: HttpContext) {
    const user = ctx.auth.getUserOrFail()
    const { password, passphrase } = await ctx.request.validateUsing(backupValidator)

    if (!(await hash.verify(user.password, password))) {
      logger.warn({ userId: user.id }, 'sauvegarde refusée : mot de passe du compte incorrect')
      return ctx.response.badRequest({ message: 'Mot de passe du compte incorrect.' })
    }
    if (passphrase === password) return unprocessable('La phrase secrète doit être différente du mot de passe du compte.')

    let source
    try {
      const encryptor = await createEncryptor(passphrase)
      const dump = await startBackup()
      // pipeline referme toute la chaîne si un maillon échoue : un dump interrompu coupe la réponse au lieu de la terminer proprement.
      source = pipeline(dump, encryptor, new PassThrough(), () => {})
    } catch (e) {
      if (e instanceof BackupUnavailableError) return unprocessable(e.message)
      throw e
    }
    await audit(ctx, 'create', 'database_backup', null, { label: 'sauvegarde chiffrée de la base avant mise à jour' })
    ctx.response.header('Content-Type', 'application/octet-stream')
    ctx.response.header('Content-Disposition', `attachment; filename="${backupFilename()}"`)
    // Contient des données et des secrets : ni cache navigateur, ni cache intermédiaire.
    ctx.response.header('Cache-Control', 'no-store')
    return ctx.response.stream(source)
  }
}
