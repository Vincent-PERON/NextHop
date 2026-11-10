<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { Download, Search } from 'lucide-vue-next'
import { api, ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import ResultTable, { type Column } from '@/components/ResultTable.vue'
import UsageBar from '@/components/UsageBar.vue'
import { percentUsed, fmtTotal } from '@/composables/subnetMath'
import { stateLabels, stateClasses, siteStatusLabels, rackStatusLabels, deviceStatusLabels, siteLabel } from '@/composables/useIp'
import { formatCustomValue, type CustomFieldDef } from '@/composables/customFields'
import { downloadCsv, toCsv, type CsvSection } from '@/composables/csv'

type Kind = 'subnets' | 'ips' | 'vlans' | 'sites' | 'racks' | 'devices' | 'circuits'
const KINDS: { key: Kind; label: string }[] = [
  { key: 'subnets', label: 'Sous-réseaux' },
  { key: 'ips', label: 'Adresses IP' },
  { key: 'vlans', label: 'VLAN' },
  { key: 'sites', label: 'Sites' },
  { key: 'racks', label: 'Baies' },
  { key: 'devices', label: 'Équipements' },
  { key: 'circuits', label: 'Équipements PABX' },
]

const route = useRoute()
const router = useRouter()

const term = ref(typeof route.query.q === 'string' ? route.query.q : '')
// catégories cochées (toutes par défaut) ; la liste des catégories disponibles vient du serveur, selon les droits
const checked = reactive<Record<string, boolean>>(Object.fromEntries(KINDS.map((k) => [k.key, true])))
const data = ref<any>(null)
const definitions = ref<CustomFieldDef[]>([])
const loading = ref(false)
const error = ref('')

const available = computed<Kind[]>(() => (data.value?.available as Kind[] | undefined) ?? KINDS.map((k) => k.key))
const tooShort = computed(() => (data.value?.query ?? '').length < 2)
const total = computed(() => (data.value ? KINDS.reduce((n, k) => n + (data.value[k.key]?.length ?? 0), 0) : 0))

async function run() {
  const q = typeof route.query.q === 'string' ? route.query.q.trim() : ''
  term.value = q
  const t = typeof route.query.t === 'string' ? route.query.t.split(',') : null
  for (const k of KINDS) checked[k.key] = t ? t.includes(k.key) : true
  loading.value = true
  error.value = ''
  try {
    data.value = await api.get('/search', { q, types: t ? t.join(',') : undefined })
    if (!definitions.value.length && data.value.ips.length) definitions.value = await api.get<CustomFieldDef[]>('/custom-fields/definitions').catch(() => [])
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Recherche impossible.'
    data.value = null
  } finally {
    loading.value = false
  }
}
watch(() => [route.query.q, route.query.t], run, { immediate: true })

function submit() {
  const q = term.value.trim()
  if (q.length < 2) return
  const on = available.value.filter((k) => checked[k])
  // toutes cochées = pas de paramètre `t` (URL plus courte, et les nouvelles catégories sont incluses d'office)
  router.push({ name: 'search', query: { q, ...(on.length && on.length < available.value.length ? { t: on.join(',') } : {}) } })
}

// ---- colonnes
const cidrLink = (r: any) => `/network/subnets/${r.id}`
const columns: Record<string, Column[]> = {
  subnets: [
    { key: 'site_name', label: 'Site' },
    { key: 'cidr', label: 'Sous-réseau' },
    { key: 'name', label: 'Nom' },
    { key: 'description', label: 'Description' },
    { key: 'vlan', label: 'VLAN', text: (r) => (r.vlan ? `${r.vlan.vid} - ${r.vlan.name}` : '') },
    { key: 'gateway', label: 'Passerelle' },
    { key: 'used', label: 'Utilisation', text: (r) => `${r.used} / ${fmtTotal(r.version, r.mask)}` },
  ],
  vlans: [
    { key: 'vid', label: 'VLAN ID' },
    { key: 'name', label: 'Nom' },
    { key: 'description', label: 'Description' },
    { key: 'subnet_count', label: 'Sous-réseaux' },
  ],
  sites: [
    { key: 'name', label: 'Site' },
    { key: 'site_group_name', label: 'Groupe' },
    { key: 'status', label: 'Statut', text: (r) => siteStatusLabels[r.status] ?? r.status },
    { key: 'facility', label: 'Installation' },
    { key: 'description', label: 'Description' },
  ],
  racks: [
    { key: 'name', label: 'Baie' },
    { key: 'site_name', label: 'Site' },
    { key: 'status', label: 'Statut', text: (r) => rackStatusLabels[r.status] ?? r.status },
    { key: 'u_height', label: 'Hauteur', text: (r) => `${r.u_height} U` },
  ],
  devices: [
    { key: 'name', label: 'Équipement' },
    { key: 'kind', label: 'Type' },
    { key: 'role', label: 'Rôle' },
    { key: 'site_name', label: 'Site' },
    { key: 'rack_name', label: 'Baie' },
    { key: 'management_ip', label: 'IP de gestion' },
    { key: 'status', label: 'Statut', text: (r) => deviceStatusLabels[r.status] ?? r.status },
  ],
  circuits: [
    { key: 'name', label: 'Circuit' },
    { key: 'pabx_port', label: 'Port PABX' },
    { key: 'chain', label: 'Rocades' },
    { key: 'endpoint_label', label: 'Terminaison' },
  ],
}
// adresses IP : colonnes natives + champs personnalisés « visibles » (comme dans le tableau du sous-réseau)
const cfCols = computed(() => definitions.value.filter((d) => d.visible))
const ipColumns = computed<Column[]>(() => [
  { key: 'ip', label: 'Adresse IP' },
  { key: 'hostname', label: "Nom d'hôte" },
  { key: 'description', label: 'Description' },
  { key: 'mac', label: 'MAC' },
  { key: 'owner', label: 'Propriétaire' },
  { key: 'state', label: 'État', text: (r) => stateLabels[r.state] ?? r.state },
  ...cfCols.value.map((d) => ({ key: 'cf_' + d.name, label: d.label, text: (r: any) => (r.custom_fields?.[d.name] === undefined ? '' : formatCustomValue(d, r.custom_fields[d.name])) })),
])
const ipGroup = (r: any) => ({
  key: r.subnet_id,
  label: `${r.site_name ?? '—'} :: ${r.subnet_name ? r.subnet_name + ' ' : ''}(${r.subnet_cidr})`,
  to: `/network/subnets/${r.subnet_id}`,
})
const titles: Record<Kind, string> = {
  subnets: 'Résultats (liste des sous-réseaux)',
  ips: 'Résultats (liste des adresses IP)',
  vlans: 'Résultats (liste des VLAN)',
  sites: 'Résultats (liste des sites)',
  racks: 'Résultats (liste des baies)',
  devices: 'Résultats (liste des équipements)',
  circuits: 'Résultats (liste des circuits PABX)',
}
const colsOf = (k: Kind) => (k === 'ips' ? ipColumns.value : columns[k])

// ---- export : toutes les catégories affichées dans un seul fichier
function exportCsv() {
  if (!data.value) return
  const sections: CsvSection[] = []
  for (const k of KINDS) {
    const rows: any[] = data.value[k.key] ?? []
    if (!rows.length) continue
    const cols = colsOf(k.key)
    const isIp = k.key === 'ips'
    sections.push({
      title: titles[k.key],
      headers: [...(isIp ? ['Site', 'Sous-réseau'] : []), ...cols.map((c) => c.label)],
      rows: rows.map((r) => [
        ...(isIp ? [r.site_name, r.subnet_cidr] : []),
        ...cols.map((c) => (c.text ? c.text(r) : r[c.key])),
      ]),
    })
  }
  const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  const safe = (data.value.query as string).replace(/[^\w.-]+/g, '_').slice(0, 40)
  downloadCsv(`nexthop-recherche-${safe}-${stamp}.csv`, toCsv(sections))
}
</script>

<template>
  <PageHeader title="Recherche" subtitle="Cherchez un sous-réseau, une adresse IP (exacte, préfixe ou bloc CIDR), un nom d'hôte, une MAC, un VLAN, un site, une baie, un équipement ou un circuit PABX." />

  <form class="card mb-6 p-4" role="search" @submit.prevent="submit">
    <div class="flex flex-wrap gap-2">
      <input v-model="term" type="search" class="input min-w-64 flex-1" placeholder="192.168.1.1, 10.20., 10.0.0.0/24, srv-web, aa:bb:cc…" minlength="2" maxlength="100" aria-label="Terme recherché" required />
      <button class="btn-primary" :disabled="loading"><Search :size="16" /> Rechercher</button>
    </div>
    <fieldset class="mt-3">
      <legend class="sr-only">Catégories</legend>
      <div class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <label v-for="k in KINDS.filter((x) => available.includes(x.key))" :key="k.key" class="flex items-center gap-2">
          <input v-model="checked[k.key]" type="checkbox" class="h-4 w-4 rounded border-slate-300" /> {{ k.label }}
        </label>
      </div>
    </fieldset>
  </form>

  <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ error }}</p>
  <p v-else-if="loading && !data" class="text-slate-500" role="status">Recherche en cours…</p>

  <template v-else-if="data">
    <p v-if="tooShort" class="text-slate-500">Saisissez au moins 2 caractères.</p>
    <template v-else>
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p class="text-slate-600" role="status">
          <b>{{ total }}</b> résultat{{ total > 1 ? 's' : '' }} pour « <span class="font-mono">{{ data.query }}</span> »
        </p>
        <button class="btn-default" :disabled="!total" @click="exportCsv"><Download :size="14" /> Exporter tous les résultats (CSV)</button>
      </div>

      <p v-if="!total" class="card p-6 text-center text-slate-500">Aucun résultat.</p>

      <template v-for="k in KINDS" :key="k.key">
        <ResultTable
          v-if="data[k.key]?.length"
          :title="titles[k.key]"
          :columns="colsOf(k.key)"
          :rows="data[k.key]"
          :group="k.key === 'ips' ? ipGroup : undefined"
          :truncated="data.truncated?.[k.key]"
          :limit="data.limit"
        >
          <template #cell-cidr="{ row }"><RouterLink :to="cidrLink(row)" class="font-mono font-medium text-brand-600 hover:underline">{{ row.cidr }}</RouterLink></template>
          <template #cell-used="{ row }"><UsageBar class="min-w-40" :percent="percentUsed(row.version, row.mask, row.used)" :label="`${row.used} / ${fmtTotal(row.version, row.mask)}`" /></template>
          <template #cell-ip="{ row }"><RouterLink :to="`/network/subnets/${row.subnet_id}?ip=${row.ip}`" class="font-mono font-medium text-brand-600 hover:underline">{{ row.ip }}</RouterLink></template>
          <template #cell-state="{ row }"><span v-if="row.state" class="badge" :class="stateClasses[row.state]">{{ stateLabels[row.state] ?? row.state }}</span></template>
          <template #cell-vid="{ row }"><span class="font-semibold text-slate-900">{{ row.vid }}</span></template>
          <template #cell-name="{ row }">
            <RouterLink v-if="k.key === 'sites'" :to="`/sites/${row.id}`" class="font-medium text-brand-600 hover:underline">{{ siteLabel(row) }}</RouterLink>
            <RouterLink v-else-if="k.key === 'racks'" :to="`/racks/${row.id}`" class="font-medium text-brand-600 hover:underline">{{ row.name }}</RouterLink>
            <RouterLink v-else-if="k.key === 'devices' && row.rack_id" :to="`/racks/${row.rack_id}`" class="font-medium text-brand-600 hover:underline">{{ row.name ?? '#' + row.id }}</RouterLink>
            <RouterLink v-else-if="k.key === 'circuits'" to="/toip/pabx-circuits" class="font-medium text-brand-600 hover:underline">{{ row.name }}</RouterLink>
            <template v-else>{{ row.name ?? '—' }}</template>
          </template>
          <template #cell-site_name="{ row }">
            <RouterLink v-if="row.site_id" :to="`/sites/${row.site_id}`" class="hover:underline">{{ row.site_name }}</RouterLink>
          </template>
          <template #cell-rack_name="{ row }">
            <RouterLink v-if="row.rack_id" :to="`/racks/${row.rack_id}`" class="text-brand-600 hover:underline">{{ row.rack_name }}</RouterLink><span v-else>—</span>
          </template>
        </ResultTable>
      </template>
    </template>
  </template>
</template>
