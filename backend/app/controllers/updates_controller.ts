import { pipeline, PassThrough } from 'node:stream'
import type { HttpContext } from '@adonisjs/core/http'
import hash from '@adonisjs/core/services/hash'
import logger from '@adonisjs/core/services/logger'
import { audit } from '#services/audit'
import { checkNow, getStatus, saveSettings } from '#services/update_service'
import { SafeFetchError } from '#services/safe_fetch'
import { BackupUnavailableError, backupFilename, startBackup } from '#services/database_backup'
import { createEncryptor } from '#services/backup_crypto'
import { updateSettingsValidator } from '#validators/update'
import { backupValidator } from '#validators/backup'
import { unprocessable } from '#exceptions/unprocessable'

/** Module de mise à jour : réservé aux super-utilisateurs (route protégée par le middleware `superuser`). */
export default class UpdatesController {
  async show() {
    return getStatus()
  }

  /** Vérification immédiate (bouton « Vérifier maintenant ») ; sans effet si la vérification n'est pas activée. */
  async check() {
    await checkNow()
    return getStatus({ refresh: false })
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
    return getStatus({ refresh: false })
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
