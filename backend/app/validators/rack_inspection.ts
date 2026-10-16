import vine from '@vinejs/vine'
import { id, optText } from '#validators/common'

const checklistItemShared = {
  label: vine.string().trim().minLength(1).maxLength(255),
  description: optText(1000),
  required: vine.boolean().optional(),
  position: vine.number().min(0).max(10000).withoutDecimals().optional(),
  active: vine.boolean().optional(),
}

export const checklistItemCreateValidator = vine.compile(vine.object({ ...checklistItemShared }).toCamelCase())
export const checklistItemUpdateValidator = vine.compile(vine.object({ ...checklistItemShared }).toCamelCase())

const SCHEDULE_INTERVALS = [1, 2, 3, 6, 12]

const scheduleShared = {
  interval_months: vine.number().in(SCHEDULE_INTERVALS).withoutDecimals(),
  next_due_date: vine.date({ formats: ['YYYY-MM-DD'] }),
  active: vine.boolean(),
}

export const scheduleCreateValidator = vine.compile(vine.object({ site_id: id(), ...scheduleShared }).toCamelCase())
export const scheduleUpdateValidator = vine.compile(vine.object({ ...scheduleShared }).toCamelCase())

const ENTRY_STATUSES = ['pending', 'done'] as const

export const entryUpdateValidator = vine.compile(
  vine
    .object({
      checklist_values: vine.record(vine.boolean()).optional(),
      comment: optText(2000),
      status: vine.enum(ENTRY_STATUSES).optional(),
    })
    .toCamelCase()
)

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const photoUploadValidator = vine.compile(
  vine
    .object({
      client_uuid: vine.string().trim().regex(uuidRe),
      taken_at: vine.string().trim().optional(),
    })
    .toCamelCase()
)

export const reportRecipientsValidator = vine.compile(
  vine.object({ recipients: vine.array(vine.string().trim().email().maxLength(254)).maxLength(20) }).toCamelCase()
)

/** Pas de `store`/`update` exposés pour les rondes (créées uniquement par le planificateur ou « créer maintenant ») :
 * ce validateur ne sert qu'à satisfaire le contrat `ResourceController`, aucune route ne l'utilise. */
export const roundNoopValidator = vine.compile(vine.object({}))
