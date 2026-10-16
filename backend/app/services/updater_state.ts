import { closeSync, existsSync, fchmodSync, fsyncSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import env from '#start/env'
import { REQUEST_PROTOCOL, type ApplyRequest } from '#services/update_request'

/**
 * Échanges avec l'AGENT de mise à jour, par fichiers dans un dossier partagé (UPDATER_DIR, monté dans le conteneur) :
 *   agent.json    écrit par l'agent toutes les ~30 s : « je suis là » (sert uniquement à proposer ou non le bouton) ;
 *   request.json  déposé par l'application : la demande (voir update_request.ts), consommée et supprimée par l'agent ;
 *   status.json   écrit par l'agent : phase en cours / résultat.
 * L'application n'a aucun accès à Docker. Tout ce qui est lu ici est traité comme non fiable : champs filtrés, longueurs bornées.
 */
export const PHASES = ['queued', 'verifying', 'backup', 'pull', 'restart', 'health', 'done', 'failed', 'rolled_back'] as const
export type Phase = (typeof PHASES)[number]
const FINAL: Phase[] = ['done', 'failed', 'rolled_back']
const HEARTBEAT_MAX_AGE_SECONDS = 120
const MAX_FILE_BYTES = 16 * 1024

export interface UpdaterProgress {
  id: string
  from: string | null
  target: string
  phase: Phase
  /** Texte court, rédigé par l'agent pour l'administrateur ; les détails techniques restent dans le journal de l'agent. */
  message: string
  started_at: string | null
  updated_at: string | null
  /** Nom (sans chemin) de la sauvegarde faite avant la mise à jour. */
  backup_file: string | null
  /** Après un échec : retour arrière automatique effectué, ou restauration manuelle nécessaire. */
  rollback: 'automatic' | 'manual' | 'none' | null
  final: boolean
}

export interface UpdaterSummary {
  /** Agent installé et en vie : la mise à jour automatique peut être proposée. */
  available: boolean
  /** Une demande est en attente ou en cours : on n'en accepte pas d'autre. */
  busy: boolean
  progress: UpdaterProgress | null
}

export const updaterDir = (): string | null => env.get('UPDATER_DIR')?.trim() || null

function readSmallJson(file: string): Record<string, unknown> | null {
  try {
    if (statSync(file).size > MAX_FILE_BYTES) return null
    const v = JSON.parse(readFileSync(file, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null)
const iso = (v: unknown): string | null => {
  const s = str(v, 40)
  return s && DateTime.fromISO(s).isValid ? s : null
}

export function readProgress(dir: string): UpdaterProgress | null {
  const s = readSmallJson(join(dir, 'status.json'))
  if (!s) return null
  const phase = (PHASES as readonly string[]).includes(s.phase as string) ? (s.phase as Phase) : null
  const id = str(s.id, 64)
  const target = str(s.target, 20)
  if (!phase || !id || !target || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(target)) return null
  const backup = str(s.backup_file, 120)
  const rollback = s.rollback === 'automatic' || s.rollback === 'manual' || s.rollback === 'none' ? s.rollback : null
  return {
    id,
    from: str(s.from, 20),
    target,
    phase,
    message: str(s.message, 300) ?? '',
    started_at: iso(s.started_at),
    updated_at: iso(s.updated_at),
    backup_file: backup && /^[A-Za-z0-9._-]+$/.test(backup) ? backup : null,
    rollback,
    final: FINAL.includes(phase),
  }
}

export function summary(now: DateTime = DateTime.now()): UpdaterSummary {
  const dir = updaterDir()
  if (!dir) return { available: false, busy: false, progress: null }
  const hb = readSmallJson(join(dir, 'agent.json'))
  const at = hb && typeof hb.at === 'string' ? DateTime.fromISO(hb.at) : null
  const alive = !!hb && hb.protocol === REQUEST_PROTOCOL && !!at?.isValid && now.diff(at, 'seconds').seconds <= HEARTBEAT_MAX_AGE_SECONDS
  const progress = readProgress(dir)
  const busy = existsSync(join(dir, 'request.json')) || (!!progress && !progress.final)
  return { available: alive, busy, progress }
}

export class UpdaterBusyError extends Error {}

/** Dépose la demande de façon atomique (écriture complète puis renommage) : l'agent ne lit jamais un fichier à moitié écrit. */
export function writeRequest(request: ApplyRequest): void {
  const dir = updaterDir()
  if (!dir) throw new Error('UPDATER_DIR non défini')
  const final = join(dir, 'request.json')
  if (existsSync(final)) throw new UpdaterBusyError()
  const tmp = join(dir, `.request.${process.pid}.tmp`)
  // 0664 : l'agent (autre utilisateur du serveur) doit pouvoir la lire ; l'accès est borné par les droits du dossier (installation).
  const fd = openSync(tmp, 'wx', 0o664)
  try {
    fchmodSync(fd, 0o664) // indépendant de l'umask du processus
    writeSync(fd, JSON.stringify(request))
    fsyncSync(fd)
  } catch (e) {
    closeSync(fd)
    try {
      unlinkSync(tmp)
    } catch {
      /* déjà absent */
    }
    throw e
  }
  closeSync(fd)
  renameSync(tmp, final)
}
