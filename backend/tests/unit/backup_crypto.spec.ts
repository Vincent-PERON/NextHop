import { test } from '@japa/runner'
import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { BackupCryptoError, createEncryptor, decryptChunks } from '../../app/services/backup_crypto.js'

const PASS = 'une phrase secrète de test solide'
const CHUNK = 64 * 1024

const encrypt = async (plain: Buffer, pass = PASS): Promise<Buffer> => {
  const enc = await createEncryptor(pass)
  const out: Buffer[] = []
  enc.on('data', (c: Buffer) => out.push(c))
  // plusieurs écritures de tailles irrégulières : le découpage en blocs ne doit pas dépendre de celui de la source
  let i = 0
  while (i < plain.length) {
    const n = 1 + Math.floor(Math.random() * 40_000)
    enc.write(plain.subarray(i, i + n))
    i += n
  }
  await new Promise<void>((resolve, reject) => enc.end((e?: Error) => (e ? reject(e) : resolve())))
  await new Promise((r) => setImmediate(r))
  return Buffer.concat(out)
}
const decrypt = async (data: Buffer, pass = PASS): Promise<Buffer> => {
  const out: Buffer[] = []
  for await (const c of decryptChunks(Readable.from([data]), pass)) out.push(c)
  return Buffer.concat(out)
}
const refuses = async (assert: any, data: Buffer, pass = PASS, pattern = /Déchiffrement impossible|n'est pas une sauvegarde|Paramètres|Version/) => {
  let failure: unknown = null
  try {
    await decrypt(data, pass)
  } catch (e) {
    failure = e
  }
  assert.instanceOf(failure, BackupCryptoError)
  assert.match((failure as Error).message, pattern)
}

test.group('sauvegarde chiffrée — AES-256-GCM par blocs', (group) => {
  group.each.timeout(30_000)

  test('aller-retour : vide, court, multiple exact de la taille de bloc, plusieurs blocs', async ({ assert }) => {
    for (const size of [0, 1, 1000, CHUNK - 1, CHUNK, CHUNK + 1, 2 * CHUNK, 3 * CHUNK + 777]) {
      const plain = randomBytes(size)
      assert.isTrue((await decrypt(await encrypt(plain))).equals(plain), `taille ${size}`)
    }
  })

  test('le fichier ne contient pas le texte en clair, commence par NXBK et diffère à chaque chiffrement (sel et nonce aléatoires)', async ({ assert }) => {
    const plain = Buffer.from('-- Dump completed ' + 'donnée-sensible '.repeat(5000))
    const a = await encrypt(plain)
    const b = await encrypt(plain)
    assert.equal(a.subarray(0, 4).toString(), 'NXBK')
    assert.equal(a.indexOf('donnée-sensible'), -1)
    assert.isFalse(a.equals(b))
  })

  test('mauvaise phrase secrète : refusé, rien n\'est restitué', async ({ assert }) => {
    const enc = await encrypt(randomBytes(3 * CHUNK))
    await refuses(assert, enc, 'une autre phrase secrète')
    const out: Buffer[] = []
    try {
      for await (const c of decryptChunks(Readable.from([enc]), 'une autre phrase secrète')) out.push(c)
    } catch {
      /* attendu */
    }
    assert.lengthOf(out, 0)
  })

  test('la normalisation Unicode rend la phrase équivalente quelle que soit la saisie (é composé ou décomposé)', async ({ assert }) => {
    const plain = randomBytes(100)
    const enc = await encrypt(plain, 'phrase secrète été 2026')
    assert.isTrue((await decrypt(enc, 'phrase secrète été 2026')).equals(plain))
  })

  test('toute modification est détectée : en-tête, longueur, texte chiffré, étiquette', async ({ assert }) => {
    const enc = await encrypt(randomBytes(2 * CHUNK + 5))
    const flip = (i: number) => {
      const c = Buffer.from(enc)
      c[i] ^= 0x01
      return c
    }
    for (const at of [4, 8, 20, 28, 31 + 1, 31 + 4 + 10, 31 + 4 + CHUNK + 3, enc.length - 1, enc.length - 20]) {
      await refuses(assert, flip(at))
    }
  })

  test('troncature (au milieu ou pile entre deux blocs), ajout et blocs permutés : détectés', async ({ assert }) => {
    const enc = await encrypt(randomBytes(3 * CHUNK + 10))
    const block = 4 + CHUNK + 16
    await refuses(assert, enc.subarray(0, enc.length - 7))
    await refuses(assert, enc.subarray(0, 31 + 2 * block)) // coupé à la limite d'un bloc : le « dernier » bloc n'est pas marqué final
    await refuses(assert, enc.subarray(0, 31))
    await refuses(assert, Buffer.concat([enc, Buffer.from('x')]))
    await refuses(assert, Buffer.concat([enc, enc.subarray(31, 31 + block)]))
    const swapped = Buffer.concat([enc.subarray(0, 31), enc.subarray(31 + block, 31 + 2 * block), enc.subarray(31, 31 + block), enc.subarray(31 + 2 * block)])
    await refuses(assert, swapped)
  })

  test('fichier étranger, trop court, ou en-tête forgé exigeant trop de mémoire : refusé sans calcul coûteux', async ({ assert }) => {
    await refuses(assert, Buffer.alloc(0), PASS, /n'est pas une sauvegarde/)
    await refuses(assert, Buffer.from('-- MariaDB dump\n'.repeat(10)), PASS, /n'est pas une sauvegarde/)
    const enc = await encrypt(Buffer.from('x'))
    const forged = Buffer.from(enc)
    forged[5] = 30 // log2(N) = 30 : plusieurs Gio
    const started = Date.now()
    await refuses(assert, forged, PASS, /Paramètres/)
    assert.isBelow(Date.now() - started, 1000)
    const v2 = Buffer.from(enc)
    v2[4] = 2
    await refuses(assert, v2, PASS, /Version/)
  })

  test('phrase secrète trop courte ou trop longue refusée à la création', async ({ assert }) => {
    for (const bad of ['', 'courte', 'x'.repeat(257)]) {
      let failure: unknown = null
      try {
        await createEncryptor(bad)
      } catch (e) {
        failure = e
      }
      assert.instanceOf(failure, BackupCryptoError)
    }
  })
})
