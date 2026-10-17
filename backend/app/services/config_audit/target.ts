import dns from 'node:dns/promises'
import net from 'node:net'

export type CollectErrorCode = 'target' | 'connect' | 'timeout' | 'auth' | 'hostkey' | 'hostkey_unpinned' | 'protocol' | 'too_large' | 'http' | 'incomplete' | 'unexpected'

/** Erreur de collecte : `message` est affichable à l'administrateur (générique) ; `detail` ne va que dans les journaux du serveur. */
export class CollectError extends Error {
  constructor(
    readonly code: CollectErrorCode,
    message: string,
    readonly detail?: string
  ) {
    super(message)
  }
}

/** Nom d'hôte ou adresse IPv4 (pas de schéma, de chemin, de port ni d'identifiants : la cible est saisie séparément). */
export const HOST = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/

const v4Octets = (ip: string) => ip.split('.').map(Number)

/**
 * Adresses qu'on ne contacte JAMAIS, même saisies par un super-utilisateur : boucle locale (l'application elle-même), « non spécifiée »,
 * lien local (dont le service de métadonnées des clouds, 169.254.169.254), multidiffusion et réservées. Les réseaux privés restent
 * permis : ce sont justement ceux des équipements à superviser.
 */
export function isForbiddenAddress(address: string): boolean {
  const kind = net.isIP(address)
  if (kind === 4) {
    const [a, b] = v4Octets(address)
    return a === 0 || a === 127 || (a === 169 && b === 254) || a >= 224
  }
  if (kind === 6) {
    const lower = address.toLowerCase()
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower)
    if (mapped) return isForbiddenAddress(mapped[1])
    return lower === '::' || lower === '::1' || /^fe[89ab]/.test(lower) || lower.startsWith('ff')
  }
  return true
}

/** Valide le nom saisi et renvoie l'adresse IP à contacter (résolue une seule fois : on se connecte à l'adresse, pas au nom). */
export async function resolveTarget(host: string): Promise<string> {
  if (!HOST.test(host)) throw new CollectError('target', "Adresse de l'équipement invalide.")
  let addresses: string[]
  if (net.isIP(host)) addresses = [host]
  else {
    try {
      addresses = (await dns.lookup(host, { all: true })).map((a) => a.address)
    } catch {
      throw new CollectError('target', "Le nom de l'équipement ne se résout pas.")
    }
  }
  if (!addresses.length || addresses.some(isForbiddenAddress)) throw new CollectError('target', "Cette adresse ne peut pas être contactée (boucle locale, lien local, multidiffusion ou réservée).")
  return addresses[0]
}
