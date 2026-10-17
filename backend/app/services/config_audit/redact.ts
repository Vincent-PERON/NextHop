/**
 * Expurgation des secrets d'un extrait de configuration AVANT enregistrement. Les blocs conservés dans un changement
 * (configuration avant / après) ne doivent jamais contenir de mot de passe, clé, communauté SNMP ou clé privée.
 *
 * Contrairement à secret_scan.ts (qui REFUSE un texte saisi à la main), on remplace ici tout ce qui suit le mot-clé par « *** » :
 * un secret peut comporter plusieurs éléments (« secret 9 $9$abc… », « key-string 7 0822… ») et il ne faut en laisser aucun.
 */
import { findSecrets } from '#services/secret_scan'

// mot-clé sensible, suivi d'un espace ou de « : » / « = » (donc pas « password-expire »)
const KEYWORD =
  /\b(passw(?:or)?d|passphrase|psk(?:secret)?|pre-shared-key|secret|private-key|api[-_ ]?key|apikey|auth-key|authentication-key|authentication\s+(?:text|simple|md5)|md5-key|message-digest-key|key-string|token|md5|community)(?=\s|[:=])/i
const URL_CREDENTIALS = /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi
const PEM = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g
const PLACEHOLDER = /^(?:\*+|x{3,}|<[^>]*>|\[[^\]]*\]|\{[^}]*\})$/i

/** Position à partir de laquelle masquer la ligne, ou null s'il n'y a rien à masquer. */
function maskFrom(line: string): number | null {
  const m = KEYWORD.exec(line)
  if (!m) return null
  // « community » est ambigu (communauté BGP, non secrète) : on ne le traite que sur une ligne SNMP
  if (m[1].toLowerCase() === 'community' && !/\bsnmp\b/i.test(line)) return null
  const afterKeyword = m.index + m[0].length
  const rest = line.slice(afterKeyword)
  const lead = /^\s*[:=]?\s*/.exec(rest)![0]
  const value = rest.slice(lead.length).trim()
  if (!value || PLACEHOLDER.test(value)) return null
  return afterKeyword + lead.length
}

export function redactSecrets(text: string): string {
  const stripped = text.replace(PEM, '*** (clé privée retirée) ***').replace(URL_CREDENTIALS, '$1***@')
  return stripped
    .split(/\r\n|\r|\n/)
    .map((line) => {
      const at = maskFrom(line)
      return at === null ? line : `${line.slice(0, at)}***`
    })
    .join('\n')
}

/** Garde-fou : après expurgation, plus aucun secret détectable ; sinon l'extrait n'est pas enregistré. */
export function safeBlock(text: string): string {
  const redacted = redactSecrets(text)
  return findSecrets(redacted).length ? '[extrait non enregistré : un secret n’a pas pu être masqué]' : redacted
}
