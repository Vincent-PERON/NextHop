<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ChevronsRight, CircleCheck, Gauge, House, Network, Pencil, Route, Scissors, Tag, Trash2, Wand2, X } from 'lucide-vue-next'
import { api, ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import CrudTable from '@/components/CrudTable.vue'
import FormModal, { type Field } from '@/components/FormModal.vue'
import UsageBar from '@/components/UsageBar.vue'
import SubnetMap from '@/components/subnet/SubnetMap.vue'
import SubnetSplit from '@/components/subnet/SubnetSplit.vue'
import SubnetChangelog from '@/components/subnet/SubnetChangelog.vue'
import ScanMenu from '@/components/subnet/ScanMenu.vue'
import ScanPanel from '@/components/subnet/ScanPanel.vue'
import ScanHistory from '@/components/subnet/ScanHistory.vue'
import MacVendorIcon from '@/components/MacVendorIcon.vue'
import NoteIcon from '@/components/NoteIcon.vue'
import { useScan } from '@/composables/useScan'
import { vlanField, vlanLabel as fmtVlan } from '@/composables/vlanField'
import { stateLabels, stateClasses, fmtDate, siteLabel } from '@/composables/useIp'
import { confirmDialog, toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'
import { customFormFields, customInitial, formatCustomValue, splitCustomPayload, CF_PREFIX, type CustomFieldDef } from '@/composables/customFields'

const props = defineProps<{ id: string }>()
const route = useRoute()
const router = useRouter()
const auth = useAuth()

const subnet = ref<any>(null)
const tab = ref<'addresses' | 'changelog'>('addresses')
const splitting = ref(false)
const changelog = ref<InstanceType<typeof SubnetChangelog> | null>(null)
const showHistory = ref(false)
const editing = ref(false)
const table = ref<InstanceType<typeof CrudTable> | null>(null)
const map = ref<InstanceType<typeof SubnetMap> | null>(null)
const tableKey = ref(0)

async function load() {
  subnet.value = await api.get(`/subnets/${props.id}`)
}
const scan = useScan(() => props.id, () => refreshAll())
const customDefs = ref<CustomFieldDef[]>([])
onMounted(async () => {
  await load()
  if (auth.can('view', 'ip_address')) customDefs.value = await api.get<CustomFieldDef[]>('/custom-fields/definitions').catch(() => [])
  if (auth.can('scan', 'subnet')) scan.resume()
})
watch(() => props.id, () => { tab.value = 'addresses'; tableKey.value++; scan.reset(); load().then(() => scan.resume()) })

async function refreshAll() {
  await load()
  table.value?.reload()
  map.value?.reload()
  changelog.value?.reload()
}

const baseFields: Field[] = [
  { key: 'ip', label: 'Adresse IP', required: true, maxlength: 45 },
  { key: 'hostname', label: "Nom d'hôte", maxlength: 253 },
  { key: 'description', label: 'Description', maxlength: 200 },
  { key: 'mac', label: 'Adresse MAC', maxlength: 17, help: 'aa:bb:cc:dd:ee:ff' },
  { key: 'owner', label: 'Propriétaire', maxlength: 100 },
  { key: 'state', label: 'État', type: 'select', required: true, options: Object.entries(stateLabels).map(([value, label]) => ({ value, label })) },
  { key: 'device_id', label: 'Équipement', type: 'select', optionsFrom: { resource: 'devices', label: (r) => r.name ?? `#${r.id}` } },
  { key: 'exclude_ping', label: 'Exclure des scans ping', type: 'checkbox' },
  { key: 'note', label: 'Note', type: 'textarea', maxlength: 2000 },
]
const baseColumns = [
  { key: 'ip', label: 'Adresse IP' }, { key: 'hostname', label: "Nom d'hôte" }, { key: 'description', label: 'Description' },
  { key: 'mac', label: 'MAC' }, { key: 'owner', label: 'Propriétaire' }, { key: 'state', label: 'État' }, { key: 'note', label: 'Note' }, { key: 'last_seen', label: 'Dernière détection' },
]
// Champs personnalisés : dans le formulaire (avant la note) et, s'ils sont « visibles », en colonnes du tableau
const fields = computed<Field[]>(() => {
  const note = baseFields.filter((f) => f.key === 'note')
  return [...baseFields.filter((f) => f.key !== 'note'), ...customFormFields(customDefs.value), ...note]
})
const columns = computed(() => [
  ...baseColumns,
  ...customDefs.value.filter((d) => d.visible).map((d) => ({ key: CF_PREFIX + d.name, label: d.label, render: (r: any) => formatCustomValue(d, r.custom_fields?.[d.name]) })),
])
const rowForEdit = (row: any) => ({ ...row, ...customInitial(customDefs.value, row.custom_fields) })
const nf = (v: string | number) => (typeof v === 'number' ? v : BigInt(v)).toLocaleString('fr-FR')
const vlanLabel = computed(() => fmtVlan(subnet.value?.vlan) || null)
const highlight = computed(() => String(route.query.ip ?? ''))

async function firstFree() {
  const r = await api.get(`/subnets/${props.id}/free`, { count: 1 })
  if (!r.free.length) return toast('Aucune adresse libre.', 'error')
  table.value?.openCreate({ ip: r.free[0], state: 'active' })
}
function pickFree(ip: string) {
  table.value?.openCreate({ ip, state: 'active' })
}

const editFields: Field[] = [
  { key: 'name', label: 'Nom', maxlength: 100 },
  { key: 'description', label: 'Description', maxlength: 200, wide: true },
  { key: 'gateway', label: 'Passerelle (gateway)', maxlength: 45, help: 'Adresse utilisable du sous-réseau, ex. 10.0.0.1' },
  vlanField,
  { key: 'is_pool', label: "Pool d'adresses", type: 'checkbox' },
  { key: 'resolve_dns', label: 'Résolution DNS inverse (scans)', type: 'checkbox' },
  { key: 'scan_device_id', label: 'Équipement de découverte SNMP', type: 'select', optionsFrom: { resource: 'snmp-devices/options', label: (r) => `${r.name} (${r.host})` }, help: "Équipement dont la table ARP sera lue. À créer dans Administration › IPAM › Équipements de découverte SNMP." },
]

async function remove() {
  if (!(await confirmDialog('Supprimer le sous-réseau', `Supprimer ${subnet.value.cidr} et ses ${subnet.value.usage.used} adresse(s) ?`))) return
  try {
    await api.del(`/subnets/${props.id}`)
    toast('Sous-réseau supprimé.')
    router.push(`/sites/${subnet.value.site_id}`)
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}

/** Couleurs de la carte « Utilisation » : mêmes seuils que la barre (70 % / 90 %). */
const usageAccent = (p: number) =>
  p >= 90
    ? { border: 'border-l-red-500', icon: 'bg-red-50 text-red-600', text: 'text-red-700' }
    : p >= 70
      ? { border: 'border-l-amber-500', icon: 'bg-amber-50 text-amber-600', text: 'text-amber-700' }
      : { border: 'border-l-brand-500', icon: 'bg-brand-50 text-brand-600', text: 'text-brand-700' }
</script>

<template>
  <template v-if="subnet">
    <PageHeader :title="subnet.cidr" :subtitle="[subnet.name, subnet.description].filter(Boolean).join(' — ')">
      <template #breadcrumb>
        <nav class="mb-2 flex flex-wrap items-center gap-1.5 text-sm text-slate-500" aria-label="Fil d'Ariane">
          <RouterLink to="/network/subnets" class="text-slate-600 hover:text-slate-900" aria-label="Sous-réseaux"><House :size="16" /></RouterLink>
          <ChevronsRight :size="14" class="text-slate-400" />
          <RouterLink :to="`/sites/${subnet.site_id}`" class="hover:text-slate-900">{{ siteLabel(subnet.site) }}</RouterLink>
          <ChevronsRight :size="14" class="text-slate-400" /><span class="font-mono text-slate-700">{{ subnet.cidr }}</span>
        </nav>
      </template>
      <ScanMenu v-if="auth.can('scan', 'subnet')" :busy="scan.active.value" :ipv6="subnet.version === 6" @start="scan.start" @history="scan.loadHistory().then(() => (showHistory = true))" />
      <button v-if="auth.can('split', 'subnet')" class="btn-default" @click="splitting = true"><Scissors :size="14" /> Découper</button>
      <button v-if="auth.can('change', 'subnet')" class="btn-default" @click="editing = true"><Pencil :size="14" /> Modifier</button>
      <button v-if="auth.can('delete', 'subnet')" class="btn-danger" @click="remove"><Trash2 :size="14" /> Supprimer</button>
    </PageHeader>

    <section class="card mb-4 p-4" aria-labelledby="usage-title">
      <div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="usage-title" class="font-semibold">Subnet Usage</h2>
        <span class="text-xs text-slate-400">IPv{{ subnet.version }} · plage utilisable <span class="font-mono">{{ subnet.usage.first }}</span> → <span class="font-mono">{{ subnet.usage.last }}</span></span>
      </div>
      <UsageBar :percent="subnet.usage.percent" :label="`${subnet.usage.percent.toFixed(1)} %`" />
      <dl class="mt-4 grid gap-3 sm:grid-cols-3">
        <div class="flex items-center gap-3 rounded-lg border border-slate-200 border-l-4 border-l-slate-500 bg-white px-4 py-3 shadow-sm">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><Network :size="16" /></span>
          <div><dt class="text-xs font-medium uppercase tracking-wide text-slate-500">IP utilisées</dt><dd class="text-lg font-bold leading-tight text-slate-900">{{ nf(subnet.usage.used) }}</dd></div>
        </div>
        <div class="flex items-center gap-3 rounded-lg border border-slate-200 border-l-4 border-l-green-500 bg-white px-4 py-3 shadow-sm">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-600"><CircleCheck :size="16" /></span>
          <div><dt class="text-xs font-medium uppercase tracking-wide text-slate-500">IP libres</dt><dd class="text-lg font-bold leading-tight text-green-700">{{ nf(subnet.usage.free) }}</dd></div>
        </div>
        <div class="flex items-center gap-3 rounded-lg border border-slate-200 border-l-4 bg-white px-4 py-3 shadow-sm" :class="usageAccent(subnet.usage.percent).border">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" :class="usageAccent(subnet.usage.percent).icon"><Gauge :size="16" /></span>
          <div><dt class="text-xs font-medium uppercase tracking-wide text-slate-500">Utilisation</dt><dd class="text-lg font-bold leading-tight" :class="usageAccent(subnet.usage.percent).text">{{ subnet.usage.percent.toFixed(1) }} %</dd></div>
        </div>
      </dl>
      <dl class="mt-3 grid gap-3 sm:grid-cols-2">
        <div class="flex items-center gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700"><Route :size="16" /></span>
          <div><dt class="text-xs font-medium uppercase tracking-wide text-brand-700">Passerelle</dt><dd class="font-mono text-lg font-bold leading-tight text-slate-900">{{ subnet.gateway ?? '—' }}</dd></div>
        </div>
        <div class="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><Tag :size="16" /></span>
          <div><dt class="text-xs font-medium uppercase tracking-wide text-slate-500">VLAN</dt><dd class="text-sm font-semibold leading-tight text-slate-900">{{ vlanLabel ?? '—' }}</dd></div>
        </div>
      </dl>
    </section>

    <ScanPanel v-if="scan.current.value" :scan="scan.current.value" :elapsed="scan.elapsed.value" @close="scan.close()" @imported="refreshAll" />
    <ScanHistory v-if="showHistory" :scans="scan.history.value" @close="showHistory = false" @open="(id) => { showHistory = false; scan.open(id) }" />

    <p v-if="!auth.can('view', 'ip_address')" class="card p-4 text-sm text-slate-600">Vous n'avez pas l'autorisation de consulter les adresses IP de ce sous-réseau.</p>
    <template v-else>
    <div class="mb-3 flex gap-1 border-b border-slate-200">
      <button v-for="t in [{ k: 'addresses', l: 'Adresses IP' }, { k: 'changelog', l: 'Changelog' }]" :key="t.k"
        class="-mb-px border-b-2 px-4 py-2 text-sm font-medium" :class="tab === t.k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'" @click="tab = t.k as any">{{ t.l }}</button>
    </div>

    <div v-show="tab === 'addresses'">
      <CrudTable :key="tableKey" ref="table" resource="ip-addresses" perm="ip_address" noun="une adresse IP" sort="address" :columns="columns" :fields="fields" :transform-for-edit="rowForEdit" :transform-payload="splitCustomPayload" :fixed-query="{ subnet_id: subnet.id }" :defaults="{ state: 'active' }"
        :filters="[{ param: 'state', label: 'État', options: Object.entries(stateLabels).map(([value, label]) => ({ value, label })) }]" :initial-q="highlight" @changed="() => { load(); map?.reload(); changelog?.reload() }">
        <template #toolbar><button v-if="auth.can('add', 'ip_address')" class="btn-add" @click="firstFree"><Wand2 :size="14" /> Première IP libre</button></template>
        <template #cell-ip="{ row }"><span class="font-mono" :class="row.ip === highlight ? 'rounded bg-yellow-100 px-1' : ''">{{ row.ip }}</span></template>
        <template #cell-state="{ row }"><span class="badge" :class="stateClasses[row.state]">{{ stateLabels[row.state] }}</span></template>
        <template #cell-mac="{ row }">
          <span v-if="row.mac" class="inline-flex items-center gap-1 font-mono">{{ row.mac }}<MacVendorIcon :mac="row.mac" /></span>
          <span v-else>—</span>
        </template>
        <template #cell-note="{ row }">
          <NoteIcon v-if="row.note" :note="row.note" />
          <span v-else>—</span>
        </template>
        <template #cell-last_seen="{ row }">{{ fmtDate(row.last_seen) }}</template>
      </CrudTable>
      <h2 class="mb-2 mt-6 font-semibold">Carte des adresses IP</h2>
      <SubnetMap ref="map" :subnet-id="subnet.id" @pick-free="pickFree" />
    </div>
    <SubnetChangelog v-show="tab === 'changelog'" ref="changelog" :subnet-id="subnet.id" :custom-fields="customDefs" />
    </template>

    <div v-if="splitting" class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-24" role="dialog" aria-modal="true" @keydown.esc="splitting = false">
      <div class="w-full max-w-xl">
        <div class="mb-2 flex justify-end"><button class="rounded bg-surface p-1 text-slate-500 hover:text-slate-800" aria-label="Fermer" @click="splitting = false"><X :size="18" /></button></div>
        <SubnetSplit :subnet="subnet" />
      </div>
    </div>

    <FormModal v-if="editing" title="Modifier le sous-réseau" :fields="editFields" :initial="subnet" :submit="(p) => api.put(`/subnets/${id}`, p)" @close="editing = false" @saved="() => { editing = false; toast('Enregistré.'); load() }" />
  </template>
</template>
