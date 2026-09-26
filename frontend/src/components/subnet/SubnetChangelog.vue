<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { api, ApiError, type Page } from '@/api/client'
import { CF_PREFIX, formatCustomValue, type CustomFieldDef } from '@/composables/customFields'
import { fmtDate, stateLabels } from '@/composables/useIp'

const props = defineProps<{ subnetId: number | string; customFields?: CustomFieldDef[] }>()

const rows = ref<any[]>([])
const meta = ref<any>({ current_page: 1, last_page: 1, total: 0 })
const loading = ref(false)
const error = ref('')

async function load(page = 1) {
  loading.value = true
  error.value = ''
  try {
    const r = await api.get<Page<any>>(`/subnets/${props.subnetId}/changelog`, { page, per_page: 30 })
    rows.value = r.data
    meta.value = r.meta
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Chargement impossible.'
  } finally {
    loading.value = false
  }
}
onMounted(() => load())
watch(() => props.subnetId, () => load())
defineExpose({ reload: () => load(meta.value.current_page === 1 ? 1 : meta.value.current_page) })

const actionLabel: Record<string, string> = { create: 'Ajout', update: 'Modification', delete: 'Suppression' }
const actionClass: Record<string, string> = {
  create: 'bg-green-100 text-green-800',
  update: 'bg-amber-100 text-amber-800',
  delete: 'bg-red-100 text-red-800',
}
const fieldLabel: Record<string, string> = {
  ip: 'Adresse', hostname: "Nom d'hôte", description: 'Description', mac: 'MAC', owner: 'Propriétaire',
  state: 'État', note: 'Note', device_id: 'Équipement', exclude_ping: 'Exclu des scans ping', source: 'Origine',
}

// Champ personnalisé (clé `cf_<nom>`) : libellé de sa définition, ou son nom s'il a été supprimé depuis
const cfDef = (key: string) => props.customFields?.find((d) => CF_PREFIX + d.name === key)
const labelOf = (key: string): string | undefined => fieldLabel[key] ?? (key.startsWith(CF_PREFIX) ? (cfDef(key)?.label ?? key.slice(CF_PREFIX.length)) : undefined)

function fmt(key: string, v: unknown): string {
  if (key.startsWith(CF_PREFIX)) return formatCustomValue(cfDef(key), v)
  if (v === null || v === undefined || v === '') return '—'
  if (key === 'state') return stateLabels[String(v)] ?? String(v)
  if (typeof v === 'boolean') return v ? 'Oui' : 'Non'
  return String(v)
}

interface Detail { key: string; label: string; from?: string; to?: string; value?: string }

/** Compatible avec les anciennes entrées d'audit (objet plat) et le format { label, values | diff }. */
function details(row: any): Detail[] {
  const c = row.changes ?? {}
  if (c.diff) {
    return Object.entries(c.diff as Record<string, [unknown, unknown]>)
      .filter(([k]) => labelOf(k))
      .map(([k, [from, to]]) => ({ key: k, label: labelOf(k)!, from: fmt(k, from), to: fmt(k, to) }))
  }
  const values = (c.values ?? c) as Record<string, unknown>
  return Object.entries(values)
    .filter(([k, v]) => labelOf(k) && k !== 'ip' && v !== null && v !== '' && v !== false)
    .map(([k, v]) => ({ key: k, label: labelOf(k)!, value: fmt(k, v) }))
}
const ipOf = (row: any) => row.changes?.label ?? row.changes?.values?.ip ?? row.changes?.ip ?? `#${row.entity_id}`
</script>

<template>
  <div class="card">
    <p v-if="error" class="p-4 text-sm text-red-600">{{ error }}</p>
    <div class="overflow-x-auto">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-slate-50">
          <tr><th class="th">Date</th><th class="th">Utilisateur</th><th class="th">Action</th><th class="th">Adresse IP</th><th class="th">Détails</th></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="r in rows" :key="r.id" class="align-top">
            <td class="td whitespace-nowrap">{{ fmtDate(r.created_at) }}</td>
            <td class="td">{{ r.user ?? '—' }}</td>
            <td class="td"><span class="badge" :class="actionClass[r.action]">{{ actionLabel[r.action] ?? r.action }}</span></td>
            <td class="td font-mono">{{ ipOf(r) }}</td>
            <td class="td">
              <ul class="space-y-0.5 text-sm">
                <li v-for="d in details(r)" :key="d.key">
                  <span class="mr-1 text-slate-500">{{ d.label }} :</span>
                  <template v-if="d.value !== undefined"> {{ d.value }}</template>
                  <template v-else> <span class="text-red-700 line-through decoration-red-300">{{ d.from }}</span> → <span class="font-medium text-green-700">{{ d.to }}</span></template>
                </li>
              </ul>
            </td>
          </tr>
          <tr v-if="!rows.length && !loading"><td colspan="5" class="td py-8 text-center text-slate-400">Aucune modification d'adresse enregistrée pour ce sous-réseau.</td></tr>
        </tbody>
      </table>
    </div>
    <div v-if="meta.last_page > 1" class="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-sm text-slate-500">
      <span>{{ meta.total }} entrées</span>
      <div class="flex gap-2">
        <button class="btn-default btn-sm" :disabled="meta.current_page <= 1" @click="load(meta.current_page - 1)">Précédent</button>
        <span class="py-1">{{ meta.current_page }} / {{ meta.last_page }}</span>
        <button class="btn-default btn-sm" :disabled="meta.current_page >= meta.last_page" @click="load(meta.current_page + 1)">Suivant</button>
      </div>
    </div>
  </div>
</template>
