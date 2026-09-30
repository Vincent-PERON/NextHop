import type { HttpContext } from '@adonisjs/core/http'
import { readFile, unlink } from 'node:fs/promises'
import Vlan from '#models/vlan'
import Subnet from '#models/subnet'
import { unprocessable, notFound } from '#exceptions/unprocessable'
import { audit } from '#services/audit'
import { cidrString } from '#services/ip'
import { parseDump } from '#services/phpipam_import/dump_parser'
import { buildImportDataset, suggestIpState, type ImportDataset } from '#services/phpipam_import/mapper'
import { runImport } from '#services/phpipam_import/importer'
import { ImportSessionCache } from '#services/phpipam_import/session_cache'
import { phpipamImportConfirmValidator } from '#validators/phpipam_import'

/** Un seul processus backend (pas de replicas, cf. docker-compose.yml) : un cache mémoire suffit. */
const sessions = new ImportSessionCache<ImportDataset>()

const MAX_SAMPLE = 20
const MAX_WARNINGS = 500

/** Heuristique anti-binaire : un vrai export SQL texte ne contient quasiment jamais d'octet nul. */
function looksLikeText(buf: Buffer): boolean {
  const sample = buf.subarray(0, 8000)
  let nul = 0
  for (const byte of sample) if (byte === 0) nul++
  return sample.length === 0 || nul / sample.length < 0.01
}

/**
 * Écran d'administration « Importer depuis phpIPAM » (superuser uniquement, voir le groupe de
 * routes dans start/routes.ts). Le dump SQL n'est jamais exécuté : il est uniquement lu comme texte
 * et parsé en données (voir services/phpipam_import/). `preview` ne modifie jamais la base ;
 * `confirm` écrit dans une transaction unique.
 */
export default class PhpipamImportController {
  async preview(ctx: HttpContext) {
    const { request } = ctx
    const file = request.file('dump', { size: '64mb', extnames: ['sql', 'txt'] })
    if (!file) return unprocessable('Fichier manquant.')
    if (!file.isValid) return unprocessable(file.errors[0]?.message ?? 'Fichier invalide.')
    const data = await readFile(file.tmpPath!)
    await unlink(file.tmpPath!).catch(() => {}) // fichier temporaire (tmpfs) : nettoyage best-effort

    if (!looksLikeText(data)) return unprocessable('Fichier non reconnu comme export SQL texte.')
    const text = data.toString('utf8')
    if (!/INSERT\s+INTO/i.test(text)) return unprocessable("Aucune instruction INSERT trouvée : ce fichier ne ressemble pas à un dump SQL.")

    const dataset = buildImportDataset(parseDump(text))

    // Recoupement en base, purement indicatif : le contrôle définitif est refait dans la transaction
    // de confirmation (l'état de la base peut changer entre l'aperçu et la confirmation).
    for (const v of dataset.vlans) {
      if (await Vlan.query().where('vid', v.vid).first()) {
        dataset.warnings.push({ entity: 'vlan', sourceId: v.sourceVlanId, message: `VLAN ${v.vid} existe déjà en base, sera réutilisé.`, severity: 'warning' })
      }
    }
    for (const s of dataset.subnets) {
      const clash = await Subnet.query()
        .where('version', s.version)
        .where('network_start', '<=', s.networkEnd.toString())
        .where('network_end', '>=', s.networkStart.toString())
        .first()
      if (clash) {
        dataset.warnings.push({
          entity: 'subnet',
          sourceId: s.sourceSubnetId,
          message: `Sous-réseau #${s.sourceSubnetId} : chevauche un sous-réseau déjà existant en base (${clash.cidr}), sera ignoré à la confirmation.`,
          severity: 'warning',
        })
      }
    }

    const sessionId = sessions.put(dataset, ctx.auth.user!.id)

    return {
      session_id: sessionId,
      expires_in: 900,
      counts: {
        sites: dataset.sites.filter((s) => s.kind !== 'group').length,
        site_groups: dataset.sites.filter((s) => s.kind !== 'site').length,
        vlans: dataset.vlans.length,
        subnets: dataset.subnets.length,
        ip_addresses: dataset.ipAddresses.length,
        devices: dataset.devices.length,
        custom_field_columns: dataset.customFieldColumns.length,
        subnets_ignored_as_folders: dataset.subnetsIgnoredAsFolders,
      },
      warnings: dataset.warnings.slice(0, MAX_WARNINGS),
      warnings_total: dataset.warnings.length,
      samples: {
        sites: dataset.sites.slice(0, MAX_SAMPLE).map((s) => ({ name: s.name, kind: s.kind })),
        subnets: dataset.subnets.slice(0, MAX_SAMPLE).map((s) => ({ cidr: cidrString({ version: s.version, mask: s.mask, start: s.networkStart, end: s.networkEnd }), description: s.description })),
        ip_addresses: dataset.ipAddresses.slice(0, MAX_SAMPLE).map((ip) => ({ address: ip.address.toString(), hostname: ip.hostname, tag: ip.tag })),
        devices: dataset.devices.slice(0, MAX_SAMPLE).map((d) => ({ name: d.name, management_ip: d.managementIp })),
      },
      tag_mapping: Object.fromEntries(Object.entries(dataset.tagCounts).map(([tag, count]) => [tag, { count, suggested: suggestIpState(tag) }])),
      custom_field_columns: dataset.customFieldColumns,
      ignored_tables: dataset.ignoredTables,
      unparsable_row_count: dataset.unparsableRowCount,
    }
  }

  async confirm(ctx: HttpContext) {
    const payload = await ctx.request.validateUsing(phpipamImportConfirmValidator)
    const dataset = sessions.get(payload.sessionId, ctx.auth.user!.id)
    if (!dataset) return notFound("Session d'import expirée ou introuvable : relancez l'aperçu.")
    sessions.discard(payload.sessionId)

    const result = await runImport(dataset, {
      importDevices: payload.importDevices ?? false,
      tagMappingOverrides: payload.tagMappingOverrides,
      customFieldDecisions: payload.customFieldDecisions,
    })

    await audit(ctx, 'import', 'phpipam_import', null, { counts: result.counts, warningsCount: result.warnings.length })

    return { ok: true, counts: result.counts, warnings: result.warnings.slice(0, MAX_WARNINGS), warnings_total: result.warnings.length }
  }
}
