<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ChevronRight, FolderTree, MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-vue-next'
import { api, ApiError, listAll } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import UsageBar from '@/components/UsageBar.vue'
import FormModal, { type Field } from '@/components/FormModal.vue'
import { rackStatusLabels, siteLabel } from '@/composables/useIp'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'

const status = Object.entries(rackStatusLabels).map(([value, label]) => ({ value, label }))
const fields: Field[] = [
  { key: 'name', label: 'Nom', required: true, maxlength: 100 },
  { key: 'site_id', label: 'Site', type: 'select', required: true, optionsFrom: { resource: 'sites', label: siteLabel } },
  { key: 'status', label: 'Statut', type: 'select', required: true, options: status },
  { key: 'role_id', label: 'Rôle', type: 'select', optionsFrom: { resource: 'rack-roles', label: (r) => r.name } },
  { key: 'facility_id', label: 'ID installation', maxlength: 50 },
  { key: 'location', label: 'Localisation', maxlength: 100 },
  { key: 'form_factor', label: 'Type', type: 'select', options: [
    { value: '2-post-frame', label: 'Châssis 2 montants' }, { value: '4-post-frame', label: 'Châssis 4 montants' }, { value: '4-post-cabinet', label: 'Baie 4 montants' },
    { value: 'wall-frame', label: 'Châssis mural' }, { value: 'wall-cabinet', label: 'Baie murale' } ] },
  { key: 'width', label: 'Largeur (pouces)', type: 'select', required: true, options: [10, 19, 21, 23].map((v) => ({ value: v, label: `${v}"` })) },
  { key: 'u_height', label: 'Hauteur (U)', type: 'number', required: true, min: 1, max: 100 },
  { key: 'starting_unit', label: 'Première unité', type: 'number', required: true, min: 1 },
  { key: 'desc_units', label: 'Numérotation décroissante (1 en haut)', type: 'checkbox' },
  { key: 'serial', label: 'N° de série', maxlength: 50 },
  { key: 'asset_tag', label: "Étiquette d'inventaire", maxlength: 50 },
  { key: 'outer_width', label: 'Largeur extérieure', type: 'number', min: 1 },
  { key: 'outer_depth', label: 'Profondeur extérieure', type: 'number', min: 1 },
  { key: 'outer_unit', label: 'Unité des dimensions', type: 'select', options: [{ value: 'mm', label: 'mm' }, { value: 'in', label: 'in' }] },
  { key: 'weight', label: 'Poids', type: 'number', step: 0.01, min: 0 },
  { key: 'max_weight', label: 'Poids maximal', type: 'number', step: 0.01, min: 0 },
  { key: 'weight_unit', label: 'Unité de poids', type: 'select', options: ['kg', 'g', 'lb', 'oz'].map((v) => ({ value: v, label: v })) },
  { key: 'mounting_depth', label: 'Profondeur de montage (mm)', type: 'number', min: 1 },
  { key: 'comments', label: 'Commentaires', type: 'textarea', maxlength: 5000 },
]

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const groups = ref<any[]>([])
const sites = ref<any[]>([])
const racks = ref<any[]>([])
const roles = ref<any[]>([])
const error = ref('')
const q = ref('')
const statusFilter = ref<string | undefined>()
const roleFilter = ref<number | undefined>()
const collapsed = ref(new Set<string>())
const editing = ref<null | { row: any | null; defaults?: Record<string, any> }>(null)

async function load() {
  error.value = ''
  try {
    ;[groups.value, sites.value, racks.value] = await Promise.all([listAll('site-groups'), listAll('sites'), listAll('racks')])
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Chargement impossible.'
  }
}
onMounted(async () => {
  load()
  try {
    roles.value = await listAll('rack-roles')
  } catch {
    roles.value = [] // pas le droit de lister les rôles : le filtre reste vide
  }
})

// Filtre par site (arrivée depuis le lien « site » du fil d'Ariane d'une baie) : ?site_id=
const siteFilter = computed(() => (route.query.site_id ? Number(route.query.site_id) : undefined))
// Le sélecteur écrit dans l'adresse (?site_id=) : le lien du fil d'Ariane d'une baie et le filtre manuel restent la même chose, et l'adresse est partageable.
const siteSelect = computed<number | undefined>({
  get: () => siteFilter.value,
  set: (id) => void router.replace({ name: 'racks', query: { ...route.query, site_id: id ? String(id) : undefined } }),
})
const sortedSites = computed(() => [...sites.value].sort((a, b) => String(a.name).localeCompare(String(b.name), 'fr', { numeric: true })))

const filtering = computed(() => !!(q.value.trim() || statusFilter.value || roleFilter.value || siteFilter.value))
const matches = (r: any) => {
  const term = q.value.trim().toLowerCase()
  return (
    (!term || String(r.name).toLowerCase().includes(term)) &&
    (!statusFilter.value || r.status === statusFilter.value) &&
    (!roleFilter.value || r.role_id === roleFilter.value) &&
    (!siteFilter.value || r.site_id === siteFilter.value)
  )
}

// Arbre : groupe de sites › site › racks (comme la page Sites & groupes de l'administration)
interface Node { key: string; type: 'group' | 'site' | 'rack'; depth: number; row: any; count?: number }
const nodes = computed<Node[]>(() => {
  const bySite = new Map<number, any[]>()
  for (const r of racks.value.filter(matches).sort((a, b) => String(a.name).localeCompare(String(b.name), 'fr', { numeric: true }))) {
    if (!bySite.has(r.site_id)) bySite.set(r.site_id, [])
    bySite.get(r.site_id)!.push(r)
  }
  const siteNodes = (s: any, depth: number): Node[] => {
    const list = bySite.get(s.id) ?? []
    if (filtering.value && !list.length) return []
    const out: Node[] = [{ key: 'site' + s.id, type: 'site', depth, row: s, count: list.length }]
    if (!collapsed.value.has('site' + s.id)) for (const r of list) out.push({ key: 'rack' + r.id, type: 'rack', depth: depth + 1, row: r })
    return out
  }
  const walk = (parentId: number | null, depth: number, seen: Set<number>): Node[] => {
    const out: Node[] = []
    for (const g of groups.value.filter((x) => (x.parent_id ?? null) === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
      if (seen.has(g.id)) continue
      const inner: Node[] = []
      for (const s of sites.value.filter((x) => x.site_group_id === g.id)) inner.push(...siteNodes(s, depth + 1))
      inner.push(...walk(g.id, depth + 1, new Set(seen).add(g.id)))
      if (filtering.value && !inner.length) continue
      out.push({ key: 'group' + g.id, type: 'group', depth, row: g })
      if (!collapsed.value.has('group' + g.id)) out.push(...inner)
    }
    return out
  }
  const out = walk(null, 0, new Set())
  for (const s of sites.value.filter((x) => !x.site_group_id)) out.push(...siteNodes(s, 0))
  return out
})

const toggle = (key: string) => (collapsed.value.has(key) ? collapsed.value.delete(key) : collapsed.value.add(key))
const submit = (payload: Record<string, any>) => (editing.value?.row ? api.put(`/racks/${editing.value.row.id}`, payload) : api.post('/racks', payload))
const initial = () => editing.value?.row ?? { status: 'active', width: 19, u_height: 42, starting_unit: 1, desc_units: false, ...(editing.value?.defaults ?? {}) }
function saved() {
  editing.value = null
  toast('Enregistré.')
  load()
}
async function remove(row: any) {
  if (!(await confirmDialog('Supprimer une baie', `Supprimer « ${row.name} » ? Cette action est irréversible.`))) return
  try {
    await api.del(`/racks/${row.id}`)
    toast('Supprimé.')
    load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}
</script>

<template>
  <PageHeader title="Baies" subtitle="Baies et châssis regroupés par site, avec vue élévation (inspiré de NetBox)">
    <button v-if="auth.can('add', 'rack')" class="btn-add" @click="editing = { row: null }"><Plus :size="14" /> Ajouter une baie</button>
  </PageHeader>

  <div class="card">
    <div class="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
      <div class="relative">
        <Search :size="14" class="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
        <input v-model="q" class="input w-56 pl-8" placeholder="Rechercher une baie…" aria-label="Rechercher une baie" />
      </div>
      <select v-model="siteSelect" class="input w-auto" aria-label="Site">
        <option :value="undefined">Site : tous</option>
        <option v-for="s in sortedSites" :key="s.id" :value="s.id">{{ siteLabel(s) }}</option>
      </select>
      <select v-model="statusFilter" class="input w-auto" aria-label="Statut">
        <option :value="undefined">Statut : tous</option>
        <option v-for="o in status" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
      <select v-model="roleFilter" class="input w-auto" aria-label="Rôle">
        <option :value="undefined">Rôle : tous</option>
        <option v-for="r in roles" :key="r.id" :value="r.id">{{ r.name }}</option>
      </select>
    </div>
    <p v-if="error" class="p-4 text-sm text-red-600">{{ error }}</p>
    <div class="overflow-x-auto">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-surface">
          <tr><th class="th">Nom</th><th class="th">Statut</th><th class="th">Localisation</th><th class="th">Rôle</th><th class="th">Hauteur</th><th class="th">Occupation</th><th class="th w-28" /></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="n in nodes" :key="n.key" class="hover:bg-slate-50" :class="n.type === 'group' ? 'bg-slate-50/60' : ''">
            <template v-if="n.type !== 'rack'">
              <td colspan="6" class="td" :style="{ paddingLeft: 12 + n.depth * 22 + 'px' }">
                <button type="button" class="inline-flex items-center gap-1.5 text-left" :aria-expanded="!collapsed.has(n.key)" @click="toggle(n.key)">
                  <ChevronRight :size="14" class="text-slate-400 transition-transform" :class="collapsed.has(n.key) ? '' : 'rotate-90'" />
                  <FolderTree v-if="n.type === 'group'" :size="14" class="text-amber-500" />
                  <MapPin v-else :size="14" class="text-amber-500" />
                  <span class="font-semibold" :class="n.type === 'site' ? 'text-amber-500' : ''">{{ n.type === 'site' ? siteLabel(n.row) : n.row.name }}</span>
                  <span v-if="n.type === 'site'" class="badge bg-slate-100 text-slate-700">{{ n.count }} {{ n.count === 1 ? 'baie' : 'baies' }}</span>
                </button>
              </td>
              <td class="td whitespace-nowrap text-right">
                <button v-if="n.type === 'site' && auth.can('add', 'rack')" class="btn-default btn-sm" title="Ajouter une baie dans ce site" @click="editing = { row: null, defaults: { site_id: n.row.id } }"><Plus :size="12" /> Baie</button>
              </td>
            </template>
            <template v-else>
              <td class="td" :style="{ paddingLeft: 12 + n.depth * 22 + 20 + 'px' }"><RouterLink :to="`/racks/${n.row.id}`" class="font-medium text-brand-600 hover:underline">{{ n.row.name }}</RouterLink></td>
              <td class="td">{{ rackStatusLabels[n.row.status] }}</td>
              <td class="td">{{ n.row.location || '—' }}</td>
              <td class="td">{{ n.row.role?.name ?? '—' }}</td>
              <td class="td">{{ n.row.u_height }} U</td>
              <td class="td"><UsageBar class="w-56" :percent="((n.row.used_units ?? 0) / n.row.u_height) * 100" :label="`${n.row.used_units ?? 0} / ${n.row.u_height} U`" /></td>
              <td class="td whitespace-nowrap text-right">
                <button v-if="auth.can('change', 'rack')" class="btn-default btn-sm" aria-label="Modifier" @click="editing = { row: n.row }"><Pencil :size="12" /></button>
                <button v-if="auth.can('delete', 'rack')" class="btn-danger btn-sm ml-1" aria-label="Supprimer" @click="remove(n.row)"><Trash2 :size="12" /></button>
              </td>
            </template>
          </tr>
          <tr v-if="!nodes.length">
            <td colspan="7" class="td py-8 text-center text-slate-400">{{ filtering ? 'Aucune baie ne correspond.' : 'Aucun site ni baie.' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <FormModal v-if="editing" :title="`${editing.row ? 'Modifier' : 'Ajouter'} une baie`" :fields="fields" :initial="initial()" :submit="submit" @close="editing = null" @saved="saved" />
</template>
