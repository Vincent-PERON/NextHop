/**
 * Scanner SQL bas niveau pour dumps `mysqldump` : n'extrait QUE des tuples de valeurs littérales
 * issus d'instructions `INSERT INTO \`table\` (\`col\`,...) VALUES (...),(...);`. Rien de ce module
 * n'exécute ou n'interprète du SQL — il produit uniquement des structures de données. Tout ce qui
 * n'a pas la forme d'un INSERT (CREATE TABLE, commentaires, LOCK TABLES, autres instructions) est
 * simplement ignoré, jamais interprété.
 *
 * Conçu pour un seul passage linéaire sur le texte (pas de regex sur l'ensemble du fichier) : une
 * ligne d'un dump en extended-insert peut faire plusieurs Mo pour une grosse table.
 */

export type SqlLiteral = string | number | null | { kind: 'skip' }

export interface InsertStatement {
  table: string
  columns: string[]
  rows: SqlLiteral[][]
  /** Nombre de tuples rencontrés dans cette instruction mais qui n'ont pas pu être lus (syntaxe inattendue). */
  unparsableRows: number
}

const isDigit = (c: string) => c >= '0' && c <= '9'
const isIdentChar = (c: string) => /[a-zA-Z0-9_$]/.test(c)

/** Position atteinte pour un échec de lecture d'une valeur : la ligne est abandonnée, pas le fichier entier. */
class RowParseError extends Error {}

/**
 * Découpe le texte en instructions de plus haut niveau, séparées par un `;` hors chaîne/identifiant/
 * commentaire. Un seul passage, O(n).
 */
function* iterateStatements(sql: string): Generator<string> {
  let start = 0
  let i = 0
  const n = sql.length
  while (i < n) {
    const c = sql[i]
    if (c === "'" || c === '"') {
      const quote = c
      i++
      while (i < n) {
        if (sql[i] === '\\') {
          i += 2
          continue
        }
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      continue
    }
    if (c === '`') {
      i++
      while (i < n) {
        if (sql[i] === '`') {
          if (sql[i + 1] === '`') {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      continue
    }
    if (c === '/' && sql[i + 1] === '*') {
      i += 2
      while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
      continue
    }
    if ((c === '-' && sql[i + 1] === '-' && (sql[i + 2] === undefined || sql[i + 2] === ' ' || sql[i + 2] === '\t' || sql[i + 2] === '\n' || sql[i + 2] === '\r')) || c === '#') {
      while (i < n && sql[i] !== '\n') i++
      continue
    }
    if (c === ';') {
      yield sql.slice(start, i)
      i++
      start = i
      continue
    }
    i++
  }
  if (start < n && sql.slice(start).trim()) yield sql.slice(start)
}

/** Curseur mutable partagé par les helpers de lecture d'une instruction déjà isolée par `iterateStatements`. */
interface Cursor {
  s: string
  i: number
}

function skipWs(c: Cursor) {
  while (c.i < c.s.length && /\s/.test(c.s[c.i])) c.i++
}

/** Fait avancer le curseur si le mot-clé (insensible à la casse) est présent, entouré de limites de mot. */
function eatKeyword(c: Cursor, word: string): boolean {
  skipWs(c)
  const slice = c.s.slice(c.i, c.i + word.length)
  if (slice.toUpperCase() !== word.toUpperCase()) return false
  const after = c.s[c.i + word.length]
  if (after !== undefined && isIdentChar(after)) return false
  c.i += word.length
  return true
}

/** `` `identifiant` `` ou identifiant nu. */
function parseIdentifier(c: Cursor): string {
  skipWs(c)
  if (c.s[c.i] === '`') {
    c.i++
    let out = ''
    while (c.i < c.s.length) {
      if (c.s[c.i] === '`') {
        if (c.s[c.i + 1] === '`') {
          out += '`'
          c.i += 2
          continue
        }
        c.i++
        return out
      }
      out += c.s[c.i]
      c.i++
    }
    throw new RowParseError('identifiant non terminé')
  }
  let start = c.i
  while (c.i < c.s.length && isIdentChar(c.s[c.i])) c.i++
  if (c.i === start) throw new RowParseError('identifiant attendu')
  return c.s.slice(start, c.i)
}

function parseIdentifierList(c: Cursor): string[] {
  skipWs(c)
  if (c.s[c.i] !== '(') throw new RowParseError('liste de colonnes attendue')
  c.i++
  const out: string[] = []
  for (;;) {
    out.push(parseIdentifier(c))
    skipWs(c)
    if (c.s[c.i] === ',') {
      c.i++
      continue
    }
    if (c.s[c.i] === ')') {
      c.i++
      return out
    }
    throw new RowParseError('« , » ou « ) » attendu dans la liste de colonnes')
  }
}

const ESCAPES: Record<string, string> = {
  '0': '\0',
  n: '\n',
  r: '\r',
  t: '\t',
  b: '\b',
  Z: '\x1a',
  "'": "'",
  '"': '"',
  '\\': '\\',
}

function parseQuotedString(c: Cursor): string {
  const quote = c.s[c.i]
  c.i++
  let out = ''
  while (c.i < c.s.length) {
    const ch = c.s[c.i]
    if (ch === '\\') {
      const next = c.s[c.i + 1]
      out += next in ESCAPES ? ESCAPES[next] : next
      c.i += 2
      continue
    }
    if (ch === quote) {
      if (c.s[c.i + 1] === quote) {
        out += quote
        c.i += 2
        continue
      }
      c.i++
      return out
    }
    out += ch
    c.i++
  }
  throw new RowParseError('chaîne non terminée')
}

/** Entiers dépassant la précision sûre de `number` (adresses IPv6 en DECIMAL(39,0)) : conservés en texte. */
function parseNumber(c: Cursor): number | string {
  const start = c.i
  if (c.s[c.i] === '-') c.i++
  while (c.i < c.s.length && isDigit(c.s[c.i])) c.i++
  let isDecimal = false
  if (c.s[c.i] === '.') {
    isDecimal = true
    c.i++
    while (c.i < c.s.length && isDigit(c.s[c.i])) c.i++
  }
  const text = c.s.slice(start, c.i)
  if (!isDecimal && text.replace('-', '').length > 15) return text
  const n = Number(text)
  return Number.isFinite(n) ? n : text
}

function parseValue(c: Cursor): SqlLiteral {
  skipWs(c)
  const ch = c.s[c.i]
  if (ch === "'" || ch === '"') return parseQuotedString(c)
  if (eatKeyword(c, 'NULL')) return null
  if (c.s.slice(c.i, c.i + 2).toLowerCase() === '0x') {
    c.i += 2
    while (c.i < c.s.length && /[0-9a-fA-F]/.test(c.s[c.i])) c.i++
    return { kind: 'skip' }
  }
  if (c.s.slice(c.i, c.i + 7).toLowerCase() === '_binary') {
    c.i += 7
    skipWs(c)
    if (c.s[c.i] === "'" || c.s[c.i] === '"') parseQuotedString(c)
    return { kind: 'skip' }
  }
  if (ch === '-' || isDigit(ch)) return parseNumber(c)
  throw new RowParseError(`valeur inattendue « ${ch} »`)
}

/** Avance jusqu'au `)` qui referme le tuple courant (déjà entré), pour reprendre après une ligne corrompue. */
function skipToTupleEnd(c: Cursor) {
  let depth = 1
  while (c.i < c.s.length && depth > 0) {
    const ch = c.s[c.i]
    if (ch === "'" || ch === '"') {
      const quote = ch
      c.i++
      while (c.i < c.s.length) {
        if (c.s[c.i] === '\\') {
          c.i += 2
          continue
        }
        if (c.s[c.i] === quote) {
          if (c.s[c.i + 1] === quote) {
            c.i += 2
            continue
          }
          c.i++
          break
        }
        c.i++
      }
      continue
    }
    if (ch === '(') depth++
    else if (ch === ')') depth--
    c.i++
  }
}

function parseValuesList(c: Cursor, columnCount: number): { rows: SqlLiteral[][]; unparsableRows: number } {
  if (!eatKeyword(c, 'VALUES')) throw new RowParseError('VALUES attendu')
  const rows: SqlLiteral[][] = []
  let unparsableRows = 0
  for (;;) {
    skipWs(c)
    if (c.s[c.i] !== '(') break
    const tupleStart = c.i
    c.i++
    try {
      const row: SqlLiteral[] = []
      for (;;) {
        row.push(parseValue(c))
        skipWs(c)
        if (c.s[c.i] === ',') {
          c.i++
          continue
        }
        if (c.s[c.i] === ')') {
          c.i++
          break
        }
        throw new RowParseError('« , » ou « ) » attendu dans le tuple')
      }
      if (row.length === columnCount) rows.push(row)
      else unparsableRows++
    } catch {
      c.i = tupleStart + 1
      skipToTupleEnd(c)
      unparsableRows++
    }
    skipWs(c)
    if (c.s[c.i] === ',') {
      c.i++
      continue
    }
    break
  }
  return { rows, unparsableRows }
}

/** Analyse une instruction déjà isolée par `iterateStatements` ; retourne `null` si ce n'est pas un INSERT. */
function parseInsertStatement(stmtText: string): InsertStatement | null {
  const c: Cursor = { s: stmtText, i: 0 }
  if (!eatKeyword(c, 'INSERT')) return null
  // `INSERT IGNORE INTO ...` : mysqldump n'émet jamais ça par défaut, mais on le tolère.
  eatKeyword(c, 'IGNORE')
  if (!eatKeyword(c, 'INTO')) return null
  let table: string
  let columns: string[]
  try {
    table = parseIdentifier(c)
    columns = parseIdentifierList(c)
  } catch {
    return null
  }
  try {
    const { rows, unparsableRows } = parseValuesList(c, columns.length)
    return { table, columns, rows, unparsableRows }
  } catch {
    return { table, columns, rows: [], unparsableRows: 0 }
  }
}

/**
 * Point d'entrée : parcourt le dump et produit une `InsertStatement` par instruction `INSERT INTO`
 * reconnue, quelle que soit la table (le filtrage par table connue se fait dans `dump_parser.ts`).
 */
export function* iterateInsertStatements(sql: string): Generator<InsertStatement> {
  for (const stmt of iterateStatements(sql)) {
    const trimmed = stmt.trimStart()
    if (!/^INSERT\b/i.test(trimmed)) continue
    const parsed = parseInsertStatement(stmt)
    if (parsed) yield parsed
  }
}
