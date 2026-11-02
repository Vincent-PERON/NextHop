import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import ResourceController from '#controllers/resource_controller'
import Site from '#models/site'
import { siteValidator } from '#validators/site'

export default class SitesController extends ResourceController {
  protected model = Site
  protected entity = 'site'
  protected validator = siteValidator
  protected searchColumns = ['name', 'initials', 'facility', 'description', 'physical_address']
  protected filters = { site_group_id: 'site_group_id', status: 'status' }
  protected preloads = ['siteGroup']

  async show(ctx: HttpContext) {
    const { query } = await this.scoped(ctx, 'view', true)
    const site = await query.where('sites.id', ctx.params.id).preload('siteGroup').firstOrFail()
    const count = async (table: string) => Number((await db.from(table).where('site_id', site.id).count('* as n').first())?.n ?? 0)
    return { ...site.serialize(), counts: { subnets: await count('subnets'), racks: await count('racks'), devices: await count('devices') } }
  }
}
