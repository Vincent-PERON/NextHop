import type { HttpContext } from '@adonisjs/core/http'
import RackInspectionReportSetting from '#models/rack_inspection_report_setting'
import { reportRecipientsValidator } from '#validators/rack_inspection'
import { audit } from '#services/audit'

const present = (s: RackInspectionReportSetting | null) => ({ recipients: s?.recipients ?? [] })

export default class RackInspectionReportSettingsController {
  async show() {
    return present(await RackInspectionReportSetting.find(1))
  }

  async update(ctx: HttpContext) {
    const payload = await ctx.request.validateUsing(reportRecipientsValidator)
    const existing = await RackInspectionReportSetting.find(1)
    const before = existing?.recipients ?? []
    const row = existing ?? new RackInspectionReportSetting()
    row.id = 1
    row.recipients = payload.recipients
    await row.save()
    await audit(ctx, existing ? 'update' : 'create', 'rack_inspection_report_settings', 1, {
      label: 'destinataires ronde des baies',
      diff: { recipients: [before, row.recipients] },
    })
    return present(row)
  }
}
