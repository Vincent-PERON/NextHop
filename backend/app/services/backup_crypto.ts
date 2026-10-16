import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'
import { Transform } from 'node:stream'

/**
 * Chiffrement des sauvegardes de la base (AES-256-GCM, par blocs authentifiés) avec une phrase secrète choisie par
 * l'administrateur au moment du téléchargement. Le serveur ne la conserve pas : sans elle, le fichier est inexploitable
 * (et irrécupérable) — c'est voulu, la sauvegarde contient toutes les données et les hachages de mots de passe.
 *
 * Format « NXBK » version 1 (le décodeur autonome scripts/decrypt-backup.mjs, livré dans l'image, doit rester identique) :
 *   en-tête (31 octets) : "NXBK" | version(1) | log2(N)(1) | r(1) | p(1) | sel(16) | préfixe de nonce(7)
 *   puis, pour chaque bloc de 64 Kio au plus : longueur du texte en clair (uint32 BE) | texte chiffré | étiquette GCM (16)
 * Clé : scrypt(phrase normalisée NFKC, sel, N, r, p) → 32 octets. Nonce de chaque bloc (12 octets) : préfixe | compteur(uint32 BE)
 * | 1 si dernier bloc, sinon 0. L'en-tête entier est donnée associée (AAD) de chaque bloc.
 *
 * Ce que cela garantit : confidentialité ; toute modification, réorganisation, ou ajout est détecté (étiquette + compteur) ;
 * une TRONCATURE l'est aussi, grâce au bloc final marqué dans le nonce. Aucun octet n'est restitué avant d'avoir été authentifié.
 */
export const MAGIC = Buffer.from('NXBK')
const VERSION = 1
const HEADER_LEN = 31
const CHUNK = 64 * 1024
const TAG = 16
const SCRYPT = { log2N: 17, r: 8, p: 1 } // ≥ recommandation OWASP (N = 2^17, r = 8, p = 1), ~128 Mio de mémoire
// Bornes acceptées en lecture : un en-tête forgé ne doit pas pouvoir exiger une mémoire démesurée.
const LIMITS = { log2N: [14, 18], r: [1, 16], p: [1, 4] } as const
const MAXMEM = 512 * 1024 * 1024

export const MIN_PASSPHRASE_LENGTH = 12
export const MAX_PASSPHRASE_LENGTH = 256

export class BackupCryptoError extends Error {}

const nonce = (prefix: Buffer, counter: number, final: boolean) => {
  const n = Buffer.alloc(12)
  prefix.copy(n, 0)
  n.writeUInt32BE(counter, 7)
  n[11] = final ? 1 : 0
  return n
}

const deriveKey = (passphrase: string, salt: Buffer, log2N: number, r: number, p: number) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(passphrase.normalize('NFKC'), salt, 32, { N: 2 ** log2N, r, p, maxmem: MAXMEM }, (e, key) => (e ? reject(e) : resolve(key)))
  )

/** Transformation à placer entre le flux de la sauvegarde et la réponse. La dérivation de clé est asynchrone (n'occupe pas la boucle d'événements). */
export async function createEncryptor(passphrase: string): Promise<Transform> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH || passphrase.length > MAX_PASSPHRASE_LENGTH) throw new BackupCryptoError('Phrase secrète de longueur invalide.')
  const salt = randomBytes(16)
  const prefix = randomBytes(7)
  const header = Buffer.concat([MAGIC, Buffer.from([VERSION, SCRYPT.log2N, SCRYPT.r, SCRYPT.p]), salt, prefix])
  const key = await deriveKey(passphrase, salt, SCRYPT.log2N, SCRYPT.r, SCRYPT.p)

  let counter = 0
  let pending: Buffer = Buffer.alloc(0)
  let headerSent = false
  const seal = (plain: Buffer, final: boolean): Buffer => {
    if (counter > 0xffffffff) throw new BackupCryptoError('Sauvegarde trop volumineuse.')
    const cipher = createCipheriv('aes-256-gcm', key, nonce(prefix, counter++, final))
    cipher.setAAD(header)
    const body = Buffer.concat([cipher.update(plain), cipher.final()])
    const len = Buffer.alloc(4)
    len.writeUInt32BE(plain.length)
    return Buffer.concat([len, body, cipher.getAuthTag()])
  }

  return new Transform({
    transform(data: Buffer, _enc, cb) {
      try {
        if (!headerSent) {
          this.push(header)
          headerSent = true
        }
        pending = Buffer.concat([pending, data])
        // Un bloc plein n'est émis que s'il reste des données derrière lui : le dernier bloc est toujours émis par flush().
        while (pending.length > CHUNK) {
          this.push(seal(pending.subarray(0, CHUNK), false))
          pending = pending.subarray(CHUNK)
        }
        cb()
      } catch (e) {
        cb(e as Error)
      }
    },
    flush(cb) {
      try {
        if (!headerSent) this.push(header)
        this.push(seal(pending, true))
        cb()
      } catch (e) {
        cb(e as Error)
      }
    },
  })
}

const FAILURE = 'Déchiffrement impossible : phrase secrète incorrecte, fichier modifié ou incomplet.'

/** Déchiffre un flux au format NXBK. Lève BackupCryptoError ; ne produit un bloc qu'après avoir vérifié son authenticité. */
export async function* decryptChunks(source: AsyncIterable<Buffer>, passphrase: string): AsyncGenerator<Buffer> {
  const iterator = source[Symbol.asyncIterator]()
  let buf: Buffer = Buffer.alloc(0)
  let ended = false
  /** Garantit au moins n octets en mémoire si le flux en contient autant. */
  const fill = async (n: number) => {
    while (buf.length < n && !ended) {
      const { value, done } = await iterator.next()
      if (done) ended = true
      else buf = Buffer.concat([buf, value as Buffer])
    }
  }

  await fill(HEADER_LEN)
  if (buf.length < HEADER_LEN || !buf.subarray(0, 4).equals(MAGIC)) throw new BackupCryptoError("Ce fichier n'est pas une sauvegarde NextHop chiffrée.")
  const header = Buffer.from(buf.subarray(0, HEADER_LEN))
  const [version, log2N, r, p] = [header[4], header[5], header[6], header[7]]
  if (version !== VERSION) throw new BackupCryptoError('Version de sauvegarde non prise en charge.')
  if (log2N < LIMITS.log2N[0] || log2N > LIMITS.log2N[1] || r < LIMITS.r[0] || r > LIMITS.r[1] || p < LIMITS.p[0] || p > LIMITS.p[1]) {
    throw new BackupCryptoError('Paramètres de chiffrement refusés.')
  }
  const salt = header.subarray(8, 24)
  const prefix = header.subarray(24, 31)
  buf = buf.subarray(HEADER_LEN)
  const key = await deriveKey(passphrase, salt, log2N, r, p)

  let counter = 0
  for (;;) {
    await fill(4)
    if (buf.length < 4) throw new BackupCryptoError(FAILURE) // fin du flux sans bloc final : tronqué
    const len = buf.readUInt32BE(0)
    if (len > CHUNK) throw new BackupCryptoError(FAILURE)
    const total = 4 + len + TAG
    await fill(total + 1) // un octet de plus pour savoir s'il reste des données après ce bloc
    if (buf.length < total) throw new BackupCryptoError(FAILURE)
    const final = buf.length === total // plus rien derrière : ce doit être le bloc final
    let plain: Buffer
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, nonce(prefix, counter++, final))
      decipher.setAAD(header)
      decipher.setAuthTag(buf.subarray(4 + len, total))
      plain = Buffer.concat([decipher.update(buf.subarray(4, 4 + len)), decipher.final()])
    } catch {
      throw new BackupCryptoError(FAILURE)
    }
    buf = buf.subarray(total)
    yield plain
    if (final) return
  }
}
