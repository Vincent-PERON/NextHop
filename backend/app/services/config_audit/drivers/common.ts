import { emptyModel, sortedUnique, type ConfigModel } from '#services/config_audit/model'
import { safeBlock } from '#services/config_audit/redact'

/** Lignes d'une sortie de commande, sans retours chariot ni espaces de fin. */
export const lines = (text: string) => text.split(/\r\n|\r|\n/).map((l) => l.replace(/\s+$/, ''))

export interface Block {
  header: string
  body: string[]
}

/**
 * Blocs « à indentation » (IOS, Comware) : une ligne non indentée ouvre un bloc, les lignes indentées qui suivent en font partie.
 * Les lignes « ! » / « # » (séparateurs) ferment le bloc.
 */
export function indentedBlocks(all: string[]): Block[] {
  const out: Block[] = []
  let cur: Block | null = null
  for (const l of all) {
    if (!l.trim() || /^\s*[!#]/.test(l)) {
      cur = null
      continue
    }
    if (/^\s/.test(l)) cur?.body.push(l)
    else {
      cur = { header: l.trim(), body: [] }
      out.push(cur)
    }
  }
  return out
}

/** Blocs terminés par « exit » (VOSS, EdgeSwitch, ProCurve) : l'en-tête est une ligne qui ouvre un contexte (« interface … », « vlan 120 »). */
export function exitBlocks(all: string[], isHeader: (line: string) => boolean): Block[] {
  const out: Block[] = []
  let cur: Block | null = null
  for (const raw of all) {
    const l = raw.trim()
    if (!l || l.startsWith('!') || l.startsWith('#') || l.startsWith(';')) continue
    if (l === 'exit') {
      cur = null
      continue
    }
    if (isHeader(l) && (!cur || !/^\s/.test(raw))) {
      cur = { header: l, body: [] }
      out.push(cur)
    } else cur?.body.push(l)
  }
  return out
}

export const blockText = (b: Block) => safeBlock([b.header, ...b.body.map((l) => (l.startsWith(' ') ? l : ` ${l}`))].join('\n'))

/**
 * Développe une liste de ports (« 1-4,A1,Trk1 », « 1/1-1/4 », « 1:1-1:10 », « 1:1-10 ») en ports isolés. Un élément qui ne suit
 * aucune forme connue est conservé tel quel plutôt que perdu.
 */
export function expandPorts(spec: string): string[] {
  const out: string[] = []
  for (const token of spec.split(/[\s,]+/).filter(Boolean)) {
    const range = /^(.*?)(\d+)-(.*?)(\d+)$/.exec(token)
    if (!range) {
      out.push(token)
      continue
    }
    const [, p1, n1, p2, n2] = range
    const a = Number(n1)
    const b = Number(n2)
    if ((p2 === '' || p2 === p1) && a <= b && b - a <= 512) for (let i = a; i <= b; i++) out.push(`${p1}${i}`)
    else out.push(token)
  }
  return sortedUnique(out)
}

/** Construit un modèle à partir de listes (évite de répéter l'initialisation dans chaque pilote). */
export function newModel(): ConfigModel {
  return emptyModel()
}
