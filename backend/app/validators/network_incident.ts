import vine from '@vinejs/vine'
import { optId, optText } from '#validators/common'
import { INCIDENT_STATUSES } from '#services/network_changes'

const common = {
  title: vine.string().trim().minLength(3).maxLength(200),
  status: vine.enum(INCIDENT_STATUSES).optional(),
  started_at: vine.string().trim().maxLength(40),
  resolved_at: vine.string().trim().maxLength(40).nullable().optional(),
  summary: optText(5000),
  impact: optText(2000),
  root_cause: optText(2000),
  external_ref: optText(100),
  site_id: optId(),
}
export const networkIncidentValidator = vine.compile(vine.object(common).toCamelCase())

export const incidentEventValidator = vine.compile(
  vine.object({ occurred_at: vine.string().trim().maxLength(40), text: vine.string().trim().minLength(2).maxLength(500) }).toCamelCase()
)
export const incidentActionValidator = vine.compile(
  vine.object({ text: vine.string().trim().minLength(2).maxLength(500), status: vine.enum(['todo', 'done'] as const).optional() }).toCamelCase()
)
