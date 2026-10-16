import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { checkNow, getStatus, saveSettings } from '#services/update_service'
import { SafeFetchError } from '#services/safe_fetch'
import { BackupUnavailableError, backupFilename, startBackup } from '#services/database_backup'
import { updateSettingsValidator } from '#validators/update'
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

  /** Sauvegarde SQL compressée de la base, diffusée en téléchargement (étape « Sauvegarder » de la mise à jour). */
  async backup(ctx: HttpContext) {
    let stream
    try {
      stream = await startBackup()
    } catch (e) {
      if (e instanceof BackupUnavailableError) return unprocessable(e.message)
      throw e
    }
    await audit(ctx, 'create', 'database_backup', null, { label: 'sauvegarde de la base avant mise à jour' })
    ctx.response.header('Content-Type', 'application/gzip')
    ctx.response.header('Content-Disposition', `attachment; filename="${backupFilename()}"`)
    // Contient des données et des secrets chiffrés : ni cache navigateur, ni cache intermédiaire.
    ctx.response.header('Cache-Control', 'no-store')
    return ctx.response.stream(stream)
  }
}
