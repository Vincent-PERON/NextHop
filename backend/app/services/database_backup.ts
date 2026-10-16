import { spawn } from 'node:child_process'
import { createGzip } from 'node:zlib'
import type { Readable } from 'node:stream'
import env from '#start/env'
import logger from '@adonisjs/core/services/logger'

/**
 * Sauvegarde logique de la base (SQL compressé, puis chiffré par backup_crypto.ts avant envoi), produite à la demande d'un super-utilisateur avant une mise à jour.
 * Le dump est diffusé directement vers le navigateur : rien n'est écrit sur le disque du conteneur (système de fichiers en
 * lecture seule) et la mémoire reste bornée. Même format que backup.sh (--databases), donc restaurable de la même façon.
 *
 * Aucune entrée utilisateur n'intervient dans la commande : hôte, port, compte et base viennent de la configuration, le mot
 * de passe passe par l'environnement du processus (jamais en argument, donc invisible dans la liste des processus).
 */
export class BackupUnavailableError extends Error {}

const SAFE_DB_NAME = /^[A-Za-z0-9_$][A-Za-z0-9_$-]*$/

export function backupFilename(now = new Date()): string {
  const iso = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  return `nexthop-sauvegarde-${iso}.sql.gz.enc`
}

/** Démarre le dump ; résout avec le flux gzip dès que l'outil est lancé, rejette s'il est introuvable. */
export function startBackup(): Promise<Readable> {
  const database = env.get('DB_DATABASE')
  if (!SAFE_DB_NAME.test(database)) throw new BackupUnavailableError('Nom de base non pris en charge pour la sauvegarde.')

  const bin = env.get('MARIADB_DUMP_BIN', 'mariadb-dump')
  const args = [
    '--host', env.get('DB_HOST'),
    '--port', String(env.get('DB_PORT')),
    '--user', env.get('DB_USER'),
    '--single-transaction',
    '--quick',
    '--skip-ssl', // trafic interne au réseau Docker isolé, comme la connexion de l'API elle-même
    '--default-character-set=utf8mb4',
    '--databases', database,
  ]
  const childEnv: NodeJS.ProcessEnv = { PATH: process.env.PATH }
  const password = env.get('DB_PASSWORD')
  if (password) childEnv.MYSQL_PWD = password

  return new Promise<Readable>((resolve, reject) => {
    const child = spawn(bin, args, { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], shell: false })
    const gzip = createGzip()
    let stderr = ''
    child.stderr.on('data', (c: Buffer) => {
      if (stderr.length < 2000) stderr += c.toString('utf8')
    })
    child.once('error', (e) => {
      logger.error({ err: e }, 'sauvegarde : outil de dump introuvable ou non exécutable')
      reject(new BackupUnavailableError('Outil de sauvegarde indisponible sur ce serveur.'))
    })
    child.once('spawn', () => {
      // Pas de pipe() : le flux ne doit être refermé qu'APRÈS connaissance du code de sortie. Un dump interrompu ne doit jamais
      // passer pour une sauvegarde valide : on coupe la réponse (échec visible du téléchargement) au lieu de la terminer proprement.
      child.stdout.on('data', (chunk: Buffer) => {
        if (!gzip.write(chunk)) {
          child.stdout.pause()
          gzip.once('drain', () => child.stdout.resume())
        }
      })
      child.once('close', (code) => {
        if (code === 0) return void gzip.end()
        logger.error({ code, stderr: stderr.slice(0, 500) }, 'sauvegarde : le dump a échoué')
        gzip.destroy(new Error('dump échoué'))
      })
      // Téléchargement abandonné ou chaîne interrompue : inutile de continuer à dumper la base.
      gzip.once('close', () => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
      })
      resolve(gzip)
    })
  })
}
