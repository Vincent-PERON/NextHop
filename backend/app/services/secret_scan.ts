/**
 * Détection de secrets dans un texte de configuration collé par un utilisateur (registre des modifications réseau).
 *
 * Les champs « commandes » et « configuration avant / après » sont du texte libre lu par tous ceux qui ont le droit de consulter
 * le registre : y laisser un mot de passe, une clé pré-partagée ou une communauté SNMP revient à les publier. Plutôt que de
 * compter sur la vigilance de chacun, le serveur REFUSE l'enregistrement et indique les lignes concernées (jamais leur contenu).
 * L'utilisateur remplace alors la valeur par `***` (ou `<masqué>`), ce qui est accepté.
 *
 * Heuristique volontairement prudente, pas un coffre-fort : elle repère les formes courantes (FortiOS, Cisco/Extreme, URL avec
 * identifiants, clés privées PEM) et peut laisser passer un secret sans mot-clé. Les faux positifs se corrigent en masquant la valeur.
 */
export interface SecretFinding {
  /** Numéro de ligne (à partir de 1). */
  line: number
  reason: string
}

// mot-clé suivi d'une valeur : « set psksecret ENC abc… », « enable secret 5 $1$… », « password hunter2 », « token: abc »
const KEYWORD = /\b(passw(?:or)?d|passphrase|psk(?:secret)?|pre-shared-key|secret|private-key|api[-_ ]?key|apikey|auth-key|authentication-key|md5-key|key-string|token)\b(?:\s*[:=]\s*|\s+)(\S+)/i
// « community » seul est ambigu (communauté BGP, non secrète) : on ne le traite que sur une ligne SNMP
const SNMP_COMMUNITY = /\bcommunity\b(?:\s*[:=]\s*|\s+)(\S+)/i
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i
const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z ]*PRIVATE KEY-----/

const PLACEHOLDER = /^(?:\*+|x{3,}|\.{3}|…|<[^>]*>|\[[^\]]*\]|\{[^}]*\}|masqu[ée]e?|redacted|hidden|secret|password|motdepasse)$/i
const unquote = (v: string) => v.replace(/^["']+|["']+$/g, '')
const isPlaceholder = (v: string) => PLACEHOLDER.test(unquote(v))

export function findSecrets(text: string | null | undefined): SecretFinding[] {
  if (!text) return []
  const out: SecretFinding[] = []
  text.split(/\r\n|\r|\n/).forEach((line, i) => {
    const n = i + 1
    if (PRIVATE_KEY_BLOCK.test(line)) return void out.push({ line: n, reason: 'clé privée' })
    if (URL_CREDENTIALS.test(line)) return void out.push({ line: n, reason: 'identifiants dans une adresse' })
    const k = KEYWORD.exec(line)
    if (k && !isPlaceholder(k[2])) return void out.push({ line: n, reason: 'mot de passe, clé ou secret' })
    if (/\bsnmp\b/i.test(line)) {
      const c = SNMP_COMMUNITY.exec(line)
      if (c && !isPlaceholder(c[1])) out.push({ line: n, reason: 'communauté SNMP' })
    }
  })
  return out
}

/** Message d'erreur affichable (sans jamais répéter la valeur trouvée), ou null si le texte est acceptable. */
export function secretMessage(field: string, text: string | null | undefined): string | null {
  const found = findSecrets(text)
  if (!found.length) return null
  const lines = [...new Set(found.map((f) => f.line))].slice(0, 5).join(', ')
  return `« ${field} » semble contenir un secret (ligne${found.length > 1 ? 's' : ''} ${lines}) : remplacez la valeur par *** avant d'enregistrer.`
}
