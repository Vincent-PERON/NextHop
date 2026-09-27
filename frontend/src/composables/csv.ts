/** Une cellule CSV : guillemets si nécessaire, et neutralisation des formules (=, +, -, @) pour les tableurs (injection CSV). */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[;"\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export interface CsvSection {
  title: string
  headers: string[]
  rows: unknown[][]
}

/** Sections empilées (titre, en-têtes, lignes), séparées par une ligne vide ; « ; » comme séparateur (Excel en français). */
export function toCsv(sections: CsvSection[]): string {
  const lines: string[] = []
  for (const s of sections) {
    if (lines.length) lines.push('')
    lines.push(csvCell(s.title))
    lines.push(s.headers.map(csvCell).join(';'))
    for (const r of s.rows) lines.push(r.map(csvCell).join(';'))
  }
  return lines.join('\r\n') + '\r\n'
}

/** Télécharge un texte CSV (UTF-8 avec BOM : accents corrects dans Excel). */
export function downloadCsv(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob(['﻿', content], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
