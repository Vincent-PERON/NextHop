<script setup lang="ts">
import { ref, watch, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { Plus, Pencil, Trash2, Search } from 'lucide-vue-next'
import { api, ApiError, type Page, type Query } from '@/api/client'
import FormModal, { type Field } from '@/components/FormModal.vue'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'

export interface Column { key: string; label: string; render?: (row: any) => string }
export interface FilterDef { param: string; label: string; options?: { value: any; label: string }[]; resource?: string; optionLabel?: (r: any) => string }

type Row = Record<string, any>
const props = defineProps<{
  resource: string
  columns: Column[]
  fields: Field[]
  noun: string
  defaults?: Record<string, any>
  filters?: FilterDef[]
  fixedQuery?: Query
  sort?: string
  searchable?: boolean
  transformForEdit?: (row: any) => Record<string, any>
  /** Transforme la charge utile avant envoi (ex. regrouper des champs personnalisés). */
  transformPayload?: (payload: Record<string, any>) => Record<string, any>
  /** Champs propres à la modification (ex. nom et type figés) ; sinon `fields`. */
  fieldsForEdit?: Field[]
  initialQ?: string
  /** Type d'objet des autorisations : masque Ajouter / Modifier / Supprimer selon les droits (indicatif). */
  perm?: string
  /** Si défini, Ajouter / Modifier ouvrent une page (`<base>/new`, `<base>/<id>`) au lieu du formulaire modal. */
  routeBase?: string
  /** Si défini (sans routeBase), seul « Modifier » ouvre une page dédiée (`<base>/<id>`) ; Ajouter reste modal. */
  editRouteBase?: string
  /** Masque le bouton « Ajouter » interne : la page l'affiche elle-même (ex. dans le PageHeader) et appelle openCreate(). */
  hideAdd?: boolean
  /** Lignes resserrées (listes longues comme les adresses IP d'un sous-réseau). */
  dense?: boolean
}>()

const auth = useAuth()
const may = (action: string) => !props.perm || auth.can(action, props.perm)
const editBase = () => props.editRouteBase ?? props.routeBase

const emit = defineEmits<{ changed: [] }>()
const rows = ref<Row[]>([])
const meta = ref({ total: 0, current_page: 1, last_page: 1 })
const q = ref(props.initialQ ?? '')
const filterValues = ref<Record<string, any>>({})
const filterOptions = ref<Record<string, { value: any; label: string }[]>>({})
const editing = ref<null | { row: Row | null; prefill?: Record<string, any> }>(null)
const loading = ref(false)
const error = ref('')

async function load(page = 1) {
  loading.value = true
  error.value = ''
  try {
    const res = await api.get<Page<Row>>(`/${props.resource}`, { page, per_page: 25, q: q.value, sort: props.sort, ...props.fixedQuery, ...filterValues.value })
    rows.value = res.data
    meta.value = res.meta
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Chargement impossible.'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  for (const f of props.filters ?? []) {
    if (f.resource) {
      try {
        const res = await api.get<Page<any>>(`/${f.resource}`, { per_page: 500 })
        filterOptions.value[f.param] = res.data.map((r) => ({ value: r.id, label: f.optionLabel?.(r) ?? r.name }))
      } catch {
        filterOptions.value[f.param] = [] // pas le droit de lister cette ressource : le filtre reste vide
      }
    } else filterOptions.value[f.param] = f.options ?? []
  }
  await load()
})
let timer: ReturnType<typeof setTimeout>
watch(q, () => {
  clearTimeout(timer)
  timer = setTimeout(() => load(), 300)
})
watch(filterValues, () => load(), { deep: true })
watch(() => props.fixedQuery, () => load(), { deep: true })

const initial = () => (editing.value?.row ? (props.transformForEdit?.(editing.value.row) ?? editing.value.row) : { ...(props.defaults ?? {}), ...(props.fixedQuery ?? {}), ...(editing.value?.prefill ?? {}) })
const submit = (payload: Record<string, any>) => {
  const body = { ...(props.transformPayload ? props.transformPayload(payload) : payload), ...(props.fixedQuery ?? {}) }
  return editing.value?.row ? api.put(`/${props.resource}/${editing.value.row.id}`, body) : api.post(`/${props.resource}`, body)
}

async function remove(row: Row) {
  if (!(await confirmDialog(`Supprimer ${props.noun}`, `Supprimer « ${row.name ?? row.model ?? row.email ?? '#' + row.id} » ? Cette action est irréversible.`))) return
  try {
    await api.del(`/${props.resource}/${row.id}`)
    toast('Supprimé.')
    load(meta.value.current_page)
    emit('changed')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}
function onSaved() {
  editing.value = null
  toast('Enregistré.')
  load(meta.value.current_page)
  emit('changed')
}
defineExpose({ reload: load, openCreate: (prefill?: Record<string, any>) => (editing.value = { row: null, prefill }) })
</script>

<template>
  <div class="card">
    <div class="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
      <div v-if="searchable !== false" class="relative">
        <Search :size="14" class="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
        <input v-model="q" class="input w-56 pl-8" placeholder="Rechercher…" aria-label="Rechercher" />
      </div>
      <select v-for="f in filters ?? []" :key="f.param" v-model="filterValues[f.param]" class="input w-auto" :aria-label="f.label">
        <option :value="undefined">{{ f.label }} : tous</option>
        <option v-for="o in filterOptions[f.param] ?? []" :key="String(o.value)" :value="o.value">{{ o.label }}</option>
      </select>
      <slot name="toolbar" />
      <template v-if="!hideAdd && may('add')">
        <RouterLink v-if="routeBase" :to="`${routeBase}/new`" class="btn-primary ml-auto"><Plus :size="14" /> Ajouter</RouterLink>
        <button v-else class="btn-primary ml-auto" @click="editing = { row: null }"><Plus :size="14" /> Ajouter</button>
      </template>
    </div>
    <p v-if="error" class="p-4 text-sm text-red-600">{{ error }}</p>
    <div class="overflow-x-auto">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-surface">
          <tr>
            <th v-for="c in columns" :key="c.key" class="th">{{ c.label }}</th>
            <th class="th w-24" />
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="row in rows" :key="row.id" class="hover:bg-slate-50">
            <td v-for="c in columns" :key="c.key" class="td" :class="dense ? 'py-1.5!' : ''">
              <slot :name="'cell-' + c.key" :row="row">{{ c.render ? c.render(row) : (row[c.key] ?? '—') }}</slot>
            </td>
            <td class="td whitespace-nowrap text-right" :class="dense ? 'py-1.5!' : ''">
              <slot name="actions" :row="row" />
              <template v-if="may('change')">
                <RouterLink v-if="editBase()" :to="`${editBase()}/${row.id}`" class="btn-default btn-sm" aria-label="Modifier"><Pencil :size="12" /></RouterLink>
                <button v-else class="btn-default btn-sm" aria-label="Modifier" @click="editing = { row }"><Pencil :size="12" /></button>
              </template>
              <button v-if="may('delete')" class="btn-danger btn-sm ml-1" aria-label="Supprimer" @click="remove(row)"><Trash2 :size="12" /></button>
            </td>
          </tr>
          <tr v-if="!rows.length && !loading">
            <td :colspan="columns.length + 1" class="td py-8 text-center text-slate-400">Aucun élément.</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="meta.last_page > 1" class="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-sm text-slate-500">
      <span>{{ meta.total }} éléments</span>
      <div class="flex gap-2">
        <button class="btn-default btn-sm" :disabled="meta.current_page <= 1" @click="load(meta.current_page - 1)">Précédent</button>
        <span class="py-1">{{ meta.current_page }} / {{ meta.last_page }}</span>
        <button class="btn-default btn-sm" :disabled="meta.current_page >= meta.last_page" @click="load(meta.current_page + 1)">Suivant</button>
      </div>
    </div>
  </div>

  <FormModal
    v-if="editing"
    :title="editing.row ? `Modifier ${noun}` : `Ajouter ${noun}`"
    :fields="editing.row && fieldsForEdit ? fieldsForEdit : fields"
    :initial="initial()"
    :submit="submit"
    @close="editing = null"
    @saved="onSaved"
  />
</template>
