import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import Scan from '#models/scan'
import Subnet from '#models/subnet'
import { scanValidator, applyScanValidator } from '#validators/ipam'
import { planScan, runScan, UserFacingError, type ScanHit } from '#services/scan_service'
import { conflict, unprocessable } from '#exceptions/unprocessable'
import { audit } from '#services/audit'
import { accessFor, assertPermits, authorize, findScoped } from '#services/access'
import { importHits } from '#services/scan_import'
import { assertScanAllowed, isAdvancedScan, withScanStartLock } from '#services/scan_limits'

export default class ScansController {
  async start(ctx: HttpContext) {
    const { type, auto_apply: autoApplyWanted } = await ctx.request.validateUsing(scanValidator)
    // Ping ICMP : droit « scan ». Méthodes avancées (nmap, SNMP) : droit dédié « scan_advanced », en plus de « scan ».
    const subnet = await findScoped(ctx, Subnet, 'subnet', isAdvancedScan(type) ? 'scan_advanced' : 'scan', ctx.params.id)

    // Ajout automatique : exige le droit d'ajouter des adresses dans ce sous-réseau, vérifié dès le lancement
    let autoApply = false
    let autoFill = false
    if (autoApplyWanted && type !== 'status') {
      const grant = await authorize(ctx, 'add', 'ip_address')
      const imported: Record<string, unknown> = { subnet_id: subnet.id, state: 'active', device_id: null }
      assertPermits(grant, 'ip_address', (c) => imported[c])
      autoApply = true
      // compléter les MAC / noms vides des adresses existantes demande en plus le droit de les modifier
      autoFill = (await accessFor(ctx)).can('change', 'ip_address')
    }

    const user = ctx.auth.user!
    const scan = await withScanStartLock(async () => {
      const active = await Scan.query()
        .where('subnet_id', subnet.id)
        .whereIn('status', ['pending', 'running'])
        .where('created_at', '>', DateTime.now().minus({ minutes: 30 }).toSQL({ includeOffset: false })!)
        .first()
      if (active) return conflict('Un scan est déjà en cours pour ce sous-réseau.')

      let plan: { total: number; estimatedSeconds: number }
      try {
        plan = await planScan(subnet, type)
      } catch (e) {
        if (e instanceof UserFacingError) return unprocessable(e.message)
        throw e
      }
      // plafonds anti-flood (scans simultanés, par utilisateur, par heure, délai par sous-réseau)
      await assertScanAllowed({ userId: user.id, isSuperuser: user.isSuperuser, subnetId: subnet.id })
      return Scan.create({
        subnetId: subnet.id,
        type,
        status: 'pending',
        total: plan.total,
        estimatedSeconds: plan.estimatedSeconds,
        userId: user.id,
        autoApply,
        autoFill,
      })
    })
    await audit(ctx, 'scan', 'subnet', subnet.id, { type })
    // Exécution asynchrone en arrière-plan ; le client interroge GET /scans/:id
    void runScan(scan.id)
    ctx.response.status(202)
    return scan
  }

  async forSubnet(ctx: HttpContext) {
    const subnet = await findScoped(ctx, Subnet, 'subnet', 'view', ctx.params.id)
    return Scan.query()
      .where('subnet_id', subnet.id)
      .select('id', 'type', 'status', 'phase', 'total', 'alive', 'processed', 'estimated_seconds', 'auto_apply', 'imported_count', 'completed_count', 'error', 'started_at', 'finished_at', 'created_at')
      .orderBy('id', 'desc')
      .limit(20)
  }

  async show(ctx: HttpContext) {
    const scan = await Scan.findOrFail(ctx.params.id)
    await findScoped(ctx, Subnet, 'subnet', 'view', scan.subnetId) // le scan hérite du périmètre de son sous-réseau
    // Durée écoulée calculée côté serveur : le décompte du client ne dépend pas de son horloge
    const elapsed = scan.startedAt ? Math.max(0, Math.round((scan.finishedAt ?? DateTime.now()).diff(scan.startedAt, 'seconds').seconds)) : 0
    return { ...scan.serialize(), elapsed_seconds: elapsed }
  }

  /** Enregistre les hôtes découverts inconnus comme adresses IP. */
  async apply(ctx: HttpContext) {
    const scan = await Scan.findOrFail(ctx.params.id)
    const subnet = await findScoped(ctx, Subnet, 'subnet', 'scan', scan.subnetId)
    const ipGrant = await authorize(ctx, 'add', 'ip_address')
    if (scan.status !== 'completed') return conflict("Le scan n'est pas terminé.")
    if (scan.type === 'status') return conflict("Un scan d'état n'a pas de nouvelles adresses à importer.")
    const { ips } = await ctx.request.validateUsing(applyScanValidator)
    const wanted = ips ? new Set(ips) : null
    const hits = ((scan.results as ScanHit[] | null) ?? []).filter((h) => !h.known && (!wanted || wanted.has(h.ip)))

    // l'import crée des adresses « actif » sans équipement : elles doivent rester dans le périmètre autorisé
    const imported: Record<string, unknown> = { subnet_id: subnet.id, state: 'active', device_id: null }
    assertPermits(ipGrant, 'ip_address', (c) => imported[c])

    const { created, handled } = await importHits(scan, subnet, hits, {
      access: await accessFor(ctx),
      fill: false,
      only: wanted,
      audit: async (action, id, changes) => {
        await audit(ctx, action, 'ip_address', id, changes, subnet.id)
      },
    })
    // Les hôtes traités passent en « déjà enregistrés » dans les résultats du scan
    const done = handled
    scan.results = ((scan.results as ScanHit[] | null) ?? []).map((h) => (done.has(h.ip) ? { ...h, known: true } : h))
    await scan.save()
    return { created }
  }
}
