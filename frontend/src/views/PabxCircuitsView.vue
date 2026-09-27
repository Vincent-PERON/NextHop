<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ChevronRight, Info, NotebookTabs, Pencil, Plus, RadioTower, Search, Trash2, X } from 'lucide-vue-next'
import { api, ApiError, listAll } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'

const auth = useAuth()

// Type d'équipement terminal : détermine l'icône (carnet pour les téléphones / borne DECT) et le regroupement de la liste.
const EQUIPMENT_TYPES = ['analog_phone', 'digital_phone', 'ibs_beacon'] as const
type EquipmentType = (typeof EQUIPMENT_TYPES)[number]
const equipmentLabels: Record<EquipmentType, string> = {
  analog_phone: 'Téléphone analogique',
  digital_phone: 'Téléphone numérique',
  ibs_beacon: 'Borne IBS',
}
const equipmentIcon = (t: EquipmentType) => (t === 'ibs_beacon' ? RadioTower : NotebookTabs)

const rows = ref<any[]>([])
const error = ref('')
const q = ref('')
const collapsed = ref(new Set<string>())

async function load() {
  error.value = ''
  try {
    rows.value = await listAll('pabx-circuits', { sort: 'name' })
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Chargement impossible.'
  }
}
onMounted(() => load())

const chain = (row: any) => (row.hops?.length ? row.hops.map((h: any) => `${h.rack_label}/${h.port}`).join(' → ') : '—')

// Regroupement par type d'équipement, façon arborescence Sites & groupes / Baies (en-tête pliable + compteur).
const filtering = computed(() => !!q.value.trim())
interface Node { key: string; type: 'group' | 'row'; equipmentType?: EquipmentType; row?: any; count?: number }
const nodes = computed<Node[]>(() => {
  const term = q.value.trim().toLowerCase()
  const matches = (r: any) => !term || String(r.name).toLowerCase().includes(term)
  const byType = new Map<EquipmentType, any[]>()
  for (const t of EQUIPMENT_TYPES) byType.set(t, [])
  for (const r of rows.value.filter(matches).sort((a, b) => String(a.name).localeCompare(String(b.name), 'fr', { numeric: true }))) {
    byType.get(r.equipment_type as EquipmentType)?.push(r)
  }
  const out: Node[] = []
  for (const t of EQUIPMENT_TYPES) {
    const list = byType.get(t) ?? []
    if (filtering.value && !list.length) continue
    out.push({ key: 'group' + t, type: 'group', equipmentType: t, count: list.length })
    if (!collapsed.value.has('group' + t)) for (const r of list) out.push({ key: 'row' + r.id, type: 'row', equipmentType: t, row: r })
  }
  return out
})
const toggle = (key: string) => (collapsed.value.has(key) ? collapsed.value.delete(key) : collapsed.value.add(key))

// ---- infobulle de note : au clic (pas au survol, qui se confondait avec le survol de la ligne), une seule ouverte à la fois
const openNote = ref<number | null>(null)
function toggleNote(id: number, e: MouseEvent) {
  e.stopPropagation()
  openNote.value = openNote.value === id ? null : id
}
function onDocClick() {
  openNote.value = null
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

// ---- formulaire (création / modification) : les rocades sont une liste ouverte, ajoutée/retirée librement.
// Baie et port sont de simples champs texte, saisis à la volée, sans lien ni vérification avec l'inventaire des baies.
interface HopRow { rackLabel: string; port: string }
const editing = ref<null | { id: number | null }>(null)
const form = reactive<{ name: string; pabx_port: string; endpoint_label: string; description: string; equipment_type: EquipmentType; hops: HopRow[] }>({
  name: '', pabx_port: '', endpoint_label: '', description: '', equipment_type: 'analog_phone', hops: [],
})
const errors = ref<Record<string, string>>({})
const globalError = ref('')
const busy = ref(false)

function openCreate() {
  Object.assign(form, { name: '', pabx_port: '', endpoint_label: '', description: '', equipment_type: 'analog_phone', hops: [{ rackLabel: '', port: '' }] })
  errors.value = {}
  globalError.value = ''
  editing.value = { id: null }
}
function openEdit(row: any) {
  Object.assign(form, {
    name: row.name,
    pabx_port: row.pabx_port,
    endpoint_label: row.endpoint_label ?? '',
    description: row.description ?? '',
    equipment_type: row.equipment_type,
    hops: row.hops?.length ? row.hops.map((h: any) => ({ rackLabel: h.rack_label, port: h.port })) : [{ rackLabel: '', port: '' }],
  })
  errors.value = {}
  globalError.value = ''
  editing.value = { id: row.id }
}
function addHop() {
  form.hops.push({ rackLabel: '', port: '' })
}
function removeHop(i: number) {
  form.hops.splice(i, 1)
}

async function submit() {
  errors.value = {}
  globalError.value = ''
  busy.value = true
  const payload = {
    name: form.name.trim() || null,
    pabx_port: form.pabx_port.trim() || null,
    endpoint_label: form.endpoint_label.trim() || null,
    description: form.description.trim() || null,
    equipment_type: form.equipment_type,
    hops: form.hops.filter((h) => h.rackLabel.trim() && h.port.trim()).map((h) => ({ rack_label: h.rackLabel.trim(), port: h.port.trim() })),
  }
  try {
    if (editing.value?.id) await api.put(`/pabx-circuits/${editing.value.id}`, payload)
    else await api.post('/pabx-circuits', payload)
    editing.value = null
    toast('Enregistré.')
    load()
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = e.fieldErrors
      globalError.value = e.message
    } else globalError.value = 'Erreur inattendue.'
  } finally {
    busy.value = false
  }
}

async function remove(row: any) {
  if (!(await confirmDialog('Supprimer l\'équipement', `Supprimer « ${row.name} » ? Cette action est irréversible.`))) return
  try {
    await api.del(`/pabx-circuits/${row.id}`)
    toast('Supprimé.')
    load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}
</script>

<template>
  <PageHeader title="Équipements PABX" subtitle="Rocades téléphoniques : du port du PABX jusqu'à la prise murale, en passant par une ou plusieurs baies de brassage.">
    <button v-if="auth.can('add', 'pabx_circuit')" class="btn-add" @click="openCreate"><Plus :size="14" /> Ajouter un équipement</button>
  </PageHeader>

  <div class="card">
    <div class="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
      <div class="relative">
        <Search :size="14" class="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
        <input v-model="q" class="input w-56 pl-8" placeholder="Rechercher un équipement…" aria-label="Rechercher un équipement" />
      </div>
    </div>
    <p v-if="error" class="p-4 text-sm text-red-600">{{ error }}</p>
    <div class="overflow-x-auto">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-slate-50">
          <tr><th class="th">Nom</th><th class="th">Port PABX</th><th class="th">Rocades</th><th class="th">Terminaison</th><th class="th">Note</th><th class="th w-24" /></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="n in nodes" :key="n.key" class="hover:bg-slate-50" :class="n.type === 'group' ? 'bg-slate-50/60' : ''">
            <template v-if="n.type === 'group'">
              <td colspan="5" class="td">
                <button type="button" class="inline-flex items-center gap-1.5 text-left" :aria-expanded="!collapsed.has(n.key)" @click="toggle(n.key)">
                  <ChevronRight :size="14" class="text-slate-400 transition-transform" :class="collapsed.has(n.key) ? '' : 'rotate-90'" />
                  <component :is="equipmentIcon(n.equipmentType!)" :size="14" class="text-brand-500" />
                  <span class="font-semibold">{{ equipmentLabels[n.equipmentType!] }}</span>
                  <span class="badge bg-slate-100 text-slate-700">{{ n.count }} {{ n.count === 1 ? 'équipement' : 'équipements' }}</span>
                </button>
              </td>
              <td class="td" />
            </template>
            <template v-else>
              <td class="td font-medium" style="padding-left: 34px">
                <component :is="equipmentIcon(n.equipmentType!)" :size="14" class="mr-1.5 inline text-brand-500" />{{ n.row.name }}
              </td>
              <td class="td font-mono">{{ n.row.pabx_port }}</td>
              <td class="td font-mono text-slate-600">{{ chain(n.row) }}</td>
              <td class="td text-slate-500">{{ n.row.endpoint_label ?? '—' }}</td>
              <td class="td">
                <span v-if="n.row.description" class="relative inline-flex">
                  <button type="button" class="text-slate-400 hover:text-brand-600" aria-label="Voir la note" @click="toggleNote(n.row.id, $event)">
                    <Info :size="16" />
                  </button>
                  <span
                    v-if="openNote === n.row.id"
                    class="absolute left-1/2 top-full z-20 mt-1.5 w-max max-w-xs -translate-x-1/2 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg"
                    @click.stop
                  >{{ n.row.description }}</span>
                </span>
                <span v-else class="text-slate-300">—</span>
              </td>
              <td class="td whitespace-nowrap text-right">
                <button v-if="auth.can('change', 'pabx_circuit')" class="btn-default btn-sm" aria-label="Modifier" @click="openEdit(n.row)"><Pencil :size="12" /></button>
                <button v-if="auth.can('delete', 'pabx_circuit')" class="btn-danger btn-sm ml-1" aria-label="Supprimer" @click="remove(n.row)"><Trash2 :size="12" /></button>
              </td>
            </template>
          </tr>
          <tr v-if="!nodes.length"><td colspan="6" class="td py-8 text-center text-slate-400">{{ filtering ? 'Aucun équipement ne correspond.' : 'Aucun équipement.' }}</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <div v-if="editing" class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12" role="dialog" aria-modal="true" @keydown.esc="editing = null">
    <form class="card w-full max-w-2xl" @submit.prevent="submit">
      <div class="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 class="text-base font-semibold">{{ editing.id ? 'Modifier l\'équipement' : 'Ajouter un équipement' }}</h2>
        <button type="button" class="text-slate-400 hover:text-slate-700" aria-label="Fermer" @click="editing = null"><X :size="18" /></button>
      </div>

      <div class="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
        <p v-if="globalError" class="col-span-full rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ globalError }}</p>

        <div>
          <label class="label" for="pc-name">Nom<span class="text-red-500"> *</span></label>
          <input id="pc-name" v-model="form.name" class="input" maxlength="150" required />
          <p v-if="errors.name" class="mt-1 text-xs text-red-600">{{ errors.name }}</p>
        </div>
        <div>
          <label class="label" for="pc-port">Port PABX<span class="text-red-500"> *</span></label>
          <input id="pc-port" v-model="form.pabx_port" class="input font-mono" maxlength="50" placeholder="2/1/4" required />
          <p v-if="errors.pabx_port" class="mt-1 text-xs text-red-600">{{ errors.pabx_port }}</p>
        </div>
        <div class="sm:col-span-2">
          <label class="label" for="pc-equipment">Type d'équipement<span class="text-red-500"> *</span></label>
          <select id="pc-equipment" v-model="form.equipment_type" class="input">
            <option v-for="t in EQUIPMENT_TYPES" :key="t" :value="t">{{ equipmentLabels[t] }}</option>
          </select>
          <p v-if="errors.equipment_type" class="mt-1 text-xs text-red-600">{{ errors.equipment_type }}</p>
        </div>
        <div class="sm:col-span-2">
          <label class="label">Rocades (dans l'ordre, du PABX vers la prise)</label>
          <div class="space-y-2 rounded-lg border border-slate-200 p-3">
            <div v-for="(h, i) in form.hops" :key="i" class="flex items-center gap-2">
              <span class="w-5 shrink-0 text-center text-xs text-slate-400">{{ i + 1 }}</span>
              <input v-model="h.rackLabel" class="input" maxlength="100" placeholder="Baie (ex. A)" aria-label="Baie" autocomplete="off" />
              <input v-model="h.port" class="input font-mono" maxlength="50" placeholder="Port (ex. 23)" aria-label="Port" />
              <button type="button" class="btn-danger btn-sm shrink-0" aria-label="Retirer cette rocade" @click="removeHop(i)"><Trash2 :size="12" /></button>
            </div>
            <button type="button" class="btn-default btn-sm" @click="addHop"><Plus :size="12" /> Ajouter une rocade</button>
          </div>
          <p v-if="errors.hops" class="mt-1 text-xs text-red-600">{{ errors.hops }}</p>
        </div>

        <div class="sm:col-span-2">
          <label class="label" for="pc-endpoint">Terminaison (prise murale)</label>
          <input id="pc-endpoint" v-model="form.endpoint_label" class="input" maxlength="150" placeholder="Bureau 210" />
        </div>

        <div class="sm:col-span-2">
          <label class="label" for="pc-description">Note</label>
          <textarea id="pc-description" v-model="form.description" class="input" rows="3" maxlength="2000" />
        </div>
      </div>

      <div class="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <button type="button" class="btn-default" @click="editing = null">Annuler</button>
        <button type="submit" class="btn-primary" :disabled="busy">{{ busy ? 'Enregistrement…' : 'Enregistrer' }}</button>
      </div>
    </form>
  </div>
</template>
