/** Options de colonne JSON (MariaDB renvoie du texte) : sérialise à l'écriture, parse à la lecture. */
export const jsonColumn = {
  prepare: (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v)),
  consume: (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : (v ?? null)),
}
