import vine from '@vinejs/vine'
import { MAX_PASSPHRASE_LENGTH, MIN_PASSPHRASE_LENGTH } from '#services/backup_crypto'

// Pas de nettoyage des espaces : ils font partie de la phrase secrète.
export const backupValidator = vine.compile(
  vine.object({
    /** Mot de passe du compte (ré-authentification : la sauvegarde contient toutes les données). */
    password: vine.string().maxLength(200),
    /** Phrase secrète qui chiffre le fichier téléchargé ; jamais conservée par le serveur. */
    passphrase: vine.string().minLength(MIN_PASSPHRASE_LENGTH).maxLength(MAX_PASSPHRASE_LENGTH),
  })
)
