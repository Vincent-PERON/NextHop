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

/**
 * Dimensions (px) lues dans l'en-tête du fichier, sans décoder l'image : PNG, JPEG et WebP (lossy, lossless, étendu).
 * Renvoie null si l'en-tête est tronqué ou incohérent (le fichier est alors refusé par l'appelant).
 */
export function imageSize(data: Buffer): { width: number; height: number } | null {
  const mime = sniffImageMime(data)
  try {
    if (mime === 'image/png') {
      if (data.length < 24 || data.toString('ascii', 12, 16) !== 'IHDR') return null
      return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
    }
    if (mime === 'image/jpeg') {
      let p = 2
      while (p + 9 < data.length) {
        if (data[p] !== 0xff) return null
        const marker = data[p + 1]
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          p += 2
          continue
        }
        const len = data.readUInt16BE(p + 2)
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
        if (isSof) return { height: data.readUInt16BE(p + 5), width: data.readUInt16BE(p + 7) }
        p += 2 + len
      }
      return null
    }
    if (mime === 'image/webp') {
      const kind = data.toString('ascii', 12, 16)
      if (kind === 'VP8X' && data.length >= 30) return { width: 1 + data.readUIntLE(24, 3), height: 1 + data.readUIntLE(27, 3) }
      if (kind === 'VP8 ' && data.length >= 30) return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff }
      if (kind === 'VP8L' && data.length >= 25 && data[20] === 0x2f) {
        const b = data.readUInt32LE(21)
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }
      }
    }
  } catch {
    return null
  }
  return null
}
