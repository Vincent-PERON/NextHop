<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ChevronRight, MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-vue-next'
import { api, ApiError, listAll } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import FormModal, { type Field } from '@/components/FormModal.vue'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'

const auth = useAuth()
const rows = ref<any[]>([])
const error = ref('')
const q = ref('')
const collapsed = ref(new Set<string>())
const editing = ref<null | { row: any | null }>(null)

async function load() {
  error.value = ''
  try {
    rows.value = await listAll('sda-numbers', { sort: 'number' })
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Chargement impossible.'
  }
}
onMounted(load)

const fields: Field[] = [
  { key: 'site_id', label: 'Site', type: 'select', required: true, optionsFrom: { resource: 'sites', label: (r) => r.name } },
  { key: 'number', label: 'Numéro (ou début de plage)', required: true, maxlength: 30, help: 'Ex. 04 72 00 00 00 ou +33 4 72 00 00 00' },
  { key: 'range_end', label: 'Fin de plage (facultatif)', maxlength: 30, help: 'Pour un bloc de SDA consécutifs : même nombre de chiffres que le début.' },
  { key: 'label', label: 'Libellé (facultatif)', maxlength: 150, help: 'Ex. Accueil, Standard, Service comptabilité…' },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
]

interface Node { key: string; type: 'group' | 'row'; site?: string; count?: number; row?: any }
const filtering = computed(() => !!q.value.trim())
const nodes = computed<Node[]>(() => {
  const term = q.value.trim().toLowerCase()
  const digits = term.replace(/\D/g, '')
  const matches = (r: any) =>
    !term ||
    [r.number, r.range_end, r.label, r.description, r.site?.name].some((v) => String(v ?? '').toLowerCase().includes(term)) ||
    (!!digits && [r.number, r.range_end].some((v) => String(v ?? '').replace(/\D/g, '').includes(digits)))
  const bySite = new Map<string, any[]>()
  for (const r of rows.value.filter(matches)) {
    const name = r.site?.name ?? 'Sans site'
    if (!bySite.has(name)) bySite.set(name, [])
    bySite.get(name)!.push(r)
  }
  const out: Node[] = []
  for (const name of [...bySite.keys()].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))) {
    const list = bySite.get(name)!.sort((a, b) => String(a.number).localeCompare(String(b.number), 'fr', { numeric: true }))
    out.push({ key: 'g' + name, type: 'group', site: name, count: list.length })
    if (!collapsed.value.has('g' + name) || filtering.value) for (const r of list) out.push({ key: 'r' + r.id, type: 'row', row: r })
  }
  return out
})
const toggle = (key: string) => (collapsed.value.has(key) ? collapsed.value.delete(key) : collapsed.value.add(key))

const range = (r: any) => (r.range_end ? `${r.number} → ${r.range_end}` : r.number)

async function remove(row: any) {
  if (!(await confirmDialog('Supprimer le SDA', `Supprimer « ${range(row)} » ? Cette action est irréversible.`))) return
  try {
    await api.del(`/sda-numbers/${row.id}`)
    toast('Supprimé.')
    load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.')
  }
}
const submit = (p: Record<string, any>) => (editing.value?.row ? api.put(`/sda-numbers/${editing.value.row.id}`, p) : api.post('/sda-numbers', p))
</script>

<template>
  <PageHeader title="SDA" subtitle="Numéros de sélection directe à l'arrivée, par site.">
    <button v-if="auth.can('add', 'sda_number')" class="btn-add" @click="editing = { row: null }"><Plus :size="14" /> Ajouter un SDA</button>
  </PageHeader>

  <div class="card">
    <div class="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
      <div class="relative">
        <Search :size="14" class="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
        <input v-model="q" class="input w-64 pl-8" placeholder="Numéro, libellé, site…" aria-label="Rechercher un SDA" />
      </div>
    </div>
    <p v-if="error" class="p-4 text-sm text-red-700" role="alert">{{ error }}</p>
    <div class="overflow-x-auto">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-surface">
          <tr><th class="th">Numéro / plage</th><th class="th">Libellé</th><th class="th">Description</th><th class="th w-24" /></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="n in nodes" :key="n.key" class="hover:bg-slate-50" :class="n.type === 'group' ? 'bg-slate-50/60' : ''">
            <template v-if="n.type === 'group'">
              <td colspan="3" class="td">
                <button type="button" class="inline-flex items-center gap-1.5 text-left" :aria-expanded="!collapsed.has(n.key)" @click="toggle(n.key)">
                  <ChevronRight :size="14" class="text-slate-400 transition-transform" :class="collapsed.has(n.key) ? '' : 'rotate-90'" />
                  <MapPin :size="14" class="text-brand-500" />
                  <span class="font-semibold">{{ n.site }}</span>
                  <span class="badge bg-slate-100 text-slate-700">{{ n.count }} SDA</span>
                </button>
              </td>
              <td class="td" />
            </template>
            <template v-else>
              <td class="td font-mono font-medium" style="padding-left: 34px">{{ range(n.row) }}</td>
              <td class="td">{{ n.row.label ?? '' }}</td>
              <td class="td text-slate-600">{{ n.row.description ?? '' }}</td>
              <td class="td">
                <div class="flex justify-end gap-1">
                  <button v-if="auth.can('change', 'sda_number')" class="btn-default btn-sm" aria-label="Modifier" @click="editing = { row: n.row }"><Pencil :size="12" /></button>
                  <button v-if="auth.can('delete', 'sda_number')" class="btn-danger btn-sm" aria-label="Supprimer" @click="remove(n.row)"><Trash2 :size="12" /></button>
                </div>
              </td>
            </template>
          </tr>
          <tr v-if="!nodes.length"><td colspan="4" class="td text-center text-slate-500">Aucun SDA.</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <FormModal
    v-if="editing"
    :title="editing.row ? 'Modifier le SDA' : 'Ajouter un SDA'"
    :fields="fields"
    :initial="editing.row ?? {}"
    :submit="submit"
    @close="editing = null"
    @saved="() => { editing = null; toast('Enregistré.'); load() }"
  />
</template>
