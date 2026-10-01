import { iterateInsertStatements, type SqlLiteral } from '#services/phpipam_import/tokenizer'

/**
 * Tables phpIPAM prises en charge par l'import. Whitelist stricte : toute autre table présente dans
 * le dump (utilisateurs, traductions, config, tags, vrf, ...) est ignorée — son contenu n'est ni
 * conservé ni interprété. Aucun dump réel n'a pu être fourni pour vérifier les noms exacts : cette
 * whitelist accepte plusieurs alias par table (variantes connues selon les versions de phpIPAM) ;
 * une table absente de cette liste est simplement ignorée, jamais une erreur bloquante.
 */
export const KNOWN_TABLES = ['sections', 'subnets', 'ipaddresses', 'vlans', 'devices'] as const
export type KnownTable = (typeof KNOWN_TABLES)[number]

const TABLE_ALIASES: Record<string, KnownTable> = {
  sections: 'sections',
  subnets: 'subnets',
  ipaddresses: 'ipaddresses',
  ip_addresses: 'ipaddresses',
  vlan: 'vlans',
  vlans: 'vlans',
  devices: 'devices',
}

export type DumpRow = Record<string, SqlLiteral>

export interface ParsedDump {
  tables: Map<KnownTable, DumpRow[]>
  /** Noms de tables rencontrées dans le dump mais hors périmètre (juste informatif). */
  ignoredTables: string[]
  /** Nombre de tuples rencontrés pour des tables connues mais illisibles (syntaxe inattendue). */
  unparsableRowCount: number
}

/**
 * Parse le texte d'un dump `mysqldump` et ne retient que les lignes des tables phpIPAM attendues.
 * N'exécute jamais rien : ne produit que des structures de données (voir tokenizer.ts).
 */
export function parseDump(sqlText: string): ParsedDump {
  const tables = new Map<KnownTable, DumpRow[]>()
  const ignoredTables = new Set<string>()
  let unparsableRowCount = 0

  for (const stmt of iterateInsertStatements(sqlText)) {
    const table = TABLE_ALIASES[stmt.table.toLowerCase()]
    unparsableRowCount += stmt.unparsableRows
    if (!table) {
      ignoredTables.add(stmt.table)
      continue
    }
    const rows = tables.get(table) ?? []
    for (const values of stmt.rows) {
      const row: DumpRow = {}
      stmt.columns.forEach((col, idx) => (row[col] = values[idx]))
      rows.push(row)
    }
    tables.set(table, rows)
  }

  return { tables, ignoredTables: [...ignoredTables], unparsableRowCount }
}
