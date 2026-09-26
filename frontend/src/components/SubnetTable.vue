<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Plus, Search } from 'lucide-vue-next'
import { api, listAll } from '@/api/client'
import FormModal, { type Field } from '@/components/FormModal.vue'
import UsageBar from '@/components/UsageBar.vue'
import { percentUsed, fmtTotal } from '@/composables/subnetMath'
import { toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'
import { vlanField, vlanLabel } from '@/composables/vlanField'

const props = defineProps<{ siteId?: number | string; creatable?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const auth = useAuth()

const subnets = ref<any[]>([])
const sites = ref<any[]>([])
const siteFilter = ref<string | number | ''>(props.siteId ?? '')
const q = ref('')
const adding = ref(false)

async function load() {
  const [s, list] = await Promise.all([listAll('sites'), listAll('subnets', { site_id: siteFilter.value || undefined, q: q.value || undefined, sort: 'network_start' })])
  sites.value = s
  subnets.value = list
}
onMounted(load)
let timer: ReturnType<typeof setTimeout>
watch(q, () => { clearTimeout(timer); timer = setTimeout(load, 300) })
watch(siteFilter, load)

const siteName = (id: number) => sites.value.find((s) => s.id === id)?.name ?? ''

// Plus d'imbrication (les sous-réseaux ne se chevauchent jamais) : liste triée par site, version, adresse
const rows = computed(() =>
  [...subnets.value]
    .sort((a, b) => a.site_id - b.site_id || a.version - b.version || (BigInt(a.network_start) < BigInt(b.network_start) ? -1 : BigInt(a.network_start) > BigInt(b.network_start) ? 1 : 0))
    .map((s) => ({ s }))
)

const fields = computed<Field[]>(() => [
  ...(props.siteId ? [] : [{ key: 'site_id', label: 'Site', type: 'select', required: true, optionsFrom: { resource: 'sites', label: (r: any) => r.name } } as Field]),
  { key: 'cidr', label: 'Sous-réseau (CIDR)', required: true, help: 'Ex. 10.20.0.0/24 ou 2001:db8::/64. Ne doit chevaucher aucun sous-réseau existant (tous sites confondus).', maxlength: 60 },
  { key: 'name', label: 'Nom', maxlength: 100 },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
  { key: 'gateway', label: 'Passerelle (gateway)', maxlength: 45, help: 'Adresse utilisable du sous-réseau, ex. 10.20.0.1' },
  vlanField,
  { key: 'is_pool', label: 'Pool d\'adresses', type: 'checkbox' },
])
const submit = (payload: Record<string, any>) => api.post('/subnets', { ...payload, site_id: props.siteId ?? payload.site_id })
function saved() {
  adding.value = false
  toast('Sous-réseau créé.')
  load()
  emit('changed')
}
defineExpose({ reload: load })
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
        <option v-for="s in sites" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select>
      <button v-if="creatable && auth.can('add', 'subnet')" class="btn-primary ml-auto" @click="adding = true"><Plus :size="14" /> Ajouter un sous-réseau</button>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-slate-50">
          <tr><th class="th">Sous-réseau</th><th class="th">Nom</th><th v-if="!siteId" class="th">Site</th><th class="th">VLAN</th><th class="th">Description</th><th class="th w-64">Utilisation</th></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="{ s } in rows" :key="s.id" class="hover:bg-slate-50">
            <td class="td font-mono">
              <RouterLink :to="`/subnets/${s.id}`" class="text-brand-600 hover:underline">{{ s.cidr }}</RouterLink>
              <span v-if="s.is_pool" class="badge ml-2 bg-sky-100 text-sky-800">pool</span>
            </td>
            <td class="td">{{ s.name }}</td>
            <td v-if="!siteId" class="td">{{ siteName(s.site_id) }}</td>
            <td class="td">{{ vlanLabel(s.vlan) }}</td>
            <td class="td text-slate-500">{{ s.description }}</td>
            <td class="td"><UsageBar :percent="percentUsed(s.version, s.mask, s.used)" :label="`${s.used} / ${fmtTotal(s.version, s.mask)}`" /></td>
          </tr>
          <tr v-if="!rows.length"><td :colspan="6" class="td py-8 text-center text-slate-400">Aucun sous-réseau.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
  <FormModal v-if="adding" title="Ajouter un sous-réseau" :fields="fields" :initial="{ is_pool: false }" :submit="submit" @close="adding = false" @saved="saved" />
</template>
