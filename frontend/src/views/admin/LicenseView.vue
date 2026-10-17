<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Copy, Upload } from 'lucide-vue-next'
import { api, ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { useModules } from '@/stores/modules'
import { confirmDialog, toast } from '@/composables/useUi'

interface LicensePayload { id: string; customerName: string; features: string[]; issuedAt: string; expiresAt: string; instanceId?: string }
interface LicenseStatus { instanceId: string; present: boolean; valid: boolean; expired: boolean; reason?: string; payload?: LicensePayload }

const featureLabels: Record<string, string> = { modules: 'Modules optionnels', ldap_sso: 'Connexion LDAP/SSO', phpipam_import: 'Import phpIPAM (à l\'acte)', rack_inspection: 'Ronde des baies', exploitation: 'Exploitation (registre des modifications réseau)' }

const modules = useModules()
const status = ref<LicenseStatus | null>(null)
const loading = ref(true)
const text = ref('')
const activating = ref(false)
const error = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const savingModule = ref(false)
const moduleError = ref('')

async function load() {
  loading.value = true
  try {
    status.value = await api.get<LicenseStatus>('/admin/license')
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function activate(license: string) {
  if (!license.trim()) return
  activating.value = true
  error.value = ''
  try {
    status.value = await api.post<LicenseStatus>('/admin/license', { license: license.trim() })
    text.value = ''
    await modules.refresh()
    toast('Licence activée.')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Activation impossible.'
  } finally {
    activating.value = false
  }
}

function onFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => activate(String(reader.result ?? ''))
  reader.readAsText(file)
  if (fileInput.value) fileInput.value.value = ''
}

async function remove() {
  if (!(await confirmDialog('Retirer la licence', 'Les modules optionnels et la connexion LDAP/SSO redeviendront inaccessibles.'))) return
  await api.del('/admin/license')
  await load()
  await modules.refresh()
  toast('Licence retirée.')
}

async function toggleModule(field: 'pabx_circuit_enabled' | 'fiber_circuit_enabled' | 'phpipam_import_enabled' | 'rack_inspection_enabled' | 'exploitation_enabled', enabled: boolean) {
  savingModule.value = true
  moduleError.value = ''
  try {
    await api.put('/admin/modules', {
      pabx_circuit_enabled: modules.flags.pabx_circuit_enabled,
      fiber_circuit_enabled: modules.flags.fiber_circuit_enabled,
      phpipam_import_enabled: modules.flags.phpipam_import_enabled,
      rack_inspection_enabled: modules.flags.rack_inspection_enabled,
      exploitation_enabled: modules.flags.exploitation_enabled,
      [field]: enabled,
    })
    await modules.refresh()
    toast('Enregistré.')
  } catch (e) {
    moduleError.value = e instanceof ApiError ? e.message : 'Enregistrement impossible.'
  } finally {
    savingModule.value = false
  }
}

async function copyInstanceId() {
  if (!status.value) return
  try {
    await navigator.clipboard.writeText(status.value.instanceId)
    toast('Identifiant copié.')
  } catch {
    toast('Copie impossible : sélectionnez l\'identifiant manuellement.')
  }
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
</script>

<template>
  <PageHeader title="Licence & Modules" subtitle="Les modules optionnels et la connexion LDAP/SSO ne sont actifs qu'avec une licence valide." />

  <div v-if="!loading" class="space-y-4">
    <div v-if="status" class="card max-w-2xl p-4">
      <h2 class="text-sm font-semibold">Identifiant de cette installation</h2>
      <p class="mt-1 text-sm text-slate-500">Communiquez-le à l'éditeur pour obtenir une licence liée à cette installation : elle ne fonctionnera pas ailleurs.</p>
      <div class="mt-2 flex items-center gap-2">
        <code class="select-all rounded bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700">{{ status.instanceId }}</code>
        <button type="button" class="btn-default btn-sm" @click="copyInstanceId"><Copy :size="14" /> Copier</button>
      </div>
    </div>

    <div v-if="status?.payload" class="card max-w-2xl p-4">
      <table class="w-full text-sm">
        <tbody class="divide-y divide-slate-100">
          <tr><th class="w-40 py-1.5 text-left text-slate-500">Client</th><td class="py-1.5 font-medium text-slate-800">{{ status.payload.customerName }}</td></tr>
          <tr><th class="py-1.5 text-left text-slate-500">Fonctionnalités</th><td class="py-1.5">{{ status.payload.features.map((f) => featureLabels[f] ?? f).join(', ') || '—' }}</td></tr>
          <tr><th class="py-1.5 text-left text-slate-500">Émise le</th><td class="py-1.5">{{ fmt(status.payload.issuedAt) }}</td></tr>
          <tr><th class="py-1.5 text-left text-slate-500">Expire le</th><td class="py-1.5">{{ fmt(status.payload.expiresAt) }}</td></tr>
          <tr><th class="py-1.5 text-left text-slate-500">Installation</th><td class="py-1.5">{{ status.payload.instanceId ? 'Licence liée à cette installation' : 'Licence non liée' }}</td></tr>
          <tr><th class="py-1.5 text-left text-slate-500">Identifiant</th><td class="py-1.5 font-mono text-xs text-slate-500">{{ status.payload.id }}</td></tr>
          <tr>
            <th class="py-1.5 text-left text-slate-500">État</th>
            <td class="py-1.5"><span class="badge" :class="status.valid ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'">{{ status.valid ? 'Valide' : 'Expirée' }}</span></td>
          </tr>
        </tbody>
      </table>
      <div class="mt-4 flex justify-end"><button class="btn-danger btn-sm" @click="remove">Retirer la licence</button></div>
    </div>
    <p v-else-if="status?.present" class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
      Une licence est enregistrée mais invalide{{ status.reason ? ` (${status.reason})` : '' }}.
      <button class="ml-2 underline" @click="remove">La retirer</button>
    </p>

    <div class="card max-w-2xl p-4">
      <h2 class="text-sm font-semibold">{{ status?.payload ? 'Remplacer la licence' : 'Activer une licence' }}</h2>
      <textarea v-model="text" class="input mt-2 font-mono text-xs" rows="4" placeholder="Collez le contenu du fichier .lic ici" spellcheck="false" />
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <button class="btn-primary" :disabled="activating || !text.trim()" @click="activate(text)">{{ activating ? 'Activation…' : 'Activer' }}</button>
        <span class="text-sm text-slate-400">ou</span>
        <input ref="fileInput" type="file" accept=".lic,.txt" class="hidden" @change="onFile" />
        <button type="button" class="btn-default" @click="fileInput?.click()"><Upload :size="14" /> Importer un fichier .lic</button>
      </div>
      <p v-if="error" class="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ error }}</p>
    </div>

    <div class="card max-w-2xl p-4">
      <h2 class="text-sm font-semibold">Modules optionnels</h2>
      <p class="mt-1 text-sm text-slate-500">Un module désactivé disparaît du menu et de la recherche pour tout le monde, y compris les super-utilisateurs.</p>
      <div class="mt-3 divide-y divide-slate-100">
        <div class="flex items-center justify-between gap-3 py-3 first:pt-0">
          <span>
            <span class="block font-semibold text-slate-800">Équipements PABX</span>
            <span class="block text-sm text-slate-500">Circuits PABX et leurs chemins de câblage.</span>
          </span>
          <button
            type="button"
            role="switch"
            :aria-checked="modules.flags.pabx_circuit_enabled"
            aria-label="Activer les équipements PABX"
            class="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            :class="modules.flags.pabx_circuit_enabled ? 'bg-green-600' : 'bg-slate-300'"
            :disabled="savingModule || !modules.licensed"
            @click="toggleModule('pabx_circuit_enabled', !modules.flags.pabx_circuit_enabled)"
          >
            <span class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface transition-transform" :class="modules.flags.pabx_circuit_enabled ? 'translate-x-5' : ''" />
          </button>
        </div>
        <div class="flex items-center justify-between gap-3 py-3 last:pb-0">
          <span>
            <span class="block font-semibold text-slate-800">Liaison Fibres</span>
            <span class="block text-sm text-slate-500">Circuits fibre et leurs chemins de câblage.</span>
          </span>
          <button
            type="button"
            role="switch"
            :aria-checked="modules.flags.fiber_circuit_enabled"
            aria-label="Activer la liaison fibres"
            class="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            :class="modules.flags.fiber_circuit_enabled ? 'bg-green-600' : 'bg-slate-300'"
            :disabled="savingModule || !modules.licensed"
            @click="toggleModule('fiber_circuit_enabled', !modules.flags.fiber_circuit_enabled)"
          >
            <span class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface transition-transform" :class="modules.flags.fiber_circuit_enabled ? 'translate-x-5' : ''" />
          </button>
        </div>
        <div class="flex items-center justify-between gap-3 py-3 last:pb-0">
          <span>
            <span class="block font-semibold text-slate-800">Import phpIPAM</span>
            <span class="block text-sm text-slate-500">Écran d'import de données depuis une base phpIPAM. Licenciable seul (à l'acte) ou via la licence « modules ».</span>
          </span>
          <button
            type="button"
            role="switch"
            :aria-checked="modules.flags.phpipam_import_enabled"
            aria-label="Activer l'import phpIPAM"
            class="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            :class="modules.flags.phpipam_import_enabled ? 'bg-green-600' : 'bg-slate-300'"
            :disabled="savingModule || !modules.phpipamImportLicensed"
            @click="toggleModule('phpipam_import_enabled', !modules.flags.phpipam_import_enabled)"
          >
            <span class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface transition-transform" :class="modules.flags.phpipam_import_enabled ? 'translate-x-5' : ''" />
          </button>
        </div>
        <div class="flex items-center justify-between gap-3 py-3 last:pb-0">
          <span>
            <span class="block font-semibold text-slate-800">Ronde des baies</span>
            <span class="block text-sm text-slate-500">Inspections récurrentes des baies (checklist, photos, mode hors-ligne, compte-rendu PDF). Licence dédiée, indépendante de « modules ».</span>
          </span>
          <button
            type="button"
            role="switch"
            :aria-checked="modules.flags.rack_inspection_enabled"
            aria-label="Activer la ronde des baies"
            class="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            :class="modules.flags.rack_inspection_enabled ? 'bg-green-600' : 'bg-slate-300'"
            :disabled="savingModule || !modules.rackInspectionLicensed"
            @click="toggleModule('rack_inspection_enabled', !modules.flags.rack_inspection_enabled)"
          >
            <span class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface transition-transform" :class="modules.flags.rack_inspection_enabled ? 'translate-x-5' : ''" />
          </button>
        </div>
        <div class="flex items-center justify-between gap-3 py-3 last:pb-0">
          <span>
            <span class="block font-semibold text-slate-800">Exploitation</span>
            <span class="block text-sm text-slate-500">Registre des modifications réseau (changements, incidents, historique par équipement). Licence dédiée, indépendante de « modules ».</span>
          </span>
          <button
            type="button"
            role="switch"
            :aria-checked="modules.flags.exploitation_enabled"
            aria-label="Activer le module Exploitation"
            class="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            :class="modules.flags.exploitation_enabled ? 'bg-green-600' : 'bg-slate-300'"
            :disabled="savingModule || !modules.exploitationLicensed"
            @click="toggleModule('exploitation_enabled', !modules.flags.exploitation_enabled)"
          >
            <span class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface transition-transform" :class="modules.flags.exploitation_enabled ? 'translate-x-5' : ''" />
          </button>
        </div>
      </div>
      <p v-if="!modules.licensed" class="mt-3 text-sm text-amber-700">Aucune licence « modules » valide : PABX et Liaison fibre restent inactifs quel que soit le réglage ci-dessus.</p>
      <p v-if="!modules.phpipamImportLicensed" class="mt-1 text-sm text-amber-700">Aucune licence (ni « modules » ni « import phpIPAM ») : l'import phpIPAM reste inactif.</p>
      <p v-if="!modules.rackInspectionLicensed" class="mt-1 text-sm text-amber-700">Aucune licence « ronde des baies » : ce module reste inactif.</p>
      <p v-if="!modules.exploitationLicensed" class="mt-1 text-sm text-amber-700">Aucune licence « exploitation » : ce module reste inactif.</p>
      <p v-if="moduleError" class="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ moduleError }}</p>
    </div>
  </div>
</template>
