export type SniffedImageMime = 'image/png' | 'image/jpeg' | 'image/webp'

/**
 * Détection du format à partir des premiers octets du fichier (indépendante du nom fourni par le client) :
 * si le contenu n'est pas reconnu, le bodyparser d'AdonisJS se rabat sur l'extension du nom de fichier client
 * (non fiable), d'où cette vérification maison avant tout stockage. Le type MIME renvoyé au navigateur vient
 * ensuite uniquement de cette liste blanche, jamais d'une donnée fournie par le client.
 */
export function sniffImageMime(data: Buffer): SniffedImageMime | null {
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png'
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** Photos de ronde des baies : PNG/JPEG uniquement (pdfkit n'embarque pas nativement le WEBP dans le PDF généré). */
export function sniffPhotoMime(data: Buffer): 'image/png' | 'image/jpeg' | null {
  const mime = sniffImageMime(data)
  return mime === 'image/webp' ? null : mime
}
