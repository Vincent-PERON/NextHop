<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronDown, ChevronRight, FolderTree, MapPin, Pencil, Search, Trash2 } from 'lucide-vue-next'
import { api, ApiError, listAll } from '@/api/client'
import FormModal, { type Field } from '@/components/FormModal.vue'
import UsageBar from '@/components/UsageBar.vue'
import { percentUsed, fmtTotal } from '@/composables/subnetMath'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'
import { siteLabel } from '@/composables/useIp'
import { vlanField, vlanLabel } from '@/composables/vlanField'

const props = defineProps<{ siteId?: number | string; manage?: boolean }>()
const auth = useAuth()
const emit = defineEmits<{ changed: [] }>()

const subnets = ref<any[]>([])
const sites = ref<any[]>([])
const groups = ref<any[]>([])
const siteFilter = ref<string | number | ''>(props.siteId ?? '')
const q = ref('')
const adding = ref(false)

async function load() {
  const [s, g, list] = await Promise.all([listAll('sites'), props.siteId ? Promise.resolve([]) : listAll('site-groups').catch(() => []), listAll('subnets', { site_id: siteFilter.value || undefined, q: q.value || undefined, sort: 'network_start' })])
  sites.value = s
  groups.value = g
  subnets.value = list
}
onMounted(load)
let timer: ReturnType<typeof setTimeout>
watch(q, () => { clearTimeout(timer); timer = setTimeout(load, 300) })
watch(siteFilter, load)

const bySubnet = (a: any, b: any) =>
  a.version - b.version || (BigInt(a.network_start) < BigInt(b.network_start) ? -1 : BigInt(a.network_start) > BigInt(b.network_start) ? 1 : 0)

// Vue d'un site (siteId) : liste simple. Sinon arborescence groupe de sites › site › sous-réseau.
interface Row { kind: 'group' | 'site' | 'subnet'; key: string; depth: number; count: number; row: any }
const collapsed = ref<Set<string>>(new Set())
const filtering = computed(() => !!q.value || !!siteFilter.value)
function toggle(key: string) {
  const next = new Set(collapsed.value)
  if (!next.delete(key)) next.add(key)
  collapsed.value = next
}

const rows = computed<Row[]>(() => {
  const subnetRow = (s: any, depth: number): Row => ({ kind: 'subnet', key: 'n' + s.id, depth, count: 1, row: s })
  const sorted = [...subnets.value].sort(bySubnet)
  if (props.siteId) return sorted.map((s) => subnetRow(s, 0))

  const bySite = new Map<number, any[]>()
  for (const s of sorted) bySite.set(s.site_id, [...(bySite.get(s.site_id) ?? []), s])

  // Chaque nœud renvoie ses lignes et le nombre de sous-réseaux qu'il contient (sous-groupes compris).
  const siteNode = (site: any, depth: number) => {
    const list = bySite.get(site.id) ?? []
    const key = 's' + site.id
    const out: Row[] = [{ kind: 'site', key, depth, count: list.length, row: site }]
    if (!collapsed.value.has(key)) out.push(...list.map((s) => subnetRow(s, depth + 1)))
    return { out: list.length || !filtering.value ? out : [], count: list.length }
  }
  const groupNodes = (parentId: number | null, depth: number, seen: Set<number>) => {
    const out: Row[] = []
    let count = 0
    for (const g of groups.value.filter((x) => (x.parent_id ?? null) === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
      if (seen.has(g.id)) continue
      const children: Row[] = []
      let n = 0
      for (const site of sites.value.filter((x) => x.site_group_id === g.id).sort((a, b) => a.name.localeCompare(b.name))) {
        const r = siteNode(site, depth + 1)
        children.push(...r.out)
        n += r.count
      }
      const sub = groupNodes(g.id, depth + 1, new Set(seen).add(g.id))
      children.push(...sub.out)
      n += sub.count
      count += n
      if (!children.length) continue
      out.push({ kind: 'group', key: 'g' + g.id, depth, count: n, row: g })
      if (!collapsed.value.has('g' + g.id)) out.push(...children)
    }
    return { out, count }
  }
  const tree = groupNodes(null, 0, new Set())
  const orphans = sites.value.filter((x) => !x.site_group_id).sort((a, b) => a.name.localeCompare(b.name)).flatMap((site) => siteNode(site, 0).out)
  return [...tree.out, ...orphans]
})

const fields = computed<Field[]>(() => [
  ...(props.siteId ? [] : [{ key: 'site_id', label: 'Site', type: 'select', required: true, optionsFrom: { resource: 'sites', label: siteLabel } } as Field]),
  { key: 'cidr', label: 'Sous-réseau (CIDR)', required: true, help: 'Ex. 10.20.0.0/24 ou 2001:db8::/64. Ne doit chevaucher aucun sous-réseau existant (tous sites confondus).', maxlength: 60 },
  { key: 'name', label: 'Nom', maxlength: 100 },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
  { key: 'gateway', label: 'Passerelle (gateway)', maxlength: 45, help: 'Adresse utilisable du sous-réseau, ex. 10.20.0.1' },
  vlanField,
  { key: 'is_pool', label: 'Pool d\'adresses', type: 'checkbox' },
])
const submit = (payload: Record<string, any>) => api.post('/subnets', { ...payload, site_id: props.siteId ?? payload.site_id })
const editing = ref<any | null>(null)
const editFields: Field[] = [
  { key: 'name', label: 'Nom', maxlength: 100 },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
  { key: 'gateway', label: 'Passerelle (gateway)', maxlength: 45, help: 'Adresse utilisable du sous-réseau, ex. 10.0.0.1' },
  vlanField,
  { key: 'is_pool', label: "Pool d'adresses", type: 'checkbox' },
  { key: 'resolve_dns', label: 'Résolution DNS inverse (scans)', type: 'checkbox' },
]
const submitEdit = (payload: Record<string, any>) => api.put(`/network/subnets/${editing.value.id}`, payload)
function edited() {
  editing.value = null
  toast('Enregistré.')
  load()
  emit('changed')
}
async function remove(row: any) {
  if (!(await confirmDialog('Supprimer le sous-réseau', `Supprimer ${row.cidr} et ses ${row.used ?? 0} adresse(s) ?`))) return
  try {
    await api.del(`/network/subnets/${row.id}`)
    toast('Sous-réseau supprimé.')
    load()
    emit('changed')
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}
function saved() {
  adding.value = false
  toast('Sous-réseau créé.')
  load()
  emit('changed')
}
defineExpose({ reload: load, openCreate: () => (adding.value = true) })
</script>

<template>
  <div class="card">
    <div class="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
      <div class="relative">
        <Search :size="14" class="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
        <input v-model="q" class="input w-56 pl-8" placeholder="Nom ou description…" aria-label="Rechercher" />
      </div>
      <select v-if="!siteId" v-model="siteFilter" class="input w-auto" aria-label="Site">
        <option value="">Tous les sites</option>
        <option v-for="s in sites" :key="s.id" :value="s.id">{{ siteLabel(s) }}</option>
      </select>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-surface">
          <tr><th class="th">{{ siteId ? 'Sous-réseau' : 'Groupe › site › sous-réseau' }}</th><th class="th">Nom</th><th class="th">VLAN</th><th class="th">Description</th><th class="th w-64">Utilisation</th><th v-if="manage" class="th w-28" /></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <template v-for="r in rows" :key="r.key">
            <tr v-if="r.kind !== 'subnet'" class="cursor-pointer select-none hover:bg-slate-100" :class="r.kind === 'group' ? 'bg-slate-100/70' : 'bg-slate-50/60'" @click="toggle(r.key)">
              <td :colspan="manage ? 6 : 5" class="td" :style="{ paddingLeft: 12 + r.depth * 22 + 'px' }">
                <span class="inline-flex items-center gap-1.5">
                  <component :is="collapsed.has(r.key) ? ChevronRight : ChevronDown" :size="14" class="text-slate-400" />
                  <FolderTree v-if="r.kind === 'group'" :size="14" class="text-amber-500" />
                  <MapPin v-else :size="14" class="text-amber-500" />
                  <RouterLink v-if="r.kind === 'site'" :to="`/sites/${r.row.id}`" class="font-medium text-amber-500 hover:underline" @click.stop>{{ siteLabel(r.row) }}</RouterLink>
                  <span v-else class="font-semibold">{{ r.row.name }}</span>
                  <span class="badge bg-slate-200 text-slate-600">{{ r.count }}</span>
                </span>
              </td>
            </tr>
            <tr v-else class="hover:bg-slate-50">
              <td class="td font-mono" :style="{ paddingLeft: 12 + r.depth * 22 + 'px' }">
                <RouterLink :to="`/network/subnets/${r.row.id}`" class="text-brand-600 hover:underline">{{ r.row.cidr }}</RouterLink>
                <span v-if="r.row.is_pool" class="badge ml-2 bg-sky-100 text-sky-800">pool</span>
              </td>
              <td class="td">{{ r.row.name }}</td>
              <td class="td">{{ vlanLabel(r.row.vlan) }}</td>
              <td class="td text-slate-500">{{ r.row.description }}</td>
              <td class="td"><UsageBar :percent="percentUsed(r.row.version, r.row.mask, r.row.used)" :label="`${r.row.used} / ${fmtTotal(r.row.version, r.row.mask)}`" /></td>
              <td v-if="manage" class="td whitespace-nowrap text-right">
                <button v-if="auth.can('change', 'subnet')" class="btn-default btn-sm" aria-label="Modifier" title="Modifier" @click="editing = r.row"><Pencil :size="12" /></button>
                <button v-if="auth.can('delete', 'subnet')" class="btn-danger btn-sm ml-1" aria-label="Supprimer" title="Supprimer" @click="remove(r.row)"><Trash2 :size="12" /></button>
              </td>
            </tr>
          </template>
          <tr v-if="!rows.length"><td :colspan="manage ? 6 : 5" class="td py-8 text-center text-slate-400">Aucun sous-réseau.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
  <FormModal v-if="editing" title="Modifier le sous-réseau" :fields="editFields" :initial="editing" :submit="submitEdit" @close="editing = null" @saved="edited" />
  <FormModal v-if="adding" title="Ajouter un sous-réseau" :fields="fields" :initial="{ is_pool: false }" :submit="submit" @close="adding = false" @saved="saved" />
</template>
