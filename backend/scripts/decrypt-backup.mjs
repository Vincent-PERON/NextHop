#!/usr/bin/env node
// Déchiffre une sauvegarde NextHop (.sql.gz.enc) SANS l'application ni Docker : Node.js 18+ suffit (aucune dépendance).
// Utile le jour où l'application ne démarre plus, c'est-à-dire précisément quand on restaure.
//
//   node backend/scripts/decrypt-backup.mjs sauvegarde.sql.gz.enc sauvegarde.sql.gz      (depuis une copie du dépôt)
//   docker compose run --rm --no-deps --entrypoint node -v "$PWD:/restore" backend \
//     scripts/decrypt-backup.mjs /restore/sauvegarde.sql.gz.enc /restore/sauvegarde.sql.gz   (depuis l'image livrée)
// Le résultat est un dump .sql.gz ordinaire, à restaurer comme une sauvegarde de backup.sh (deploiment.md, § Restauration).
//
// Format « NXBK » v1 : identique à app/services/backup_crypto.ts (référence). Les octets ne sont écrits qu'après
// vérification de leur authenticité ; le fichier de sortie n'apparaît qu'une fois TOUT le fichier vérifié (donc jamais tronqué).
import { createDecipheriv, scrypt } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const [input, output] = process.argv.slice(2)
if (!input || !output) {
  console.error('Usage : node scripts/decrypt-backup.mjs <sauvegarde.sql.gz.enc> <sortie.sql.gz>')
  process.exit(1)
}
if (!existsSync(input)) fail(`Fichier introuvable : ${input}`)
if (existsSync(output)) fail(`${output} existe déjà : on n'écrase jamais un fichier.`)

const HEADER_LEN = 31, CHUNK = 64 * 1024, TAG = 16
const FAILURE = 'Déchiffrement impossible : phrase secrète incorrecte, fichier modifié ou incomplet.'
function fail(msg) {
  console.error(msg)
  process.exit(1)
}

/** Saisie masquée de la phrase secrète (sur le terminal, jamais en argument ni dans l'historique du shell). */
function askSecret(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) return reject(new Error('Un terminal interactif est nécessaire pour saisir la phrase secrète.'))
    process.stderr.write(label)
    let value = ''
    process.stdin.setRawMode(true)
    process.stdin.resume()
    process.stdin.setEncoding('utf8')
    const onData = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') {
          process.stdin.setRawMode(false)
          process.stdin.pause()
          process.stdin.off('data', onData)
          process.stderr.write('\n')
          return resolve(value)
        }
        if (c === '\u0003') process.exit(130)
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1)
        else value += c
      }
    }
    process.stdin.on('data', onData)
  })
}

const nonce = (prefix, counter, final) => {
  const n = Buffer.alloc(12)
  prefix.copy(n, 0)
  n.writeUInt32BE(counter, 7)
  n[11] = final ? 1 : 0
  return n
}

async function* decrypt(source, passphrase) {
  const it = source[Symbol.asyncIterator]()
  let buf = Buffer.alloc(0), ended = false
  const fill = async (n) => {
    while (buf.length < n && !ended) {
      const { value, done } = await it.next()
      if (done) ended = true
      else buf = Buffer.concat([buf, value])
    }
  }
  await fill(HEADER_LEN)
  if (buf.length < HEADER_LEN || buf.subarray(0, 4).toString('latin1') !== 'NXBK') throw new Error("Ce fichier n'est pas une sauvegarde NextHop chiffrée.")
  const header = Buffer.from(buf.subarray(0, HEADER_LEN))
  const [version, log2N, r, p] = [header[4], header[5], header[6], header[7]]
  if (version !== 1) throw new Error('Version de sauvegarde non prise en charge.')
  if (log2N < 14 || log2N > 18 || r < 1 || r > 16 || p < 1 || p > 4) throw new Error('Paramètres de chiffrement refusés.')
  buf = buf.subarray(HEADER_LEN)
  const key = await new Promise((res, rej) =>
    scrypt(passphrase.normalize('NFKC'), header.subarray(8, 24), 32, { N: 2 ** log2N, r, p, maxmem: 512 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k)))
  )
  const prefix = header.subarray(24, 31)
  let counter = 0
  for (;;) {
    await fill(4)
    if (buf.length < 4) throw new Error(FAILURE)
    const len = buf.readUInt32BE(0)
    if (len > CHUNK) throw new Error(FAILURE)
    const total = 4 + len + TAG
    await fill(total + 1)
    if (buf.length < total) throw new Error(FAILURE)
    const final = buf.length === total
    let plain
    try {
      const d = createDecipheriv('aes-256-gcm', key, nonce(prefix, counter++, final))
      d.setAAD(header)
      d.setAuthTag(buf.subarray(4 + len, total))
      plain = Buffer.concat([d.update(buf.subarray(4, 4 + len)), d.final()])
    } catch {
      throw new Error(FAILURE)
    }
    buf = buf.subarray(total)
    yield plain
    if (final) return
  }
}

const partial = `${output}.partial`
try {
  const passphrase = await askSecret('Phrase secrète de la sauvegarde : ')
  await pipeline(Readable.from(decrypt(createReadStream(input), passphrase)), createWriteStream(partial, { flags: 'wx', mode: 0o600 }))
  renameSync(partial, output)
  console.log(`Sauvegarde déchiffrée et vérifiée : ${output}`)
} catch (e) {
  rmSync(partial, { force: true })
  fail(e instanceof Error ? e.message : 'Déchiffrement impossible.')
}
