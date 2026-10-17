import vine from '@vinejs/vine'
import { optId, optText } from '#validators/common'
import { CHANGE_REASONS, CHANGE_TYPES } from '#services/network_changes'

// Champs communs à la création et à la modification. Les dates arrivent en texte ISO 8601 et sont interprétées par le service
// (parseDate) ; le statut n'est PAS modifiable ici (voir la route de changement de statut : transitions contrôlées).
const common = {
  title: vine.string().trim().minLength(3).maxLength(200),
  type: vine.enum(CHANGE_TYPES),
  reason: vine.enum(CHANGE_REASONS).optional(),
  incident_id: optId(),
  site_id: optId(),
  planned_for: vine.string().trim().maxLength(40).nullable().optional(),
  performed_at: vine.string().trim().maxLength(40).nullable().optional(),
  description: optText(5000),
  commands: optText(20000),
  config_before: optText(20000),
  config_after: optText(20000),
  expected_impact: optText(2000),
  // Obligatoire : un changement sans plan de retour arrière n'a pas sa place dans le registre.
  rollback_plan: vine.string().trim().minLength(3).maxLength(5000),
  external_ref: optText(100),
  other_targets: optText(300),
  device_ids: vine.array(vine.number().positive().withoutDecimals()).maxLength(50).optional(),
}

/** Création : un changement est déclaré « planifié » ou déjà « réalisé » (cas courant : on documente après coup). */
export const networkChangeValidator = vine.compile(vine.object({ ...common, status: vine.enum(['planned', 'done'] as const).optional() }).toCamelCase())
export const networkChangeUpdateValidator = vine.compile(vine.object(common).toCamelCase())

export const networkChangeStatusValidator = vine.compile(
  vine
    .object({
      status: vine.enum(['done', 'cancelled', 'rolled_back'] as const),
      // date de réalisation / du retour arrière (défaut : maintenant)
      at: vine.string().trim().maxLength(40).nullable().optional(),
      // motif : obligatoire pour une annulation ou un retour arrière
      note: vine.string().trim().maxLength(2000).nullable().optional(),
    })
    .toCamelCase()
)
