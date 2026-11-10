import { readFile, unlink } from 'node:fs/promises'
import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import { assertPermits, authorize, findScoped, scope } from '#services/access'
import { columnGetter } from '#controllers/resource_controller'
import { audit, diffOf } from '#services/audit'
import { listCustomFields } from '#services/custom_fields'
import { buildWorkbook, ipSnapshot, MAX_FILE_BYTES, planImport, readSheet, type ImportPlan } from '#services/subnet_excel'
import { unprocessable } from '#exceptions/unprocessable'

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Import / export Excel des adresses IP d'un sous-réseau. */
export default class SubnetExcelController {
  async export(ctx: HttpContext) {
    const subnet: Subnet = await findScoped(ctx, Subnet, 'subnet', 'view', ctx.params.id)
    const grant = await authorize(ctx, 'view', 'ip_address')
    const rows = await scope(IpAddress.query().where('subnet_id', subnet.id), 'ip_addresses', 'ip_address', grant).orderBy('address')
    const buffer = await buildWorkbook(subnet, rows, await listCustomFields())
    const name = `NextHop-${subnet.cidr.replace(/[^0-9A-Za-z]+/g, '_')}-${new Date().toISOString().slice(0, 10)}.xlsx`
    ctx.response.header('Content-Type', XLSX_MIME)
    ctx.response.header('Content-Disposition', `attachment; filename="${name}"`)
    ctx.response.header('Cache-Control', 'no-store')
    return ctx.response.send(buffer)
  }

  /**
   * Sans `apply` : simulation (comptes et erreurs ligne par ligne, rien n'est écrit).
   * Avec `apply=1` : écrit tout ou rien (une seule erreur dans le fichier refuse l'import).
   */
  async import(ctx: HttpContext) {
    const subnet: Subnet = await findScoped(ctx, Subnet, 'subnet', 'view', ctx.params.id)
    const file = ctx.request.file('file', { size: MAX_FILE_BYTES, extnames: ['xlsx'] })
    if (!file) return unprocessable('Fichier manquant.')
    if (!file.isValid) return unprocessable(file.errors[0]?.message ?? 'Fichier invalide (classeur .xlsx de 5 Mo maximum).')
    const buffer = await readFile(file.tmpPath!)
    await unlink(file.tmpPath!).catch(() => {}) // fichier temporaire : nettoyage best-effort
    const apply = ['1', 'true'].includes(String(ctx.request.input('apply', '')))

    const defs = await listCustomFields()
    const grid = await readSheet(buffer)
    const existing = await IpAddress.query().where('subnet_id', subnet.id)
    const plan = planImport(subnet, defs, grid, existing)
    await this.assertAllowed(ctx, subnet, plan)

    const report = {
      applied: false,
      created: plan.created,
      updated: plan.updated,
      unchanged: plan.unchanged,
      error_count: plan.errors.length,
      errors: plan.errors.slice(0, 200),
      ignored_columns: plan.ignoredColumns,
    }
    if (!apply) return report
    if (plan.errors.length) return unprocessable(`Import refusé : ${plan.errors.length} ligne(s) en erreur. Corrigez le fichier puis recommencez.`)

    const changes: { row: IpAddress; before: Record<string, unknown> | null }[] = []
    await db.transaction(async (trx) => {
      for (const item of plan.items) {
        if (item.existing) {
          const before = ipSnapshot(item.existing, subnet, defs)
          item.existing.useTransaction(trx).merge(item.values)
          await item.existing.save()
          changes.push({ row: item.existing, before })
        } else {
          const row = await IpAddress.create({ subnetId: subnet.id, address: item.address, ...item.values } as any, { client: trx })
          changes.push({ row, before: null })
        }
      }
    })
    // historique par adresse (même rendu que les modifications manuelles), puis une ligne de synthèse
    for (const { row, before } of changes) {
      await row.refresh()
      const after = ipSnapshot(row, subnet, defs)
      if (before) await audit(ctx, 'update', 'ip_address', row.id, { label: after.ip, diff: diffOf(before, after), source: 'import_excel' }, subnet.id)
      else await audit(ctx, 'create', 'ip_address', row.id, { label: after.ip, values: after, source: 'import_excel' }, subnet.id)
    }
    await audit(ctx, 'import', 'subnet', subnet.id, { label: subnet.cidr, source: 'excel', file: file.clientName, created: plan.created, updated: plan.updated }, subnet.id)
    return { ...report, applied: true }
  }

  /** Droits d'écriture exigés selon ce que le fichier fait réellement (création / modification), dans le périmètre autorisé. */
  private async assertAllowed(ctx: HttpContext, subnet: Subnet, plan: ImportPlan) {
    if (plan.created) {
      const grant = await authorize(ctx, 'add', 'ip_address')
      for (const i of plan.items.filter((x) => !x.existing)) {
        assertPermits(grant, 'ip_address', columnGetter({ subnetId: subnet.id, state: i.values.state, deviceId: null }))
      }
    }
    if (plan.updated) {
      const grant = await authorize(ctx, 'change', 'ip_address')
      for (const i of plan.items.filter((x) => x.existing)) {
        const e = i.existing!
        assertPermits(grant, 'ip_address', columnGetter({ id: e.id, subnetId: e.subnetId, state: i.values.state ?? e.state, deviceId: e.deviceId }))
      }
    }
  }
}
