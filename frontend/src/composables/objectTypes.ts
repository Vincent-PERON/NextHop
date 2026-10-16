import { ref } from 'vue'
import { api } from '@/api/client'

export interface ObjectTypeInfo {
  key: string
  label: string
  group: string
  actions: string[]
  extra_actions: { key: string; label: string }[]
  constraint_fields: string[]
}
export interface ObjectTypesResponse {
  base_actions: { key: string; label: string }[]
  /** types dont la consultation est accordée à tous */
  baseline: { key: string; label: string }[]
  types: ObjectTypeInfo[]
}

const cache = ref<ObjectTypesResponse | null>(null)

/** Référentiel des types d'objets et actions (serveur), chargé une fois. */
export async function loadObjectTypes(): Promise<ObjectTypesResponse> {
  if (!cache.value) cache.value = await api.get<ObjectTypesResponse>('/admin/object-types')
  return cache.value
}

export const actionLabels: Record<string, string> = { view: 'Consulter', add: 'Ajouter', change: 'Modifier', delete: 'Supprimer', scan: 'Scanner', split: 'Découper', cancel: 'Annuler' }
