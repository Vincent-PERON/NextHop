import type { Field } from '@/components/FormModal.vue'

export interface CustomFieldDef {
  id: number
  name: string
  label: string
  type: 'text' | 'longtext' | 'integer' | 'boolean' | 'date' | 'select'
  required: boolean
  visible: boolean
  options: string[] | null
  description: string | null
  position: number
}

export const customFieldTypeLabels: Record<string, string> = {
  text: 'Texte (255 caractères)',
  longtext: 'Texte long',
  integer: 'Nombre entier',
  boolean: 'Oui / Non',
  date: 'Date',
  select: 'Liste de choix',
}

/** Préfixe des clés de formulaire des champs personnalisés (évite toute collision avec les champs natifs). */
export const CF_PREFIX = 'cf_'

/** Champs de formulaire correspondant aux définitions. */
export function customFormFields(defs: CustomFieldDef[]): Field[] {
  return defs.map((d) => ({
    key: CF_PREFIX + d.name,
    label: d.label,
    type: d.type === 'longtext' ? 'textarea' : d.type === 'integer' ? 'number' : d.type === 'boolean' ? 'checkbox' : d.type === 'date' ? 'date' : d.type === 'select' ? 'select' : 'text',
    required: d.required,
    help: d.description ?? undefined,
    options: d.type === 'select' ? (d.options ?? []).map((o) => ({ value: o, label: o })) : undefined,
    step: d.type === 'integer' ? 1 : undefined,
    maxlength: d.type === 'text' ? 255 : d.type === 'longtext' ? 2000 : undefined,
    wide: d.type === 'longtext',
  }))
}

/** Ligne d'API → valeurs initiales du formulaire. */
export function customInitial(defs: CustomFieldDef[], values: Record<string, any> | null | undefined) {
  return Object.fromEntries(defs.map((d) => [CF_PREFIX + d.name, values?.[d.name] ?? (d.type === 'boolean' ? false : null)]))
}

/** Charge utile du formulaire → champs natifs + objet `custom_fields`. */
export function splitCustomPayload(payload: Record<string, any>) {
  const rest: Record<string, any> = {}
  const custom: Record<string, any> = {}
  for (const [k, v] of Object.entries(payload)) {
    if (k.startsWith(CF_PREFIX)) custom[k.slice(CF_PREFIX.length)] = v
    else rest[k] = v
  }
  return { ...rest, custom_fields: custom }
}

export function formatCustomValue(def: CustomFieldDef | undefined, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (def?.type === 'boolean') return v ? 'Oui' : 'Non'
  if (def?.type === 'date' && typeof v === 'string') {
    const d = new Date(`${v}T00:00:00`)
    return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('fr-FR')
  }
  return String(v)
}
