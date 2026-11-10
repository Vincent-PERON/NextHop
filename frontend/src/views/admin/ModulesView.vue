<script setup lang="ts">
import { ref } from 'vue'
import { api, ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { useModules } from '@/stores/modules'
import { toast } from '@/composables/useUi'

type ModuleField = 'pabx_circuit_enabled' | 'fiber_circuit_enabled' | 'phpipam_import_enabled' | 'rack_inspection_enabled' | 'exploitation_enabled'

const items: { field: ModuleField; title: string; description: string; label: string }[] = [
  { field: 'pabx_circuit_enabled', title: 'Équipements PABX', description: 'Circuits PABX et leurs chemins de câblage.', label: 'Activer les équipements PABX' },
  { field: 'fiber_circuit_enabled', title: 'Liaison Fibres', description: 'Circuits fibre et leurs chemins de câblage.', label: 'Activer la liaison fibres' },
  { field: 'phpipam_import_enabled', title: 'Import phpIPAM', description: "Écran d'import de données depuis une base phpIPAM.", label: "Activer l'import phpIPAM" },
  { field: 'rack_inspection_enabled', title: 'Ronde des baies', description: 'Inspections récurrentes des baies (checklist, photos, mode hors-ligne, compte-rendu PDF).', label: 'Activer la ronde des baies' },
  { field: 'exploitation_enabled', title: 'Exploitation', description: 'Registre des modifications réseau (changements, incidents, historique par équipement).', label: 'Activer le module Exploitation' },
]

const modules = useModules()
const saving = ref(false)
const error = ref('')

async function toggle(field: ModuleField, enabled: boolean) {
  saving.value = true
  error.value = ''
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
    error.value = e instanceof ApiError ? e.message : 'Enregistrement impossible.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageHeader title="Modules" subtitle="Activez les modules optionnels dont vous avez besoin." />

  <div class="card max-w-2xl p-4">
    <p class="text-sm text-slate-500">Un module désactivé disparaît du menu et de la recherche pour tout le monde, y compris les super-utilisateurs.</p>
    <div class="mt-3 divide-y divide-slate-100">
      <div v-for="m in items" :key="m.field" class="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
        <span>
          <span class="block font-semibold text-slate-800">{{ m.title }}</span>
          <span class="block text-sm text-slate-500">{{ m.description }}</span>
        </span>
        <button
          type="button"
          role="switch"
          :aria-checked="modules.flags[m.field]"
          :aria-label="m.label"
          class="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          :class="modules.flags[m.field] ? 'bg-green-600' : 'bg-slate-300'"
          :disabled="saving"
          @click="toggle(m.field, !modules.flags[m.field])"
        >
          <span class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface transition-transform" :class="modules.flags[m.field] ? 'translate-x-5' : ''" />
        </button>
      </div>
    </div>
    <p v-if="error" class="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ error }}</p>
  </div>
</template>
