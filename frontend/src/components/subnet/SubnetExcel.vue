<script setup lang="ts">
import { computed, ref } from 'vue'
import { Download, FileSpreadsheet, TriangleAlert, Upload, X } from 'lucide-vue-next'
import { ApiError, downloadGet, uploadFile } from '@/api/client'
import { toast } from '@/composables/useUi'
import { useAuth } from '@/stores/auth'

const props = defineProps<{ subnetId: number; cidr: string }>()
const emit = defineEmits<{ close: []; imported: [] }>()
const auth = useAuth()

interface Report {
  applied: boolean
  created: number
  updated: number
  unchanged: number
  error_count: number
  errors: { row: number; message: string }[]
  ignored_columns: string[]
}

const file = ref<File | null>(null)
const report = ref<Report | null>(null)
const busy = ref(false)
const error = ref('')
const input = ref<HTMLInputElement | null>(null)

const canImport = computed(() => auth.can('add', 'ip_address') || auth.can('change', 'ip_address'))
const canExport = computed(() => auth.can('view', 'ip_address'))
const canApply = computed(() => !!report.value && !report.value.error_count && report.value.created + report.value.updated > 0)

async function exportXlsx() {
  busy.value = true
  error.value = ''
  try {
    await downloadGet(`/subnets/${props.subnetId}/export`)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Export impossible.'
  } finally {
    busy.value = false
  }
}

function pick(e: Event) {
  file.value = (e.target as HTMLInputElement).files?.[0] ?? null
  report.value = null
  error.value = ''
  if (file.value) analyse()
}

async function send(apply: boolean) {
  busy.value = true
  error.value = ''
  try {
    return await uploadFile<Report>('POST', `/subnets/${props.subnetId}/import`, file.value!, 'file', apply ? { apply: '1' } : {})
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Import impossible.'
    return null
  } finally {
    busy.value = false
  }
}

async function analyse() {
  report.value = await send(false)
}

async function confirmImport() {
  const r = await send(true)
  if (!r) return
  toast(`Import terminé : ${r.created} créée(s), ${r.updated} modifiée(s).`)
  emit('imported')
  emit('close')
}
</script>

<template>
  <div class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-20" role="dialog" aria-modal="true" aria-labelledby="xl-title" @keydown.esc="emit('close')">
    <div class="card w-full max-w-2xl p-5">
      <div class="mb-3 flex items-start justify-between gap-3">
        <h2 id="xl-title" class="flex items-center gap-2 text-lg font-semibold"><FileSpreadsheet :size="18" /> Import / export Excel — <span class="font-mono">{{ cidr }}</span></h2>
        <button class="rounded p-1 text-slate-500 hover:text-slate-800" aria-label="Fermer" @click="emit('close')"><X :size="18" /></button>
      </div>

      <p v-if="error" class="mb-3 rounded bg-red-50 p-2 text-sm text-red-700" role="alert">{{ error }}</p>

      <section v-if="canExport" class="mb-5">
        <h3 class="mb-1 font-semibold">Export</h3>
        <p class="mb-2 text-sm text-slate-600">Télécharge toutes les adresses IP du sous-réseau (et leurs champs personnalisés) dans un classeur Excel. Ce fichier sert aussi de modèle pour l'import.</p>
        <button class="btn-default" :disabled="busy" @click="exportXlsx"><Download :size="14" /> Télécharger (.xlsx)</button>
      </section>

      <section v-if="canImport">
        <h3 class="mb-1 font-semibold">Import</h3>
        <ul class="mb-2 list-disc pl-5 text-sm text-slate-600">
          <li>Une ligne par adresse (colonne « Adresse IP » obligatoire) ; une adresse déjà présente est mise à jour, sinon elle est créée.</li>
          <li>Une cellule vide efface la valeur ; une adresse absente du fichier n'est jamais supprimée.</li>
          <li>Le fichier est d'abord analysé : rien n'est enregistré tant que vous ne confirmez pas, et une seule erreur bloque tout l'import.</li>
        </ul>
        <input ref="input" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="hidden" @change="pick" />
        <button class="btn-default" :disabled="busy" @click="input?.click()"><Upload :size="14" /> Choisir un fichier .xlsx</button>
        <span v-if="file" class="ml-2 text-sm text-slate-600">{{ file.name }}</span>

        <div v-if="report" class="mt-4 rounded border border-slate-200 p-3 text-sm">
          <p class="mb-1 font-medium">Résultat de l'analyse</p>
          <p>
            <span class="badge bg-green-100 text-green-800">{{ report.created }} à créer</span>
            <span class="badge ml-1 bg-sky-100 text-sky-800">{{ report.updated }} à modifier</span>
            <span class="badge ml-1 bg-slate-100 text-slate-700">{{ report.unchanged }} inchangée(s)</span>
            <span v-if="report.error_count" class="badge ml-1 bg-red-100 text-red-800">{{ report.error_count }} erreur(s)</span>
          </p>
          <p v-if="report.ignored_columns.length" class="mt-2 text-slate-600"><TriangleAlert :size="14" class="mr-1 inline text-amber-600" />Colonnes ignorées : {{ report.ignored_columns.join(', ') }}</p>
          <ul v-if="report.errors.length" class="mt-2 max-h-48 overflow-y-auto rounded bg-red-50 p-2 text-red-800">
            <li v-for="e in report.errors" :key="e.row + e.message">Ligne {{ e.row }} : {{ e.message }}</li>
            <li v-if="report.error_count > report.errors.length" class="italic">… et {{ report.error_count - report.errors.length }} autre(s).</li>
          </ul>
          <p v-else-if="!canApply" class="mt-2 text-slate-600">Rien à importer : le fichier correspond déjà aux données.</p>
        </div>

        <div class="mt-4 flex justify-end gap-2">
          <button class="btn-default" @click="emit('close')">Fermer</button>
          <button class="btn-add" :disabled="busy || !canApply" @click="confirmImport"><Upload :size="14" /> Importer {{ report ? report.created + report.updated : '' }} adresse(s)</button>
        </div>
      </section>
      <p v-else-if="!canExport" class="text-sm text-slate-600">Vous n'avez pas l'autorisation d'importer ni d'exporter les adresses IP.</p>
    </div>
  </div>
</template>
