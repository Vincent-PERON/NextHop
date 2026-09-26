import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import ResourceController from '#controllers/resource_controller'
import CustomField from '#models/custom_field'
import { customFieldCreateValidator, customFieldUpdateValidator } from '#validators/custom_field'
import { listCustomFields } from '#services/custom_fields'
import { unprocessable } from '#exceptions/unprocessable'
import { slugify } from '#services/text'

const MAX_FIELDS = 50

export default class CustomFieldsController extends ResourceController {
  protected model = CustomField
  protected entity = 'custom_field'
  protected validator = customFieldCreateValidator
  protected updateValidator = customFieldUpdateValidator
  protected hasSlug = false
  protected searchColumns = ['name', 'label', 'description']
  protected defaultSort = 'position'

  protected async prepare(payload: Record<string, any>, existing?: CustomField) {
    const type = existing?.type ?? payload.type
    if (type === 'select') {
      const options: string[] = payload.options ?? existing?.options ?? []
      if (!options.length) return unprocessable('Une liste de choix doit proposer au moins une option.')
      if (new Set(options).size !== options.length) return unprocessable('Les options doivent être uniques.')
      payload.options = options
    } else {
      payload.options = null
    }
    if (!existing) payload.name = await this.uniqueName(payload.label)
    if (!existing) {
      const n = await CustomField.query().count('* as n').first()
      if (Number(n?.$extras.n ?? 0) >= MAX_FIELDS) return unprocessable(`Limite de ${MAX_FIELDS} champs personnalisés atteinte.`)
    }
    return payload
  }

  /**
   * Clé de stockage interne, jamais saisie ni affichée : dérivée du libellé (`[a-z][a-z0-9_]{0,39}`) et rendue unique.
   * Elle ne change plus ensuite, même si le libellé est modifié.
   */
  private async uniqueName(label: string) {
    let base = slugify(label).replaceAll('-', '_')
    if (!/^[a-z]/.test(base)) base = `champ_${base}`.replace(/_$/, '')
    base = base.slice(0, 34).replace(/_+$/, '') || 'champ'
    let name = base
    for (let i = 2; await CustomField.query().where('name', name).first(); i++) name = `${base}_${i}`
    return name
  }

  /** Nettoie les valeurs orphelines dans les adresses IP. Le nom est validé (`[a-z0-9_]`) et passé en paramètre. */
  protected async beforeDelete(row: CustomField) {
    const path = `$.${row.name}`
    await db.rawQuery(
      "UPDATE ip_addresses SET custom_fields = JSON_REMOVE(custom_fields, ?) WHERE custom_fields IS NOT NULL AND JSON_CONTAINS_PATH(custom_fields, 'one', ?)",
      [path, path]
    )
  }

  /** Définitions nécessaires pour saisir / afficher les adresses IP (route protégée par « consulter une adresse IP »). */
  async definitions(_ctx: HttpContext) {
    return (await listCustomFields()).map((f) => f.serialize())
  }
}
