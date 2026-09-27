<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Check, ChevronDown, X } from 'lucide-vue-next'

export interface Option { value: number; label: string }
const props = defineProps<{ modelValue: number[]; options: Option[]; id?: string; placeholder?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: number[]] }>()

const open = ref(false)
const filter = ref('')
const root = ref<HTMLElement | null>(null)

const selected = computed(() => props.options.filter((o) => props.modelValue.includes(o.value)))
const shown = computed(() => {
  const f = filter.value.trim().toLowerCase()
  return props.options.filter((o) => !f || o.label.toLowerCase().includes(f))
})
const isOn = (v: number) => props.modelValue.includes(v)
const toggle = (v: number) => emit('update:modelValue', isOn(v) ? props.modelValue.filter((x) => x !== v) : [...props.modelValue, v])

const onDoc = (e: MouseEvent) => {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false
}
onMounted(() => document.addEventListener('click', onDoc))
onBeforeUnmount(() => document.removeEventListener('click', onDoc))
</script>

<template>
  <div ref="root" class="relative" @keydown.esc="open = false">
    <div
      class="input flex min-h-[2.6rem] cursor-pointer flex-wrap items-center gap-1.5 pr-9"
      role="combobox"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :aria-controls="id ? id + '-list' : undefined"
      tabindex="0"
      :id="id"
      @click="open = !open"
      @keydown.enter.prevent="open = !open"
      @keydown.space.prevent="open = !open"
    >
      <span v-if="!selected.length" class="text-slate-500">{{ placeholder ?? 'Sélectionner…' }}</span>
      <span v-for="o in selected" :key="o.value" class="inline-flex items-center gap-1 rounded bg-slate-100 py-0.5 pl-2 pr-1 text-sm text-slate-800">
        {{ o.label }}
        <button type="button" class="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900" :aria-label="`Retirer ${o.label}`" @click.stop="toggle(o.value)"><X :size="12" /></button>
      </span>
      <ChevronDown :size="16" class="pointer-events-none absolute right-3 top-3 text-slate-500" />
    </div>

    <div v-if="open" class="absolute left-0 right-0 z-30 mt-1 rounded-lg border border-slate-200 bg-surface shadow-lg">
      <div class="border-b border-slate-100 p-2"><input v-model="filter" class="input py-1.5" placeholder="Filtrer…" aria-label="Filtrer les options" autofocus /></div>
      <ul :id="id ? id + '-list' : undefined" class="max-h-56 overflow-y-auto py-1" role="listbox" aria-multiselectable="true">
        <li v-for="o in shown" :key="o.value" role="option" :aria-selected="isOn(o.value)">
          <button type="button" class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50" @click="toggle(o.value)">
            <span class="flex h-4 w-4 shrink-0 items-center justify-center rounded border" :class="isOn(o.value) ? 'border-slate-900 bg-slate-900 text-paper' : 'border-slate-300'"><Check v-if="isOn(o.value)" :size="12" /></span>
            {{ o.label }}
          </button>
        </li>
        <li v-if="!shown.length" class="px-3 py-2 text-sm text-slate-400">Aucun résultat.</li>
      </ul>
    </div>
  </div>
</template>
