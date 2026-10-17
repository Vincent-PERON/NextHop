import type { ConfigModel } from '#services/config_audit/model'

/** Un pilote traduit la configuration d'un système (FortiOS, IOS, ProCurve…) vers le modèle normalisé. */
export interface DriverInfo {
  id: string
  label: string
  vendor: string
  transport: 'ssh' | 'rest'
  defaultPort: number
  authTypes: ('password' | 'key' | 'token')[]
  /** Syntaxe écrite d'après la documentation du constructeur, pas encore confrontée à de vraies configurations : à valider avec « Aperçu de l'analyse ». */
  experimental: boolean
  note?: string
}

export interface ParseResult {
  model: ConfigModel
  /** Faux si la sortie semble tronquée ou n'est pas une configuration : on ne s'en sert alors pas pour détecter des changements. */
  complete: boolean
  problem?: string
}

/** Pilote en ligne de commande (SSH, session interactive) : commandes fixes, jamais construites à partir d'une saisie. */
export interface SshDriver extends DriverInfo {
  transport: 'ssh'
  /** Commandes préalables (désactiver la pagination…). */
  prelude: string[]
  command: string
  parse(output: string): ParseResult
}

/** Pilote d'API REST (FortiGate) : chemins fixes ; la réponse JSON est analysée directement. */
export interface RestDriver extends DriverInfo {
  transport: 'rest'
  endpoints(vdom: string | null): { key: string; path: string }[]
  parse(responses: Record<string, unknown>): ParseResult
}

export type Driver = SshDriver | RestDriver
