<script setup lang="ts">
import { computed, ref } from 'vue'
import { Upload, TriangleAlert, CheckCircle2 } from 'lucide-vue-next'
import { api, ApiError, uploadFile } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { confirmDialog, toast } from '@/composables/useUi'
import { stateLabels } from '@/composables/useIp'

type IpState = 'active' | 'reserved' | 'offline' | 'dhcp'
type FieldType = 'text' | 'longtext' | 'skip'

interface Warning { entity: string; source_id: string | number; message: string; severity: 'warning' | 'skip' }
interface PreviewResponse {
  session_id: string
  counts: Record<string, number>
  warnings: Warning[]
  warnings_total: number
  samples: {
    sites: { name: string; kind: string }[]
    subnets: { cidr: string; description: string | null }[]
    ip_addresses: { address: string; hostname: string | null; tag: string | null }[]
    devices: { name: string | null; management_ip: string | null }[]
  }
  tag_mapping: Record<string, { count: number; suggested: IpState }>
  custom_field_columns: { column: string; non_empty_count: number; suggested_type: 'text' | 'longtext' }[]
  ignored_tables: string[]
  unparsable_row_count: number
}
interface ConfirmResponse {
  ok: true
  counts: Record<string, number>
  warnings: Warning[]
  warnings_total: number
}

const uploading = ref(false)
const error = ref('')
const report = ref<PreviewResponse | null>(null)
const tagOverrides = ref<Record<string, IpState>>({})
const fieldDecisions = ref<Record<string, FieldType>>({})
const importDevices = ref(false)
const confirming = ref(false)
const result = ref<ConfirmResponse | null>(null)

const countLabels: Record<string, string> = {
  sites: 'Sites',
  site_groups: 'Groupes de sites',
  vlans: 'VLANs',
  subnets: 'Sous-réseaux',
  ip_addresses: 'Adresses IP',
  devices: 'Équipements',
  custom_field_columns: 'Champs personnalisés détectés',
  subnets_ignored_as_folders: 'Sous-réseaux organisationnels ignorés',
  custom_fields: 'Champs personnalisés créés',
  subnets_skipped: 'Sous-réseaux ignorés',
  ip_addresses_skipped: 'Adresses IP ignorées',
  devices_skipped: 'Équipements ignorés',
}

const severityCounts = computed(() => {
  if (!report.value) return { skip: 0, warning: 0 }
  return report.value.warnings.reduce(
    (acc, w) => ({ ...acc, [w.severity]: acc[w.severity as 'skip' | 'warning'] + 1 }),
    { skip: 0, warning: 0 }
  )
})

async function onPick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > 64 * 1024 * 1024) {
    error.value = 'Fichier trop volumineux (64 Mo maximum).'
    return
  }
  uploading.value = true
  error.value = ''
  result.value = null
  try {
    const res = await uploadFile<PreviewResponse>('POST', '/admin/phpipam-import/preview', file, 'dump')
    report.value = res
    tagOverrides.value = Object.fromEntries(Object.entries(res.tag_mapping).map(([tag, m]) => [tag, m.suggested]))
    fieldDecisions.value = Object.fromEntries(res.custom_field_columns.map((c) => [c.column, c.suggested_type as FieldType]))
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Analyse impossible.'
  } finally {
    uploading.value = false
  }
}

async function onConfirm() {
  if (!report.value) return
  const ok = await confirmDialog(
    "Confirmer l'import",
    `Importer ${report.value.counts.subnets} sous-réseau(x), ${report.value.counts.ip_addresses} adresse(s) IP, ${report.value.counts.vlans} VLAN(s)${importDevices.value ? `, ${report.value.counts.devices} équipement(s)` : ''} ? Cette action écrit directement en base.`,
    false
  )
  if (!ok) return
  confirming.value = true
  error.value = ''
  try {
    const res = await api.post<ConfirmResponse>('/admin/phpipam-import/confirm', {
      session_id: report.value.session_id,
      import_devices: importDevices.value,
      tag_mapping_overrides: tagOverrides.value,
      custom_field_decisions: fieldDecisions.value,
    })
    result.value = res
    report.value = null
    toast('Import terminé.')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Import impossible.'
  } finally {
    confirming.value = false
  }
}

function startOver() {
  report.value = null
  result.value = null
  error.value = ''
}
</script>

<template>
  <PageHeader
    title="Import depuis phpIPAM"
    subtitle="Dépose un dump SQL (mysqldump) de ta base phpIPAM : sites, sous-réseaux, adresses IP, VLANs, équipements et champs personnalisés sont analysés puis proposés à l'import. Rien n'est écrit en base avant confirmation."
  />

  <div v-if="!report && !result" class="card max-w-xl p-4">
    <label class="label" for="dump-input">Dump SQL phpIPAM</label>
    <input id="dump-input" type="file" accept=".sql,.txt" class="input" :disabled="uploading" @change="onPick" />
    <p class="mt-1 text-xs text-slate-400">Fichier texte produit par <code>mysqldump</code>, 64 Mo maximum. Le fichier n'est jamais exécuté, seulement lu comme texte.</p>
    <p v-if="uploading" class="mt-3 text-sm text-slate-500">Analyse en cours…</p>
    <p v-if="error" class="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ error }}</p>
  </div>

  <div v-if="report" class="space-y-4">
    <div class="card p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-sm font-semibold">Aperçu</h2>
        <button class="btn-default btn-sm" @click="startOver">Recommencer</button>
      </div>
      <div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div v-for="(v, k) in report.counts" :key="k" class="rounded bg-slate-50 px-3 py-2">
          <dt class="text-xs uppercase text-slate-400">{{ countLabels[k] ?? k }}</dt>
          <dd class="text-base font-semibold text-slate-800">{{ v }}</dd>
        </div>
      </div>
      <p v-if="report.ignored_tables.length" class="mt-3 text-xs text-slate-400">Tables ignorées (hors périmètre) : {{ report.ignored_tables.join(', ') }}</p>
      <p v-if="report.unparsable_row_count" class="mt-1 text-xs text-amber-700">{{ report.unparsable_row_count }} ligne(s) du dump n'ont pas pu être lues (syntaxe inattendue), ignorées.</p>
    </div>

    <div v-if="Object.keys(report.tag_mapping).length" class="card p-4">
      <h2 class="text-sm font-semibold">État des adresses IP (tag phpIPAM → état NextHop)</h2>
      <p class="mt-1 text-xs text-slate-400">phpIPAM ne fournit pas le libellé du tag dans ce dump : ces correspondances sont une estimation, à vérifier avant de confirmer.</p>
      <table class="mt-2 w-full text-sm">
        <thead><tr class="text-left text-xs uppercase text-slate-400"><th class="py-1">Tag phpIPAM</th><th class="py-1">Occurrences</th><th class="py-1">État NextHop</th></tr></thead>
        <tbody>
          <tr v-for="(m, tag) in report.tag_mapping" :key="tag" class="border-t border-slate-100">
            <td class="py-1.5 font-mono">{{ tag }}</td>
            <td class="py-1.5">{{ m.count }}</td>
            <td class="py-1.5">
              <select v-model="tagOverrides[tag]" class="input w-auto py-1">
                <option v-for="(label, value) in stateLabels" :key="value" :value="value">{{ label }}</option>
              </select>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="report.custom_field_columns.length" class="card p-4">
      <h2 class="text-sm font-semibold">Champs personnalisés détectés</h2>
      <p class="mt-1 text-xs text-slate-400">Colonnes présentes dans le dump au-delà des champs standards de phpIPAM. Créés automatiquement en champ personnalisé sauf choix contraire.</p>
      <table class="mt-2 w-full text-sm">
        <thead><tr class="text-left text-xs uppercase text-slate-400"><th class="py-1">Colonne</th><th class="py-1">Valeurs renseignées</th><th class="py-1">Décision</th></tr></thead>
        <tbody>
          <tr v-for="c in report.custom_field_columns" :key="c.column" class="border-t border-slate-100">
            <td class="py-1.5 font-mono">{{ c.column }}</td>
            <td class="py-1.5">{{ c.non_empty_count }}</td>
            <td class="py-1.5">
              <select v-model="fieldDecisions[c.column]" class="input w-auto py-1">
                <option value="text">Texte</option>
                <option value="longtext">Texte long</option>
                <option value="skip">Ne pas importer</option>
              </select>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="report.counts.devices" class="card p-4">
      <label class="flex items-center gap-2 text-sm">
        <input v-model="importDevices" type="checkbox" class="h-4 w-4 rounded border-slate-300" />
        Importer aussi les {{ report.counts.devices }} équipement(s) (bêta) — fabricant/type/rôle génériques créés pour les combler
      </label>
    </div>

    <div v-if="report.warnings.length" class="card p-4">
      <h2 class="flex items-center gap-2 text-sm font-semibold"><TriangleAlert :size="16" class="text-amber-600" /> Avertissements ({{ severityCounts.skip }} ignoré(s), {{ severityCounts.warning }} à vérifier)</h2>
      <ul class="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm">
        <li v-for="(w, i) in report.warnings" :key="i" :class="w.severity === 'skip' ? 'text-red-700' : 'text-amber-700'">{{ w.message }}</li>
      </ul>
      <p v-if="report.warnings_total > report.warnings.length" class="mt-2 text-xs text-slate-400">{{ report.warnings_total - report.warnings.length }} avertissement(s) supplémentaire(s) non affiché(s).</p>
    </div>

    <p v-if="error" class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ error }}</p>
    <div class="flex justify-end">
      <button class="btn-primary" :disabled="confirming" @click="onConfirm"><Upload :size="14" /> {{ confirming ? 'Import en cours…' : "Confirmer l'import" }}</button>
    </div>
  </div>

  <div v-if="result" class="space-y-4">
    <div class="card p-4">
      <h2 class="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 :size="16" class="text-brand-500" /> Import terminé</h2>
      <div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div v-for="(v, k) in result.counts" :key="k" class="rounded bg-slate-50 px-3 py-2">
          <dt class="text-xs uppercase text-slate-400">{{ countLabels[k] ?? k }}</dt>
          <dd class="text-base font-semibold text-slate-800">{{ v }}</dd>
        </div>
      </div>
    </div>
    <div v-if="result.warnings.length" class="card p-4">
      <h2 class="text-sm font-semibold">Avertissements</h2>
      <ul class="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm">
        <li v-for="(w, i) in result.warnings" :key="i" :class="w.severity === 'skip' ? 'text-red-700' : 'text-amber-700'">{{ w.message }}</li>
      </ul>
      <p v-if="result.warnings_total > result.warnings.length" class="mt-2 text-xs text-slate-400">{{ result.warnings_total - result.warnings.length }} avertissement(s) supplémentaire(s) non affiché(s).</p>
    </div>
    <button class="btn-default" @click="startOver">Faire un nouvel import</button>
  </div>
</template>
