import ssh2, { type ConnectConfig } from 'ssh2'
import { CollectError } from '#services/config_audit/target'

// ssh2 est un module CommonJS : on passe par l'export par défaut (les exports nommés ne sont pas tous détectés par Node).
const { Client } = ssh2

/**
 * Lecture d'une configuration par SSH (session interactive, comme un opérateur) :
 *  - l'empreinte du serveur est VÉRIFIÉE avant toute authentification : si elle n'est pas celle qu'un administrateur a approuvée,
 *    la connexion est coupée avant l'envoi du moindre identifiant ;
 *  - les commandes sont fixes (définies par le pilote), jamais construites à partir d'une saisie ;
 *  - délais et taille de sortie bornés ; aucun identifiant n'est journalisé.
 */
export interface SshTarget {
  /** Adresse IP déjà résolue et contrôlée (voir target.ts). */
  address: string
  port: number
  username: string
  password?: string
  privateKey?: string
  /** Empreinte approuvée (« SHA256:… ») ; null = pas encore approuvée (seul l'examen de l'empreinte est alors possible). */
  pinned: string | null
  /** Algorithmes anciens (CBC, SHA-1, ssh-rsa) pour des équipements anciens : à n'activer que si nécessaire. */
  legacy: boolean
}

export interface SshOptions {
  timeoutMs?: number
  maxBytes?: number
}

export const fingerprintLabel = (hexSha256: string) => `SHA256:${Buffer.from(hexSha256, 'hex').toString('base64').replace(/=+$/, '')}`

const LEGACY = {
  kex: { append: ['diffie-hellman-group14-sha1', 'diffie-hellman-group1-sha1'] },
  cipher: { append: ['aes128-cbc', 'aes192-cbc', 'aes256-cbc', '3des-cbc'] },
  serverHostKey: { append: ['ssh-rsa', 'ssh-dss'] },
  hmac: { append: ['hmac-sha1'] },
} as unknown as ConnectConfig['algorithms']

/** ssh2 appelle le vérificateur avec l'empreinte hexadécimale quand « hostHash » est fixé (ses types ne l'expriment pas bien). */
type Verifier = (hash: string, cb: (valid: boolean) => void) => void
const verifier = (fn: Verifier) => fn as unknown as ConnectConfig['hostVerifier']

const configOf = (t: SshTarget, hostVerifier: ConnectConfig['hostVerifier']): ConnectConfig => ({
  host: t.address,
  port: t.port,
  username: t.username,
  password: t.password,
  privateKey: t.privateKey,
  readyTimeout: 15_000,
  hostHash: 'sha256',
  hostVerifier,
  tryKeyboard: !!t.password,
  algorithms: t.legacy ? LEGACY : undefined,
})

function classify(e: unknown, mismatch: boolean): CollectError {
  const err = e as { message?: string; code?: string; level?: string }
  const msg = String(err?.message ?? e)
  if (mismatch) return new CollectError('hostkey', "L'empreinte du serveur SSH a changé : vérifiez l'équipement avant de l'approuver à nouveau.")
  if (err?.level === 'client-authentication' || /All configured authentication methods failed/i.test(msg)) return new CollectError('auth', 'Authentification refusée.', msg)
  if (/timed out|timeout/i.test(msg)) return new CollectError('timeout', "Délai dépassé : l'équipement ne répond pas.", msg)
  if (/ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|ECONNRESET|EPIPE/i.test(msg + (err?.code ?? ''))) return new CollectError('connect', 'Connexion impossible (équipement injoignable ou port fermé).', msg)
  return new CollectError('connect', 'Connexion SSH impossible.', msg)
}

/** Lit l'empreinte du serveur SANS s'authentifier (aucun identifiant n'est envoyé). */
export function probeSshHostKey(target: Pick<SshTarget, 'address' | 'port' | 'legacy'>): Promise<string> {
  return new Promise((resolve, reject) => {
    let seen: string | null = null
    const client = new Client()
    client.on('error', (e) => (seen ? resolve(seen) : reject(classify(e, false))))
    client.on('ready', () => {
      client.end()
      seen ? resolve(seen) : reject(new CollectError('protocol', 'Empreinte introuvable.'))
    })
    client.connect(
      configOf(
        { ...target, username: 'nexthop-probe', pinned: null },
        verifier((hash, cb) => {
          seen = fingerprintLabel(hash)
          cb(false) // on ne va pas plus loin : pas d'authentification tant que l'empreinte n'est pas approuvée
        })
      )
    )
  })
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][A-Za-z0-9]|\x1b[=>]/g
const PAGER = /(?:--\s*more\s*--|-{2,}\s*more\s*-{2,}|\(q\)\s*quit|press any key to continue|--\(more(?:\s+\d+%)?\)--)\s*$/i
const REFUSED = /% ?invalid input|invalid input detected|unknown command|command not found|unrecognized command|incorrect usage|% ?incomplete command/i

const clean = (s: string) => s.replace(ANSI, '').replace(/[ ]*\x08+[ ]*\x08*/g, '').replace(/\r/g, '')

/** Se connecte, exécute `prelude` puis `command` et renvoie la sortie de `command`. */
export function runSsh(target: SshTarget, prelude: string[], command: string, options: SshOptions = {}): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 120_000
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024
  if (!target.pinned) return Promise.reject(new CollectError('hostkey_unpinned', "Empreinte du serveur non approuvée : lancez « Tester la connexion » puis approuvez-la."))

  return new Promise((resolve, reject) => {
    let mismatch = false
    let settled = false
    const client = new Client()
    const finish = (err: CollectError | null, out?: string) => {
      if (settled) return
      settled = true
      clearTimeout(overall)
      client.end()
      err ? reject(err) : resolve(out!)
    }
    const overall = setTimeout(() => finish(new CollectError('timeout', 'Délai dépassé pendant la lecture de la configuration.')), timeoutMs)

    client.on('error', (e) => finish(classify(e, mismatch)))
    client.on('keyboard-interactive', (_n, _i, _l, prompts, done) => done(prompts.map(() => target.password ?? '')))
    client.on('ready', () => {
      client.shell({ term: 'vt100', cols: 200, rows: 0 }, (err, stream) => {
        if (err) return finish(new CollectError('protocol', 'Session interactive refusée par l’équipement.', String(err)))
        let buf = ''
        let lastData = Date.now()
        let total = 0
        stream.on('data', (d: Buffer) => {
          total += d.length
          if (total > maxBytes) return finish(new CollectError('too_large', 'Configuration trop volumineuse.'))
          buf += d.toString('utf8')
          lastData = Date.now()
        })
        stream.on('close', () => finish(new CollectError('protocol', "La session s'est fermée avant la fin de la lecture.")))

        /** Attend que `done(buffer nettoyé)` soit vrai après un moment sans nouvelles données ; répond aux pages « More ». */
        const wait = (done: (text: string) => boolean, idleMs: number, limitMs: number) =>
          new Promise<void>((ok, ko) => {
            const started = Date.now()
            const tick = setInterval(() => {
              if (settled) return clearInterval(tick)
              const text = clean(buf)
              if (PAGER.test(text)) {
                buf = buf.replace(PAGER, '')
                stream.write(' ')
                lastData = Date.now()
                return
              }
              if (Date.now() - lastData >= idleMs && done(text)) {
                clearInterval(tick)
                return ok()
              }
              if (Date.now() - started > limitMs) {
                clearInterval(tick)
                ko(new CollectError('timeout', "L'équipement n'a pas répondu à temps."))
              }
            }, 40)
          })

        ;(async () => {
          await wait(() => true, 1000, 15_000) // bannière et invite initiale
          buf = ''
          stream.write('\r')
          await wait((t) => t.length > 0, 600, 15_000)
          const prompt = clean(buf).split('\n').pop() ?? ''
          if (!prompt.trim() || prompt.length > 120) throw new CollectError('protocol', "Invite de commande introuvable sur l'équipement.")
          for (const cmd of [...prelude, command]) {
            buf = ''
            stream.write(`${cmd}\r`)
            await wait((t) => t.endsWith(prompt), 250, cmd === command ? Math.max(30_000, timeoutMs - 30_000) : 15_000)
          }
          let out = clean(buf)
          out = out.endsWith(prompt) ? out.slice(0, -prompt.length) : out
          const rows = out.split('\n')
          if (rows[0]?.trim() === command) rows.shift()
          const text = rows.join('\n').trim()
          if (REFUSED.test(text.split('\n').slice(0, 6).join('\n'))) throw new CollectError('protocol', "L'équipement a refusé la commande (droits insuffisants ou syntaxe différente).")
          finish(null, text)
        })().catch((e) => finish(e instanceof CollectError ? e : new CollectError('unexpected', 'Lecture de la configuration impossible.', String(e))))
      })
    })
    client.connect(
      configOf(
        target,
        verifier((hash, cb) => {
          const ok = fingerprintLabel(hash) === target.pinned
          mismatch = !ok
          cb(ok)
        })
      )
    )
  })
}
