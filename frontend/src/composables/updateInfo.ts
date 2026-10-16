// Libellés et explications du module de mise à jour (Administration › Mises à jour, bandeau). Le « type » vient du serveur, qui
// le déduit des numéros de version : il ne peut pas être minimisé par le fichier de mises à jour.
export type UpdateType = 'patch' | 'minor' | 'major'
export type Downtime = 'none' | 'short' | 'long'

export const typeInfo: Record<UpdateType, { label: string; short: string; badge: string; summary: string }> = {
  patch: {
    label: 'Correctif',
    short: 'correctif',
    badge: 'bg-sky-100 text-sky-800',
    summary: 'Corrections uniquement : le fonctionnement ne change pas. Redémarrage rapide.',
  },
  minor: {
    label: 'Mise à jour mineure',
    short: 'mise à jour mineure',
    badge: 'bg-brand-100 text-brand-700',
    summary: 'Nouvelles fonctions, compatibles avec votre configuration actuelle.',
  },
  major: {
    label: 'Mise à jour majeure',
    short: 'mise à jour majeure',
    badge: 'bg-amber-100 text-amber-800',
    summary: 'Changements importants : lisez les notes avant de continuer et prévoyez une fenêtre de maintenance.',
  },
}

export const downtimeLabels: Record<Downtime, string> = {
  none: 'Aucune interruption prévue',
  short: 'Courte interruption (redémarrage de l’application, quelques secondes à une minute)',
  long: 'Interruption prolongée : prévoyez une fenêtre de maintenance',
}

export interface UpdateRelease {
  version: string
  releasedAt: string | null
  summary: string
  notes: string[]
  security: boolean
  requiresMigration: boolean
  downtime: Downtime
  breaking: string[]
  requiresFrom: string | null
  notesUrl: string | null
  type: UpdateType
}

export interface UpdateAssessment {
  state: 'up_to_date' | 'available' | 'unreachable'
  target: string | null
  latest: string | null
  stepwise: boolean
  type: UpdateType | null
  security: boolean
  requiresMigration: boolean
  downtime: Downtime | null
  breaking: { version: string; text: string }[]
  releases: UpdateRelease[]
}

export interface UpdateStatus {
  current_version: string | null
  version_known: boolean
  enabled: boolean
  manifest_url: string | null
  default_manifest_url: string | null
  last_checked_at: string | null
  last_error: string | null
  /** Authenticité du manifeste affiché (signature vérifiée par le serveur). */
  manifest: { key_id: string; issued_at: string; expires_at: string } | null
  state: 'disabled' | 'unknown_version' | 'not_checked' | 'up_to_date' | 'available' | 'unreachable'
  update: UpdateAssessment | null
  history: { from_version: string | null; to_version: string; applied_at: string }[]
}

/** Commandes de mise à jour d'une installation livrée en images (voir deploiment.md, « Mettre à jour »). */
export const updateCommands = (version: string) =>
  [
    'cd /chemin/de/votre/installation          # dossier contenant docker-compose.yml et .env',
    './backup.sh                               # sauvegarde complète de la base (recommandé)',
    `grep -q '^NEXTHOP_VERSION=' .env && sed -i 's/^NEXTHOP_VERSION=.*/NEXTHOP_VERSION=${version}/' .env || echo 'NEXTHOP_VERSION=${version}' >> .env`,
    'docker compose pull && docker compose up -d',
    'docker compose logs --tail 30 backend      # attendre « started HTTP server »',
  ].join('\n')
