import nodemailer from 'nodemailer'
import encryption from '@adonisjs/core/services/encryption'
import logger from '@adonisjs/core/services/logger'
import SmtpSetting from '#models/smtp_setting'

export class MailError extends Error {}

/** Traduit une erreur nodemailer en message utilisateur ; le détail reste dans les journaux serveur. */
function explain(e: unknown): string {
  const err = e as { code?: string; message?: string }
  // nodemailer enveloppe les erreurs réseau (code ESOCKET) : le code système figure dans le message
  const sys = /E(CONNREFUSED|TIMEDOUT|NOTFOUND|HOSTUNREACH|NETUNREACH)/.exec(String(err?.message ?? ''))?.[0]
  const code = sys ?? String(err?.code ?? '')
  if (['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)) return 'Connexion refusée par le serveur SMTP (hôte ou port incorrect ?).'
  if (['ETIMEDOUT', 'ESOCKET', 'ECONNECTION', 'ETIMEOUT'].includes(code)) return 'Le serveur SMTP ne répond pas (délai dépassé ou chiffrement incompatible avec le port).'
  if (['ENOTFOUND', 'EDNS'].includes(code)) return 'Serveur SMTP introuvable (résolution DNS impossible).'
  if (code === 'EAUTH') return 'Authentification refusée : identifiant ou mot de passe incorrect.'
  if (/CERT|TLS|SSL/i.test(code)) return 'Certificat TLS du serveur invalide ou non reconnu.'
  return "L'envoi a échoué (détails dans les journaux du serveur)."
}

function transportFor(s: SmtpSetting) {
  const password = s.passwordEnc ? encryption.decrypt<string>(s.passwordEnc) : null
  return nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.security === 'tls', // TLS implicite (ex. port 465)
    requireTLS: s.security === 'starttls', // STARTTLS obligatoire : pas de repli en clair
    ignoreTLS: s.security === 'none',
    auth: s.username && password ? { user: s.username, pass: password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' }, // vérification du certificat : jamais désactivée
  })
}

export async function sendMail(
  s: SmtpSetting,
  msg: { to: string | string[]; subject: string; text: string; attachments?: { filename: string; content: Buffer }[] }
) {
  try {
    await transportFor(s).sendMail({
      from: s.fromName ? { name: s.fromName, address: s.fromEmail } : s.fromEmail,
      to: Array.isArray(msg.to) ? msg.to.join(', ') : msg.to,
      subject: msg.subject,
      text: msg.text,
      attachments: msg.attachments,
    })
  } catch (e) {
    logger.error({ err: e, host: s.host, port: s.port }, 'smtp send failed')
    throw new MailError(explain(e))
  }
}
