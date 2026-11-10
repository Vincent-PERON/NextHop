import ExcelJS from 'exceljs'
import IpAddress from '#models/ip_address'
import Subnet from '#models/subnet'
import CustomField from '#models/custom_field'
import { formatIp, parseIp, usableRange } from '#services/ip'
import { validateCustomValues, type CustomValues } from '#services/custom_fields'
import { hostnameRegex } from '#validators/ipam'
import { unprocessable } from '#exceptions/unprocessable'

/** Import / export Excel des adresses IP d'un sous-réseau. */

export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_UNCOMPRESSED_BYTES = 60 * 1024 * 1024
export const MAX_ROWS = 5000
export const SHEET_NAME = 'Adresses IP'

type State = 'active' | 'reserved' | 'offline' | 'dhcp'
const STATE_LABELS: Record<State, string> = { active: 'Actif', reserved: 'Réservé', offline: 'Hors ligne', dhcp: 'DHCP' }

const NATIVE = [
  { key: 'ip', label: 'Adresse IP', aliases: ['ip', 'adresse', 'adresse ip', 'ip address', 'address'], width: 18 },
  { key: 'hostname', label: "Nom d'hôte", aliases: ['hostname', 'nom d hote', 'nom hote', 'hote', 'host', 'nom'], width: 28 },
  { key: 'description', label: 'Description', aliases: ['description'], width: 32 },
  { key: 'mac', label: 'Adresse MAC', aliases: ['mac', 'adresse mac', 'mac address'], width: 20 },
  { key: 'owner', label: 'Propriétaire', aliases: ['proprietaire', 'owner'], width: 22 },
  { key: 'state', label: 'État', aliases: ['etat', 'state', 'statut'], width: 14 },
  { key: 'note', label: 'Note', aliases: ['note', 'notes', 'commentaire', 'commentaires', 'comment'], width: 36 },
  { key: 'exclude_ping', label: 'Exclure du ping', aliases: ['exclure du ping', 'exclure ping', 'exclude ping', 'exclude_ping'], width: 16 },
] as const
type NativeKey = (typeof NATIVE)[number]['key']

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const STATE_BY_TEXT = new Map<string, State>()
for (const [k, label] of Object.entries(STATE_LABELS)) {
  STATE_BY_TEXT.set(norm(k), k as State)
  STATE_BY_TEXT.set(norm(label), k as State)
}

// ---------------------------------------------------------------- export

/** Instantané « métier » d'une adresse (historique / audit) : identique à celui de l'API des adresses IP. */
export function ipSnapshot(row: IpAddress, subnet: Subnet, defs: CustomField[]) {
  const custom: Record<string, unknown> = {}
  for (const def of defs) custom[`cf_${def.name}`] = row.customFields?.[def.name] ?? null
  return {
    ip: formatIp(row.address, subnet.version),
    hostname: row.hostname,
    description: row.description,
    mac: row.mac,
    owner: row.owner,
    state: row.state,
    note: row.note,
    device_id: row.deviceId,
    exclude_ping: row.excludePing,
    ...custom,
  }
}

function customCellValue(def: CustomField, v: unknown): string | number {
  if (v === undefined || v === null) return ''
  if (def.type === 'boolean') return v === true ? 'Oui' : ''
  if (def.type === 'integer') return typeof v === 'number' ? v : Number(v)
  return String(v)
}

export async function buildWorkbook(subnet: Subnet, rows: IpAddress[], defs: CustomField[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'NextHop'
  wb.created = new Date()

  const ws = wb.addWorksheet(SHEET_NAME, { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.columns = [
    ...NATIVE.map((c) => ({ header: c.label, key: c.key, width: c.width })),
    ...defs.map((d) => ({ header: d.label, key: `cf_${d.name}`, width: Math.min(Math.max(d.label.length + 4, 16), 40) })),
  ]
  const head = ws.getRow(1)
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A6065' } }
  head.alignment = { vertical: 'middle' }

  for (const r of rows) {
    const row: Record<string, string | number> = {
      ip: formatIp(r.address, subnet.version),
      hostname: r.hostname ?? '',
      description: r.description ?? '',
      mac: r.mac ?? '',
      owner: r.owner ?? '',
      state: STATE_LABELS[r.state] ?? r.state,
      note: r.note ?? '',
      exclude_ping: r.excludePing ? 'Oui' : 'Non',
    }
    for (const d of defs) row[`cf_${d.name}`] = customCellValue(d, r.customFields?.[d.name])
    ws.addRow(row)
  }
  // Toutes les cellules texte restent du texte (jamais interprétées comme formule ou nombre par Excel)
  ws.eachRow((row, n) => {
    if (n === 1) return
    row.eachCell((cell) => {
      if (typeof cell.value === 'string') cell.numFmt = '@'
    })
  })
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } }

  const info = wb.addWorksheet('Informations')
  info.columns = [{ width: 26 }, { width: 90 }]
  const range = usableRange({ version: subnet.version, mask: subnet.mask, start: subnet.networkStart, end: subnet.networkEnd })
  const lines: [string, string][] = [
    ['Sous-réseau', subnet.cidr],
    ['Adresses utilisables', `${formatIp(range.first, subnet.version)} → ${formatIp(range.last, subnet.version)}`],
    ['Exporté le', new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'],
    ['', ''],
    ['Réimport', `Ce fichier peut être modifié puis réimporté dans le même sous-réseau (feuille « ${SHEET_NAME} », en-têtes en ligne 1).`],
    ['Adresse IP', "Obligatoire : une ligne par adresse. Une adresse déjà présente est mise à jour, sinon elle est créée. Aucune adresse n'est jamais supprimée par un import."],
    ['Colonnes', 'Seules les colonnes présentes sont prises en compte ; une cellule vide efface la valeur (sauf l’état, qui reste inchangé).'],
    ['État', 'Actif, Réservé, Hors ligne ou DHCP.'],
    ['Exclure du ping', 'Oui ou Non.'],
    ['Champs personnalisés', 'Une colonne par champ (libellé en en-tête). Oui/Non pour les cases, AAAA-MM-JJ pour les dates, une valeur de la liste pour les choix.'],
  ]
  for (const l of lines) info.addRow(l)
  info.getColumn(1).font = { bold: true }
  info.getColumn(2).alignment = { wrapText: true, vertical: 'top' }

  return Buffer.from(await wb.xlsx.writeBuffer())
}

// ---------------------------------------------------------------- lecture

/** Taille totale décompressée annoncée par l'archive (garde contre les « bombes » zip) ; null si ce n'est pas un zip lisible. */
export function zipUncompressedSize(buf: Buffer): number | null {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return null
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return null
  const entries = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  let total = 0
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return null
    total += buf.readUInt32LE(p + 24)
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return total
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object') {
    const o = v as any
    if (Array.isArray(o.richText)) return o.richText.map((t: any) => t.text).join('').trim()
    if ('result' in o) return cellText(o.result)
    if ('text' in o) return String(o.text ?? '').trim()
    if ('error' in o) return ''
    return ''
  }
  return String(v).trim()
}

export interface SheetGrid {
  headers: string[]
  rows: { row: number; cells: string[] }[]
}

export async function readSheet(buffer: Buffer): Promise<SheetGrid> {
  const size = zipUncompressedSize(buffer)
  if (size === null) return unprocessable("Le fichier n'est pas un classeur Excel (.xlsx) valide.")
  if (size > MAX_UNCOMPRESSED_BYTES) return unprocessable('Classeur trop volumineux une fois décompressé.')
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buffer as any)
  } catch {
    return unprocessable("Le fichier n'est pas un classeur Excel (.xlsx) lisible.")
  }
  const ws = wb.getWorksheet(SHEET_NAME) ?? wb.worksheets[0]
  if (!ws) return unprocessable('Le classeur ne contient aucune feuille.')
  if (ws.rowCount > MAX_ROWS + 1) return unprocessable(`Trop de lignes : ${MAX_ROWS} adresses au maximum par import.`)
  const width = Math.min(ws.columnCount, 80)
  const headers: string[] = []
  for (let c = 1; c <= width; c++) headers.push(cellText(ws.getRow(1).getCell(c).value))
  const rows: SheetGrid['rows'] = []
  for (let r = 2; r <= ws.rowCount; r++) {
    const cells: string[] = []
    for (let c = 1; c <= width; c++) cells.push(cellText(ws.getRow(r).getCell(c).value))
    if (cells.some((v) => v !== '')) rows.push({ row: r, cells })
  }
  return { headers, rows }
}

// ---------------------------------------------------------------- plan d'import

export interface PlanItem {
  row: number
  address: bigint
  existing: IpAddress | null
  values: Partial<{
    hostname: string | null
    description: string | null
    mac: string | null
    owner: string | null
    state: State
    note: string | null
    excludePing: boolean
    customFields: CustomValues | null
  }>
}

export interface ImportPlan {
  items: PlanItem[]
  created: number
  updated: number
  unchanged: number
  errors: { row: number; message: string }[]
  ignoredColumns: string[]
}

const YES = new Set(['oui', 'yes', 'true', '1', 'x', 'vrai'])
const NO = new Set(['non', 'no', 'false', '0', 'faux'])

function toCustom(def: CustomField, text: string): string | number | boolean | null {
  if (text === '') return null
  switch (def.type) {
    case 'boolean': {
      const t = norm(text)
      if (YES.has(t)) return true
      if (NO.has(t)) return null
      return unprocessable(`« ${def.label} » : Oui ou Non attendu.`)
    }
    case 'integer':
      return /^-?\d{1,15}$/.test(text) ? Number(text) : unprocessable(`« ${def.label} » : nombre entier attendu.`)
    case 'date': {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text)
      return m ? `${m[3]}-${m[2]}-${m[1]}` : text
    }
    default:
      return text
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export function planImport(subnet: Subnet, defs: CustomField[], grid: SheetGrid, existingRows: IpAddress[]): ImportPlan {
  const plan: ImportPlan = { items: [], created: 0, updated: 0, unchanged: 0, errors: [], ignoredColumns: [] }

  // colonnes reconnues : en-tête → clé native ou champ personnalisé
  const colKey: (NativeKey | `cf:${string}` | null)[] = grid.headers.map((h) => {
    const n = norm(h)
    if (!n) return null
    const native = NATIVE.find((c) => (c.aliases as readonly string[]).includes(n) || norm(c.label) === n)
    if (native) return native.key
    const def = defs.find((d) => norm(d.label) === n)
    return def ? (`cf:${def.name}` as const) : null
  })
  grid.headers.forEach((h, i) => {
    if (h && !colKey[i]) plan.ignoredColumns.push(h)
  })
  const ipCol = colKey.indexOf('ip')
  if (ipCol < 0) return unprocessable("Colonne « Adresse IP » introuvable en ligne 1 : utilisez un fichier exporté depuis NextHop.")

  const range = usableRange({ version: subnet.version, mask: subnet.mask, start: subnet.networkStart, end: subnet.networkEnd })
  const byAddress = new Map(existingRows.map((r) => [r.address.toString(), r]))
  const seen = new Map<string, number>()
  const has = (k: string) => colKey.includes(k as any)
  const cell = (cells: string[], k: string) => cells[colKey.indexOf(k as any)] ?? ''

  for (const { row, cells } of grid.rows) {
    const fail = (message: string) => plan.errors.push({ row, message })
    const ip = parseIp(cells[ipCol])
    if (!ip || ip.version !== subnet.version) {
      fail(`Adresse IP invalide : « ${cells[ipCol]} ».`)
      continue
    }
    if (ip.value < range.first || ip.value > range.last) {
      fail(`${cells[ipCol]} n'est pas une adresse utilisable de ${subnet.cidr}.`)
      continue
    }
    const key = ip.value.toString()
    if (seen.has(key)) {
      fail(`Adresse en double (déjà en ligne ${seen.get(key)}).`)
      continue
    }
    seen.set(key, row)
    const existing = byAddress.get(key) ?? null

    try {
      const values: PlanItem['values'] = {}
      const text = (k: NativeKey, max: number, label: string): string | null => {
        const v = cell(cells, k)
        if (v.length > max) return unprocessable(`${label} : ${max} caractères maximum.`)
        return v === '' ? null : v
      }
      if (has('hostname')) {
        const v = text('hostname', 253, "Nom d'hôte")
        if (v !== null && !hostnameRegex.test(v)) return unprocessable(`Nom d'hôte invalide : « ${v} ».`)
        values.hostname = v
      }
      if (has('description')) values.description = text('description', 200, 'Description')
      if (has('owner')) values.owner = text('owner', 100, 'Propriétaire')
      if (has('note')) values.note = text('note', 2000, 'Note')
      if (has('mac')) {
        let v = cell(cells, 'mac')
        if (/^[0-9a-fA-F]{12}$/.test(v)) v = v.match(/../g)!.join(':')
        if (v !== '' && !/^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/.test(v)) return unprocessable(`Adresse MAC invalide : « ${v} ».`)
        values.mac = v === '' ? null : v.toLowerCase().replaceAll('-', ':')
      }
      if (has('state')) {
        const v = cell(cells, 'state')
        if (v !== '') {
          const st = STATE_BY_TEXT.get(norm(v))
          if (!st) return unprocessable(`État inconnu : « ${v} » (Actif, Réservé, Hors ligne ou DHCP).`)
          values.state = st
        }
      }
      if (has('exclude_ping')) {
        const v = norm(cell(cells, 'exclude_ping'))
        if (v === '' || NO.has(v)) values.excludePing = false
        else if (YES.has(v)) values.excludePing = true
        else return unprocessable('Exclure du ping : Oui ou Non attendu.')
      }
      const customPresent = defs.filter((d) => has(`cf:${d.name}`))
      if (customPresent.length || !existing) {
        const merged: Record<string, unknown> = { ...(existing?.customFields ?? {}) }
        for (const d of customPresent) {
          const v = toCustom(d, cell(cells, `cf:${d.name}`))
          if (v === null) delete merged[d.name]
          else merged[d.name] = v
        }
        values.customFields = validateCustomValues(merged, defs)
      }
      if (!existing) values.state ??= 'active'

      let changed = !existing
      if (existing) {
        const cmp: [unknown, unknown][] = [
          [values.hostname, existing.hostname], [values.description, existing.description], [values.mac, existing.mac],
          [values.owner, existing.owner], [values.note, existing.note], [values.state, existing.state],
          [values.excludePing, existing.excludePing], [values.customFields, existing.customFields],
        ]
        const keys = ['hostname', 'description', 'mac', 'owner', 'note', 'state', 'excludePing', 'customFields'] as const
        changed = keys.some((k, i) => k in values && values[k] !== undefined && !same(cmp[i][0], cmp[i][1]))
      }
      if (!changed) {
        plan.unchanged++
        continue
      }
      plan.items.push({ row, address: ip.value, existing, values })
      if (existing) plan.updated++
      else plan.created++
    } catch (e: any) {
      fail(String(e?.message ?? 'Ligne invalide.'))
    }
  }
  return plan
}
