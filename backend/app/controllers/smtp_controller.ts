import type { HttpContext } from '@adonisjs/core/http'
import encryption from '@adonisjs/core/services/encryption'
import SmtpSetting from '#models/smtp_setting'
import { smtpValidator, smtpTestValidator } from '#validators/smtp'
import { MailError, sendMail } from '#services/mail_service'
import { unprocessable } from '#exceptions/unprocessable'
import { audit } from '#services/audit'

const present = (s: SmtpSetting | null) =>
  s
    ? { ...s.serialize(), has_password: !!s.passwordEnc, configured: true }
    : { configured: false, enabled: false, host: '', port: 587, security: 'starttls', username: null, has_password: false, from_email: '', from_name: null }

export default class SmtpController {
  async show() {
    return present(await SmtpSetting.find(1))
  }

  async update(ctx: HttpContext) {
    const payload = await ctx.request.validateUsing(smtpValidator)
    const existing = await SmtpSetting.find(1)

    // Authentifier sans chiffrement enverrait les identifiants en clair sur le réseau.
    const willAuth = !!payload.username
    if (payload.security === 'none' && willAuth) {
      return unprocessable("L'authentification SMTP sans chiffrement (TLS ou STARTTLS) est refusée : les identifiants circuleraient en clair.")
    }

    const { password, ...rest } = payload
    const values: Record<string, unknown> = { ...rest, id: 1, username: rest.username || null, fromName: rest.fromName || null }
    let credentialsUpdated = false
    if (password !== undefined) {
      values.passwordEnc = password ? encryption.encrypt(password) : null
      credentialsUpdated = true
    }
    if (!rest.username) values.passwordEnc = null // pas d'identifiant : on ne garde pas de mot de passe orphelin

    const before = existing ? { host: existing.host, port: existing.port, security: existing.security, username: existing.username, from_email: existing.fromEmail, enabled: existing.enabled } : null
    const row = existing ?? new SmtpSetting()
    row.merge(values as any)
    row.id = 1
    await row.save()

    await audit(ctx, existing ? 'update' : 'create', 'smtp_settings', 1, {
      label: `${row.host}:${row.port}`,
      diff: before ? { host: [before.host, row.host], port: [before.port, row.port], security: [before.security, row.security], username: [before.username, row.username], from_email: [before.from_email, row.fromEmail], enabled: [before.enabled, row.enabled] } : undefined,
      values: before ? undefined : { host: row.host, port: row.port, security: row.security, username: row.username, from_email: row.fromEmail },
      credentials_updated: credentialsUpdated,
    })
    return present(row)
  }

  async test(ctx: HttpContext) {
    const { to } = await ctx.request.validateUsing(smtpTestValidator)
    const settings = await SmtpSetting.find(1)
    if (!settings) return unprocessable("Enregistrez d'abord la configuration SMTP.")
    try {
      await sendMail(settings, {
        to,
        subject: 'IPAM — e-mail de test',
        text: "Ceci est un e-mail de test envoyé depuis IPAM.\nSi vous le recevez, la configuration SMTP fonctionne.",
      })
    } catch (e) {
      if (e instanceof MailError) return unprocessable(e.message)
      throw e
    }
    await audit(ctx, 'update', 'smtp_settings', 1, { label: 'test', values: { test_sent_to: to } })
    return { ok: true }
  }
}
