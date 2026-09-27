import type { HttpContext } from '@adonisjs/core/http'
import { lookupMacVendor } from '#services/mac_vendor'
import { unprocessable } from '#exceptions/unprocessable'

/** Petits outils sans droit particulier (accessibles à tout utilisateur actif, comme la recherche globale). */
export default class ToolsController {
  async macVendor({ request }: HttpContext) {
    const mac = String(request.input('mac', '')).trim()
    if (!mac) return unprocessable('Adresse MAC requise.')
    const result = lookupMacVendor(mac)
    if (!result) return unprocessable('Adresse MAC invalide.')
    // Convention de l'API : clés en snake_case (comme le reste des réponses, sérialisées par les modèles Lucid).
    return {
      mac: result.mac,
      oui: result.oui,
      vendor: result.vendor,
      locally_administered: result.locallyAdministered,
      multicast: result.multicast,
    }
  }
}
