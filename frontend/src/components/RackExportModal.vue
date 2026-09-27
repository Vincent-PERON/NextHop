<script setup lang="ts">
import { computed, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { exportRack, type ExportFormat, type ExportView, type ExportBackground } from '@/composables/rackExport'
import { slugifyFilename } from '@/composables/slug'

const props = withDefaults(defineProps<{ data: any; displayMode?: 'both' | 'image' | 'label' }>(), { displayMode: 'both' })
const emit = defineEmits<{ close: [] }>()

const format = ref<ExportFormat>('png')
const view = ref<ExportView>('both')
const background = ref<ExportBackground>('white')
const busy = ref(false)
const error = ref('')

const formats: { value: ExportFormat; label: string }[] = [
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'svg', label: 'SVG' },
  { value: 'pdf', label: 'PDF' },
]
const views: { value: ExportView; label: string }[] = [
  { value: 'both', label: 'Avant + arrière' },
  { value: 'front', label: 'Avant seule' },
  { value: 'rear', label: 'Arrière seule' },
]
const backgrounds: { value: ExportBackground; label: string }[] = [
  { value: 'black', label: 'Noir' },
  { value: 'white', label: 'Blanc' },
  { value: 'transparent', label: 'Transparent' },
]

// Le JPEG n'a pas de canal alpha : le fond transparent n'a pas de sens pour ce format.
const backgroundDisabled = (b: ExportBackground) => b === 'transparent' && format.value === 'jpeg'
function pickFormat(f: ExportFormat) {
  format.value = f
  if (f === 'jpeg' && background.value === 'transparent') background.value = 'white'
}

const filename = computed(() => {
  const site = props.data.rack.site?.name ?? ''
  const rack = props.data.rack.name ?? ''
  return `${slugifyFilename(site)}_${slugifyFilename(rack)}`
})

async function run() {
  busy.value = true
  error.value = ''
  try {
    await exportRack(props.data, { format: format.value, view: view.value, background: background.value, displayMode: props.displayMode }, filename.value)
    emit('close')
  } catch (e) {
    error.value = e instanceof Error ? e.message : "Échec de l'export."
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12" role="dialog" aria-modal="true" @keydown.esc="emit('close')">
    <div class="card w-full max-w-lg">
      <div class="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 class="text-base font-semibold">Exporter la baie</h2>
        <button type="button" class="text-slate-400 hover:text-slate-700" aria-label="Fermer" @click="emit('close')"><X :size="18" /></button>
      </div>

      <div class="space-y-4 p-5">
        <p v-if="error" class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ error }}</p>

        <div>
          <p class="label mb-1.5">Format</p>
          <div class="inline-flex overflow-hidden rounded-lg border border-slate-300" role="radiogroup" aria-label="Format d'export">
            <button
              v-for="f in formats" :key="f.value" type="button" class="px-3 py-1.5 text-sm"
              :class="format === f.value ? 'bg-brand-600 text-white' : 'bg-surface hover:bg-slate-50'"
              :aria-pressed="format === f.value" @click="pickFormat(f.value)"
            >{{ f.label }}</button>
          </div>
        </div>

        <div>
          <p class="label mb-1.5">Vue</p>
          <div class="inline-flex overflow-hidden rounded-lg border border-slate-300" role="radiogroup" aria-label="Vue exportée">
            <button
              v-for="v in views" :key="v.value" type="button" class="px-3 py-1.5 text-sm"
              :class="view === v.value ? 'bg-brand-600 text-white' : 'bg-surface hover:bg-slate-50'"
              :aria-pressed="view === v.value" @click="view = v.value"
            >{{ v.label }}</button>
          </div>
        </div>

        <div>
          <p class="label mb-1.5">Fond</p>
          <div class="inline-flex overflow-hidden rounded-lg border border-slate-300" role="radiogroup" aria-label="Fond de l'export">
            <button
              v-for="b in backgrounds" :key="b.value" type="button" class="px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40"
              :class="background === b.value ? 'bg-brand-600 text-white' : 'bg-surface hover:bg-slate-50'"
              :disabled="backgroundDisabled(b.value)"
              :title="backgroundDisabled(b.value) ? 'Non disponible en JPEG (pas de transparence)' : ''"
              :aria-pressed="background === b.value" @click="!backgroundDisabled(b.value) && (background = b.value)"
            >{{ b.label }}</button>
          </div>
        </div>

        <p class="text-xs text-slate-400">Fichier : {{ filename }}.{{ format }}</p>
      </div>

      <div class="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <button type="button" class="btn-default" @click="emit('close')">Annuler</button>
        <button type="button" class="btn-primary" :disabled="busy" @click="run">{{ busy ? 'Génération…' : 'Exporter' }}</button>
      </div>
    </div>
  </div>
</template>
