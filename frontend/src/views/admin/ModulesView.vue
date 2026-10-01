<script setup lang="ts">
import { ref } from 'vue'
import { api, ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { useModules } from '@/stores/modules'
import { toast } from '@/composables/useUi'

const modules = useModules()
const saving = ref(false)
const error = ref('')

async function toggle(field: 'pabx_circuit_enabled' | 'fiber_circuit_enabled', enabled: boolean) {
  saving.value = true
  error.value = ''
  try {
    await api.put('/admin/modules', {
      pabx_circuit_enabled: modules.pabxEnabled,
      fiber_circuit_enabled: modules.fiberEnabled,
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
  <PageHeader title="Modules de l'application" subtitle="Active ou désactive des fonctionnalités optionnelles. Un module désactivé disparaît du menu et de la recherche pour tout le monde, y compris les super-utilisateurs." />

  <div class="card max-w-xl divide-y divide-slate-100 p-4">
    <label class="flex items-center justify-between gap-3 py-3 first:pt-0">
      <span>
        <span class="block font-semibold text-slate-800">Équipements PABX</span>
        <span class="block text-sm text-slate-500">Circuits PABX et leurs chemins de câblage.</span>
      </span>
      <input type="checkbox" class="h-5 w-5 rounded border-slate-300" :checked="modules.pabxEnabled" :disabled="saving" @change="toggle('pabx_circuit_enabled', ($event.target as HTMLInputElement).checked)" />
    </label>
    <label class="flex items-center justify-between gap-3 py-3 last:pb-0">
      <span>
        <span class="block font-semibold text-slate-800">Liaison Fibres</span>
        <span class="block text-sm text-slate-500">Circuits fibre et leurs chemins de câblage.</span>
      </span>
      <input type="checkbox" class="h-5 w-5 rounded border-slate-300" :checked="modules.fiberEnabled" :disabled="saving" @change="toggle('fiber_circuit_enabled', ($event.target as HTMLInputElement).checked)" />
    </label>
    <p v-if="error" class="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ error }}</p>
  </div>
</template>
