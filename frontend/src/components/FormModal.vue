<script setup lang="ts">
import { reactive, ref, watch, onMounted } from 'vue'
import { X } from 'lucide-vue-next'
import { ApiError, listAll, type Query } from '@/api/client'

export interface Field {
  key: string
  label: string
  type?: 'text' | 'textarea' | 'number' | 'select' | 'checkbox' | 'color' | 'password' | 'date' | 'lines'
  required?: boolean
  options?: { value: any; label: string }[]
  optionsFrom?: { resource: string; label: (r: any) => string; params?: (form: Record<string, any>) => Query }
  showIf?: (form: Record<string, any>) => boolean
  help?: string
  step?: number
  min?: number
  max?: number
  wide?: boolean
  readonly?: boolean
  writeOnly?: boolean
  maxlength?: number
}

const props = defineProps<{
  title: string
  fields: Field[]
  initial: Record<string, any>
  submit: (payload: Record<string, any>) => Promise<unknown>
  submitLabel?: string
  /** Affiche le formulaire à même la page (pas de fenêtre modale ni de bouton Annuler) : pour une page dédiée. */
  inline?: boolean
}>()
const emit = defineEmits<{ close: []; saved: [result: unknown] }>()

const form = reactive<Record<string, any>>({})
const remote = reactive<Record<string, { value: any; label: string }[]>>({})
const errors = ref<Record<string, string>>({})
const globalError = ref('')
const busy = ref(false)

for (const f of props.fields) {
  const v = props.initial[f.key]
  form[f.key] = v === undefined ? (f.type === 'checkbox' ? false : f.type === 'color' ? '9e9e9e' : null) : v
  if (f.writeOnly) form[f.key] = ''
  if (f.type === 'lines') form[f.key] = Array.isArray(v) ? v.join('\n') : ''
}

async function loadRemote(f: Field) {
  if (!f.optionsFrom) return
  try {
    const rows = await listAll(f.optionsFrom.resource, f.optionsFrom.params?.(form) ?? {})
    remote[f.key] = rows.map((r) => ({ value: r.id, label: f.optionsFrom!.label(r) }))
  } catch {
    remote[f.key] = []
  }
}
onMounted(() => props.fields.forEach(loadRemote))
for (const f of props.fields) {
  if (f.optionsFrom?.params) watch(() => JSON.stringify(f.optionsFrom!.params!(form)), () => loadRemote(f))
}

const visible = (f: Field) => !f.showIf || f.showIf(form)

async function onSubmit() {
  busy.value = true
  errors.value = {}
  globalError.value = ''
  const payload: Record<string, any> = {}
  for (const f of props.fields) {
    if (!visible(f) || f.readonly) continue
    let v = form[f.key]
    if (f.type === 'checkbox') v = !!v
    else if (f.type === 'lines') {
      const lines = String(v ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
      v = lines.length ? [...new Set(lines)] : null
    } else if (f.type === 'number') v = v === '' || v === null ? null : Number(v)
    else if (typeof v === 'string') v = v.trim() === '' ? null : v
    if (f.writeOnly && v === null) continue
    payload[f.key] = v
  }
  try {
    emit('saved', await props.submit(payload))
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = e.fieldErrors
      globalError.value = e.message
    } else globalError.value = 'Erreur inattendue.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div
    :class="inline ? '' : 'fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12'"
    :role="inline ? undefined : 'dialog'"
    :aria-modal="inline ? undefined : true"
    @keydown.esc="!inline && emit('close')"
  >
    <form :class="inline ? '' : 'card w-full max-w-2xl'" @submit.prevent="onSubmit">
      <div v-if="!inline" class="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 class="text-base font-semibold">{{ title }}</h2>
        <button type="button" class="text-slate-400 hover:text-slate-700" aria-label="Fermer" @click="emit('close')"><X :size="18" /></button>
      </div>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2" :class="inline ? '' : 'p-5'">
        <p v-if="globalError" class="col-span-full rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ globalError }}</p>
        <template v-for="f in fields" :key="f.key">
          <div v-if="visible(f)" :class="f.wide || f.type === 'textarea' ? 'sm:col-span-2' : ''">
            <label v-if="f.type !== 'checkbox'" class="label" :for="'f-' + f.key">{{ f.label }}<span v-if="f.required" class="text-red-500"> *</span></label>

            <textarea v-if="f.type === 'textarea' || f.type === 'lines'" :id="'f-' + f.key" v-model="form[f.key]" class="input" rows="3" :maxlength="f.maxlength" :disabled="f.readonly" />
            <select v-else-if="f.type === 'select'" :id="'f-' + f.key" v-model="form[f.key]" class="input" :required="f.required" :disabled="f.readonly">
              <option v-if="!f.required" :value="null">—</option>
              <option v-else :value="null" disabled>Sélectionner…</option>
              <option v-for="o in f.options ?? remote[f.key] ?? []" :key="String(o.value)" :value="o.value">{{ o.label }}</option>
            </select>
            <label v-else-if="f.type === 'checkbox'" class="flex items-center gap-2 pt-5 text-sm">
              <input :id="'f-' + f.key" v-model="form[f.key]" type="checkbox" class="h-4 w-4 rounded border-slate-300" :disabled="f.readonly" /> {{ f.label }}
            </label>
            <div v-else-if="f.type === 'color'" class="flex items-center gap-2">
              <input
                :id="'f-' + f.key"
                type="color"
                class="h-9 w-12 cursor-pointer rounded border border-slate-300"
                :value="'#' + (form[f.key] || '9e9e9e')"
                @input="form[f.key] = ($event.target as HTMLInputElement).value.slice(1)"
              />
              <code class="text-xs text-slate-500">#{{ form[f.key] }}</code>
            </div>
            <input
              v-else
              :id="'f-' + f.key"
              v-model="form[f.key]"
              class="input"
              :type="f.type === 'number' ? 'number' : f.type === 'password' ? 'password' : f.type === 'date' ? 'date' : 'text'"
              :step="f.step"
              :min="f.min"
              :max="f.max"
              :maxlength="f.maxlength"
              :required="f.required"
              :disabled="f.readonly"
              :autocomplete="f.type === 'password' ? 'new-password' : 'off'"
              :placeholder="f.writeOnly ? '(inchangé si vide)' : ''"
            />
            <p v-if="f.help" class="mt-1 text-xs text-slate-400">{{ f.help }}</p>
            <p v-if="errors[f.key] || errors[f.key.replace(/_([a-z])/g, (_, c) => c)]" class="mt-1 text-xs text-red-600">{{ errors[f.key] }}</p>
          </div>
        </template>
      </div>
      <div class="flex justify-end gap-2" :class="inline ? 'pt-2' : 'border-t border-slate-200 px-5 py-3'">
        <button v-if="!inline" type="button" class="btn-default" @click="emit('close')">Annuler</button>
        <button type="submit" class="btn-primary" :disabled="busy">{{ busy ? 'Enregistrement…' : (submitLabel ?? 'Enregistrer') }}</button>
      </div>
    </form>
  </div>
</template>
