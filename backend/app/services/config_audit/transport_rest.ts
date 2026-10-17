import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import { CollectError } from '#services/config_audit/target'

/**
 * Lecture par API REST en HTTPS (FortiGate). Le certificat d'un équipement est souvent auto-signé : plutôt que de désactiver la
 * vérification, on ÉPINGLE l'empreinte du certificat approuvée par un administrateur. Le jeton n'est envoyé qu'après vérification
 * de cette empreinte (la connexion TLS est coupée avant toute requête si elle diffère).
 */
export interface RestTarget {
  address: string
  /** Nom saisi (pour l'en-tête Host et le SNI). */
  host: string
  port: number
  token: string
  pinned: string | null
}

const fp = (fingerprint256: string) => `SHA256:${Buffer.from(fingerprint256.replace(/:/g, ''), 'hex').toString('base64').replace(/=+$/, '')}`

/** Lit l'empreinte du certificat SANS envoyer de requête ni de jeton. */
export function probeTlsFingerprint(address: string, port: number, servername?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: address, port, servername, rejectUnauthorized: false, timeout: 10_000 }, () => {
      const cert = socket.getPeerCertificate()
      socket.destroy()
      cert?.fingerprint256 ? resolve(fp(cert.fingerprint256)) : reject(new CollectError('protocol', 'Certificat introuvable.'))
    })
    socket.on('timeout', () => {
      socket.destroy()
      reject(new CollectError('timeout', "Délai dépassé : l'équipement ne répond pas."))
    })
    socket.on('error', (e) => reject(new CollectError('connect', 'Connexion impossible (équipement injoignable ou port fermé).', String(e))))
  })
}

export interface RestResponse {
  status: number
  body: unknown
}

/**
 * GET d'un chemin fixe de l'API ; redirections non suivies, taille et délai bornés.
 *
 * L'épinglage est fait ICI, avant d'envoyer quoi que ce soit : avec un certificat auto-signé, Node n'appelle pas `checkServerIdentity`
 * (la chaîne est déjà jugée invalide), donc on ouvre nous-mêmes la connexion TLS, on compare l'empreinte du certificat, et seulement
 * si elle est celle approuvée on y fait passer la requête HTTP (donc le jeton).
 */
export function restGet(target: RestTarget, path: string, options: { timeoutMs?: number; maxBytes?: number } = {}): Promise<RestResponse> {
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024
  const timeoutMs = options.timeoutMs ?? 20_000
  if (!target.pinned) return Promise.reject(new CollectError('hostkey_unpinned', "Empreinte du certificat non approuvée : lancez « Tester la connexion » puis approuvez-la."))

  return new Promise((resolve, reject) => {
    const failWith = (e: unknown) => {
      if (e instanceof CollectError) return reject(e)
      const msg = String((e as Error)?.message ?? e)
      reject(/timeout|timed out/i.test(msg) ? new CollectError('timeout', "Délai dépassé : l'équipement ne répond pas.", msg) : new CollectError('connect', 'Connexion impossible (équipement injoignable ou port fermé).', msg))
    }
    const socket = tls.connect({ host: target.address, port: target.port, servername: net.isIP(target.host) ? undefined : target.host, rejectUnauthorized: false, timeout: timeoutMs })
    socket.once('error', failWith)
    socket.once('timeout', () => {
      socket.destroy()
      failWith(new Error('timeout'))
    })
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate()
      if (!cert?.fingerprint256 || fp(cert.fingerprint256) !== target.pinned) {
        socket.destroy()
        return reject(new CollectError('hostkey', "L'empreinte du certificat a changé : vérifiez l'équipement avant de l'approuver à nouveau."))
      }
      // Agent dédié qui ne fournit QUE la connexion déjà vérifiée (sinon Node en rouvrirait une autre, non contrôlée).
      const agent = Object.assign(new https.Agent({ keepAlive: false }), { createConnection: () => socket })
      const req = https.request(
        { agent, host: target.host, path, method: 'GET', headers: { Host: target.host, Authorization: `Bearer ${target.token}`, Accept: 'application/json' } },
        (res) => {
          const chunks: Buffer[] = []
          let size = 0
          res.on('data', (d: Buffer) => {
            size += d.length
            if (size > maxBytes) {
              req.destroy()
              socket.destroy()
              return reject(new CollectError('too_large', 'Réponse trop volumineuse.'))
            }
            chunks.push(d)
          })
          res.on('end', () => {
            socket.destroy()
            let body: unknown = null
            try {
              body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
            } catch {
              /* corps non JSON : géré par l'appelant selon le statut */
            }
            resolve({ status: res.statusCode ?? 0, body })
          })
        }
      )
      req.on('error', failWith)
      req.end()
    })
  })
}
