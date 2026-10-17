// Types et libellés de la collecte automatique des configurations (module Exploitation).
export interface DriverInfo {
  id: string
  label: string
  vendor: string
  transport: 'ssh' | 'rest'
  defaultPort: number
  authTypes: ('password' | 'key' | 'token')[]
  experimental: boolean
  note?: string
}

export interface ConfigSource {
  id: number
  device_id: number
  device: { id: number; name: string | null } | null
  driver: string
  driver_label: string
  transport: 'ssh' | 'rest' | null
  host: string
  port: number
  username: string | null
  auth_type: 'password' | 'key' | 'token'
  has_secret: boolean
  host_fingerprint: string | null
  trusted: boolean
  vdom: string | null
  legacy_ssh: boolean
  enabled: boolean
  interval_minutes: number
  next_run_at: string | null
  last_run_at: string | null
  last_status: 'never' | 'ok' | 'error'
  last_error: string | null
  last_changes_count: number
  has_baseline: boolean
  running: boolean
}

export interface Preview {
  complete: boolean
  problem?: string
  counts: { l3Vlans: number; trunks: number; rules: number }
  l3Vlans: { vlan: number; interface: string; addresses: string[]; shutdown: boolean }[]
  trunks: { port: string; tagged: string; native: number | null }[]
  rules: { id: string; name: string | null; summary: string }[]
  pending: { kind: string; title: string }[]
  hasBaseline: boolean
}

export const authLabels: Record<string, string> = { password: 'Mot de passe', key: 'Clé privée SSH', token: "Jeton d'API" }
export const intervalOptions = [5, 15, 30, 60, 120, 360, 720, 1440]
export const intervalLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${m} min`)
