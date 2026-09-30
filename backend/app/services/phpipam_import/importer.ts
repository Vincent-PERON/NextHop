import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Site from '#models/site'
import SiteGroup from '#models/site_group'
import Vlan from '#models/vlan'
import IpAddress from '#models/ip_address'
import Device from '#models/device'
import DeviceType from '#models/device_type'
import DeviceRole from '#models/device_role'
import Manufacturer from '#models/manufacturer'
import CustomField from '#models/custom_field'
import { slugify } from '#services/text'
import { formatIp, parseIp, type ParsedCidr } from '#services/ip'
import { withSubnetLock, createSubnet, normalizeNetworkFields, type SubnetMeta } from '#services/subnet_service'
import { validateCustomValues, generateFieldName, MAX_CUSTOM_FIELDS } from '#services/custom_fields'
import type { ImportDataset, ImportWarning, IpState } from '#services/phpipam_import/mapper'
import { suggestIpState } from '#services/phpipam_import/mapper'

export interface ImportOptions {
  importDevices: boolean
  tagMappingOverrides?: Record<string, IpState>
  customFieldDecisions?: Record<string, 'text' | 'longtext' | 'skip'>
}

export interface ImportCounts {
  sites: number
  siteGroups: number
  vlans: number
  subnets: number
  ipAddresses: number
  devices: number
  customFields: number
  subnetsSkipped: number
  ipAddressesSkipped: number
  devicesSkipped: number
}

export interface ImportResult {
  counts: ImportCounts
  warnings: ImportWarning[]
}

async function uniqueSlug(Model: { query: (o: { client: TransactionClientContract }) => any }, base: string, trx: TransactionClientContract) {
  const root = slugify(base) || 'x'
  let slug = root
  for (let i = 2; await Model.query({ client: trx }).where('slug', slug).first(); i++) slug = `${root}-${i}`
  return slug
}

async function uniqueName(
  Model: { query: (o: { client: TransactionClientContract }) => any },
  base: string,
  trx: TransactionClientContract,
  scope?: (q: any) => any
) {
  const root = base.trim() || 'Import'
  let name = root
  for (let i = 2; ; i++) {
    const q = Model.query({ client: trx }).where('name', name)
    if (scope) scope(q)
    if (!(await q.first())) return name
    name = `${root} (${i})`
  }
}

async function ensureManufacturer(trx: TransactionClientContract) {
  const slug = 'import-phpipam'
  return (await Manufacturer.query({ client: trx }).where('slug', slug).first()) ?? Manufacturer.create({ name: 'Import phpIPAM', slug }, { client: trx })
}

async function ensureDeviceRole(trx: TransactionClientContract) {
  const slug = 'importe'
  return (
    (await DeviceRole.query({ client: trx }).where('slug', slug).first()) ??
    DeviceRole.create({ name: 'Importé', slug, color: '9e9e9e' }, { client: trx })
  )
}

async function ensureDeviceType(manufacturerId: number, trx: TransactionClientContract) {
  const slug = 'generique'
  const existing = await DeviceType.query({ client: trx }).where('manufacturer_id', manufacturerId).where('slug', slug).first()
  if (existing) return existing
  return DeviceType.create({ manufacturerId, model: 'Générique', slug, uHeight: 1, isFullDepth: true }, { client: trx })
}

/**
 * Écrit le jeu de données normalisé (`ImportDataset`, produit par `mapper.ts`) dans le schéma
 * NextHop, dans une seule transaction sérialisée par `withSubnetLock` (sérialise contre toute autre
 * écriture de sous-réseau pendant l'import, le cas le plus sensible au chevauchement concurrent).
 *
 * Politique d'erreur : une ligne individuellement invalide (chevauchement de sous-réseau détecté
 * seulement à l'écriture, valeur de champ personnalisé rejetée, etc.) est ignorée et journalisée
 * dans `warnings`, sans annuler le reste de l'import. Seule une erreur inattendue annule toute la
 * transaction (aucune écriture partielle en base dans ce cas, `db.transaction` fait le rollback).
 */
export async function runImport(dataset: ImportDataset, options: ImportOptions): Promise<ImportResult> {
  const warnings: ImportWarning[] = [...dataset.warnings]
  const counts: ImportCounts = {
    sites: 0,
    siteGroups: 0,
    vlans: 0,
    subnets: 0,
    ipAddresses: 0,
    devices: 0,
    customFields: 0,
    subnetsSkipped: 0,
    ipAddressesSkipped: 0,
    devicesSkipped: 0,
  }

  await withSubnetLock(async (trx) => {
    const sectionsById = new Map(dataset.sites.map((s) => [s.sourceSectionId, s]))
    const groupDbId = new Map<number, number>()
    const siteDbId = new Map<number, number>()
    let placeholderSiteId: number | null = null

    async function ensurePlaceholderSite(): Promise<number> {
      if (placeholderSiteId !== null) return placeholderSiteId
      const slug = 'import-phpipam'
      const existing = await Site.query({ client: trx }).where('slug', slug).first()
      const row = existing ?? (await Site.create({ name: 'Import phpIPAM', slug, status: 'active' }, { client: trx }))
      if (!existing) counts.sites++
      placeholderSiteId = row.id
      return row.id
    }

    async function resolveGroupId(sourceId: number): Promise<number | null> {
      if (groupDbId.has(sourceId)) return groupDbId.get(sourceId)!
      const section = sectionsById.get(sourceId)
      if (!section) return null
      const parentGroupId = section.parentSourceSectionId !== null ? await resolveGroupId(section.parentSourceSectionId) : null
      const name = await uniqueName(SiteGroup, section.name, trx)
      const slug = await uniqueSlug(SiteGroup, name, trx)
      const row = await SiteGroup.create({ name, slug, parentId: parentGroupId }, { client: trx })
      counts.siteGroups++
      groupDbId.set(sourceId, row.id)
      return row.id
    }

    async function resolveSiteId(sourceId: number): Promise<number> {
      if (siteDbId.has(sourceId)) return siteDbId.get(sourceId)!
      const section = sectionsById.get(sourceId)!
      const groupId = section.parentSourceSectionId !== null ? await resolveGroupId(section.parentSourceSectionId) : null
      const name = await uniqueName(Site, section.name, trx)
      const slug = await uniqueSlug(Site, name, trx)
      const row = await Site.create({ name, slug, status: 'active', siteGroupId: groupId }, { client: trx })
      counts.sites++
      siteDbId.set(sourceId, row.id)
      return row.id
    }

    async function resolveSiteForSection(sourceSectionId: number | null): Promise<number> {
      if (sourceSectionId !== null) {
        const section = sectionsById.get(sourceSectionId)
        if (section && (section.kind === 'site' || section.kind === 'both')) return resolveSiteId(sourceSectionId)
      }
      return ensurePlaceholderSite()
    }

    // Groupes et sites : d'abord tout ce qui a des enfants (groupes), puis les feuilles — la
    // récursion de resolveGroupId/resolveSiteId gère déjà l'ordre correct, on se contente d'appeler
    // pour chaque section connue.
    for (const section of dataset.sites) {
      if (section.kind === 'group' || section.kind === 'both') await resolveGroupId(section.sourceSectionId)
      if (section.kind === 'site' || section.kind === 'both') await resolveSiteId(section.sourceSectionId)
    }

    // --- VLANs : réutilise un VLAN existant portant le même vid plutôt que d'en créer un doublon.
    const vlanDbId = new Map<number, number>()
    for (const v of dataset.vlans) {
      const existing = await Vlan.query({ client: trx }).where('vid', v.vid).first()
      if (existing) {
        vlanDbId.set(v.sourceVlanId, existing.id)
        continue
      }
      const row = await Vlan.create({ vid: v.vid, name: v.name, description: v.description }, { client: trx })
      counts.vlans++
      vlanDbId.set(v.sourceVlanId, row.id)
    }

    // --- Sous-réseaux
    const subnetDbId = new Map<number, number>()
    for (const s of dataset.subnets) {
      const siteId = await resolveSiteForSection(s.sourceSectionId)
      const cidr: ParsedCidr = { version: s.version, mask: s.mask, start: s.networkStart, end: s.networkEnd }
      const meta: SubnetMeta = {
        gateway: s.gateway,
        vlanId: s.sourceVlanId !== null ? (vlanDbId.get(s.sourceVlanId) ?? null) : null,
        description: s.description,
        isPool: s.isPool,
        pingSubnet: s.pingSubnet,
        discoverSubnet: s.discoverSubnet,
        resolveDns: s.resolveDns,
      }
      if (meta.gateway) {
        try {
          normalizeNetworkFields(cidr, meta)
        } catch {
          warnings.push({ entity: 'subnet', sourceId: s.sourceSubnetId, message: `Sous-réseau #${s.sourceSubnetId} : passerelle « ${meta.gateway} » invalide, ignorée.`, severity: 'warning' })
          meta.gateway = null
        }
      }
      try {
        const row = await createSubnet(siteId, cidr, meta, trx)
        subnetDbId.set(s.sourceSubnetId, row.id)
        counts.subnets++
      } catch (e) {
        warnings.push({
          entity: 'subnet',
          sourceId: s.sourceSubnetId,
          message: `Sous-réseau #${s.sourceSubnetId} : ${e instanceof Error ? e.message : 'conflit détecté à l’écriture'}, ignoré.`,
          severity: 'skip',
        })
        counts.subnetsSkipped++
      }
    }

    // --- Champs personnalisés : créés une fois pour toutes avant les adresses IP.
    const existingDefs = await CustomField.query({ client: trx }).orderBy('position').orderBy('id')
    let totalFields = existingDefs.length
    let nextPosition = existingDefs.reduce((m, d) => Math.max(m, d.position), 0) + 1
    const fieldDefByColumn = new Map<string, CustomField>()
    for (const col of dataset.customFieldColumns) {
      const decision = options.customFieldDecisions?.[col.column] ?? col.suggestedType
      if (decision === 'skip') continue
      if (totalFields >= MAX_CUSTOM_FIELDS) {
        warnings.push({ entity: 'custom_field', sourceId: col.column, message: `Limite de ${MAX_CUSTOM_FIELDS} champs personnalisés atteinte : colonne « ${col.column} » non importée.`, severity: 'skip' })
        continue
      }
      const name = await generateFieldName(col.column, trx)
      const row = await CustomField.create({ name, label: col.column, type: decision, required: false, visible: true, options: null, position: nextPosition++ }, { client: trx })
      fieldDefByColumn.set(col.column, row)
      totalFields++
      counts.customFields++
    }
    const allDefs = [...existingDefs, ...fieldDefByColumn.values()]

    // --- Adresses IP
    const ipDbBySource = new Map<number, { subnetId: number; address: bigint }>()
    for (const ip of dataset.ipAddresses) {
      const subnetId = subnetDbId.get(ip.sourceSubnetId)
      if (!subnetId) {
        warnings.push({ entity: 'ip_address', sourceId: ip.sourceIpId, message: `Adresse IP #${ip.sourceIpId} : sous-réseau non importé, ignorée.`, severity: 'skip' })
        counts.ipAddressesSkipped++
        continue
      }
      const state = (ip.tag !== null ? options.tagMappingOverrides?.[ip.tag] : undefined) ?? suggestIpState(ip.tag)

      let customFields: Record<string, string | number | boolean> | null = null
      if (Object.keys(ip.customFieldValues).length) {
        const input: Record<string, string> = {}
        for (const [col, val] of Object.entries(ip.customFieldValues)) {
          const def = fieldDefByColumn.get(col)
          if (def) input[def.name] = val
        }
        if (Object.keys(input).length) {
          try {
            customFields = validateCustomValues(input, allDefs)
          } catch {
            warnings.push({ entity: 'ip_address', sourceId: ip.sourceIpId, message: `Adresse IP #${ip.sourceIpId} : champs personnalisés ignorés (valeur invalide).`, severity: 'warning' })
            customFields = null
          }
        }
      }

      try {
        await IpAddress.create(
          {
            subnetId,
            address: ip.address,
            hostname: ip.hostname,
            description: ip.description,
            mac: ip.mac,
            owner: ip.owner,
            state,
            note: ip.note,
            deviceId: null,
            excludePing: ip.excludePing,
            customFields,
          },
          { client: trx }
        )
        counts.ipAddresses++
        ipDbBySource.set(ip.sourceIpId, { subnetId, address: ip.address })
      } catch (e) {
        warnings.push({ entity: 'ip_address', sourceId: ip.sourceIpId, message: `Adresse IP #${ip.sourceIpId} : ${e instanceof Error ? e.message : 'conflit'}, ignorée.`, severity: 'skip' })
        counts.ipAddressesSkipped++
      }
    }

    // --- Équipements (optionnel)
    if (options.importDevices && dataset.devices.length) {
      const manufacturer = await ensureManufacturer(trx)
      const deviceType = await ensureDeviceType(manufacturer.id, trx)
      const role = await ensureDeviceRole(trx)
      const deviceDbId = new Map<number, number>()

      for (const d of dataset.devices) {
        const siteId = await resolveSiteForSection(d.sourceSectionId)
        const name = await uniqueName(Device, d.name ?? `Équipement ${d.sourceDeviceId}`, trx, (q) => q.where('site_id', siteId))
        let managementIp: string | null = null
        if (d.managementIp) {
          const parsed = parseIp(d.managementIp)
          if (parsed) managementIp = formatIp(parsed.value, parsed.version)
          else warnings.push({ entity: 'device', sourceId: d.sourceDeviceId, message: `Équipement #${d.sourceDeviceId} : adresse de gestion « ${d.managementIp} » invalide, ignorée.`, severity: 'warning' })
        }
        try {
          const row = await Device.create(
            { name, deviceTypeId: deviceType.id, roleId: role.id, siteId, status: 'active', managementIp, description: d.description },
            { client: trx }
          )
          deviceDbId.set(d.sourceDeviceId, row.id)
          counts.devices++
        } catch (e) {
          warnings.push({ entity: 'device', sourceId: d.sourceDeviceId, message: `Équipement #${d.sourceDeviceId} : ${e instanceof Error ? e.message : 'conflit'}, ignoré.`, severity: 'skip' })
          counts.devicesSkipped++
        }
      }

      for (const ip of dataset.ipAddresses) {
        if (!ip.sourceDeviceId || !deviceDbId.has(ip.sourceDeviceId)) continue
        const created = ipDbBySource.get(ip.sourceIpId)
        if (!created) continue
        await IpAddress.query({ client: trx })
          .where('subnet_id', created.subnetId)
          .where('address', created.address.toString())
          .update({ device_id: deviceDbId.get(ip.sourceDeviceId) })
      }
    } else if (dataset.devices.length) {
      warnings.push({
        entity: 'device',
        sourceId: 'all',
        message: `${dataset.devices.length} équipement(s) présent(s) dans le dump, non importés (case « importer aussi les équipements » non cochée).`,
        severity: 'warning',
      })
    }
  })

  return { counts, warnings }
}
