import { randomUUID } from 'node:crypto'
import InstanceIdentity from '#models/instance_identity'

/**
 * Identifiant de cette installation : un UUID aléatoire créé au premier besoin et conservé en base.
 * Une licence émise pour cet identifiant ne fonctionne pas sur une autre installation (nouvelle base
 * = nouvel identifiant). Perdre la base fait perdre l'identifiant : la licence est alors à réémettre.
 *
 * Limite assumée : quelqu'un qui contrôle la base peut modifier cette ligne. La liaison empêche le
 * partage ordinaire d'un fichier .lic, pas un contournement délibéré (voir README, « Points de sécurité »).
 */
export async function getInstanceId(): Promise<string> {
  const existing = await InstanceIdentity.find(1)
  if (existing) return existing.uuid
  try {
    return (await InstanceIdentity.create({ id: 1, uuid: randomUUID() })).uuid
  } catch {
    // deux requêtes simultanées au tout premier démarrage : l'autre a créé la ligne entre-temps
    return (await InstanceIdentity.findOrFail(1)).uuid
  }
}
