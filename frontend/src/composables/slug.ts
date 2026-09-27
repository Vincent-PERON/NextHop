/** Nom de fichier lisible et sûr (minuscules, sans accents, espaces -> tirets). */
export function slugifyFilename(s: string): string {
  const cleaned = s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || 'sans-nom'
}
