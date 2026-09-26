<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeft, ArrowRight } from 'lucide-vue-next'

export interface Group { name: string; options: { value: string; label: string }[] }
const props = defineProps<{ modelValue: string[]; groups: Group[]; id?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()

const leftPick = ref<string[]>([])
const rightPick = ref<string[]>([])

const available = computed(() =>
  props.groups.map((g) => ({ name: g.name, options: g.options.filter((o) => !props.modelValue.includes(o.value)) })).filter((g) => g.options.length)
)
const chosen = computed(() => props.groups.flatMap((g) => g.options).filter((o) => props.modelValue.includes(o.value)))

function add() {
  emit('update:modelValue', [...props.modelValue, ...leftPick.value])
  leftPick.value = []
}
function remove() {
  emit('update:modelValue', props.modelValue.filter((v) => !rightPick.value.includes(v)))
  rightPick.value = []
}
</script>

<template>
  <div class="grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-start">
    <div>
      <p class="mb-1 text-center font-medium text-slate-700">Disponible</p>
      <select :id="id" v-model="leftPick" multiple size="10" class="input h-56 py-1" aria-label="Types d'objets disponibles" @dblclick="add">
        <optgroup v-for="g in available" :key="g.name" :label="g.name">
          <option v-for="o in g.options" :key="o.value" :value="o.value">{{ o.label }}</option>
        </optgroup>
      </select>
    </div>
    <div class="flex gap-2 md:flex-col md:justify-center md:pt-24">
      <button type="button" class="btn-sm inline-flex items-center justify-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 font-semibold text-white hover:bg-green-700 disabled:opacity-50" :disabled="!leftPick.length" @click="add"><ArrowRight :size="14" /> Ajouter</button>
      <button type="button" class="btn-sm inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-50" :disabled="!rightPick.length" @click="remove"><ArrowLeft :size="14" /> Supprimer</button>
    </div>
    <div>
      <p class="mb-1 text-center font-medium text-slate-700">Sélectionné</p>
      <select v-model="rightPick" multiple size="10" class="input h-56 py-1" aria-label="Types d'objets sélectionnés" @dblclick="remove">
        <option v-for="o in chosen" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
    </div>
  </div>
</template>
