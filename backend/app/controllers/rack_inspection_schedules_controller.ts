import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import ResourceController from '#controllers/resource_controller'
import RackInspectionSchedule from '#models/rack_inspection_schedule'
import { scheduleCreateValidator, scheduleUpdateValidator } from '#validators/rack_inspection'
import { createRoundNow } from '#services/rack_inspection'
import { audit } from '#services/audit'

export default class RackInspectionSchedulesController extends ResourceController {
  protected model = RackInspectionSchedule
  protected entity = 'rack_inspection_schedule'
  protected validator = scheduleCreateValidator
  protected updateValidator = scheduleUpdateValidator
  protected hasSlug = false
  protected searchColumns: string[] = []
  protected preloads = ['site']
  protected defaultSort = 'id'

  /** `vine.date()` renvoie un `Date` JS ; la colonne `next_due_date` attend un `DateTime` Luxon. */
  protected async prepare(payload: Record<string, any>) {
    if (payload.nextDueDate instanceof Date) payload.nextDueDate = DateTime.fromJSDate(payload.nextDueDate)
    return payload
  }

  /** Crée immédiatement une ronde pour ce planning, hors cycle (ex. rattraper un oubli). */
  async createNow(ctx: HttpContext) {
    const schedule = await RackInspectionSchedule.findOrFail(ctx.params.id)
    const round = await createRoundNow(schedule)
    await audit(ctx, 'create', 'rack_inspection_round', round.id, { label: round.label, values: { site_id: round.siteId, due_date: round.dueDate.toISODate() } })
    return round.serialize()
  }
}
