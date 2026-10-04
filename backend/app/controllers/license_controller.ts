import type { HttpContext } from '@adonisjs/core/http'
import License from '#models/license'
import { getLicenseStatus, verifyRaw } from '#services/license'
import { activateLicenseValidator } from '#validators/license'
import { unprocessable } from '#exceptions/unprocessable'
import { audit } from '#services/audit'

export default class LicenseController {
  async show() {
    return getLicenseStatus()
  }

  async activate(ctx: HttpContext) {
    const { license } = await ctx.request.validateUsing(activateLicenseValidator)
    const result = await verifyRaw(license)
    if (!result.valid) return unprocessable(result.reason)

    const existing = await License.find(1)
    const row = existing ?? new License()
    row.id = 1
    row.raw = license
    await row.save()

    await audit(ctx, existing ? 'update' : 'create', 'license', 1, { label: result.payload.customerName, values: { customer_name: result.payload.customerName, features: result.payload.features, expires_at: result.payload.expiresAt } })
    return getLicenseStatus()
  }

  async remove(ctx: HttpContext) {
    const existing = await License.find(1)
    if (existing) {
      await existing.delete()
      await audit(ctx, 'delete', 'license', 1, { label: 'licence' })
    }
    return { ok: true }
  }
}
