<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const props = defineProps<{ title: string; subtitle?: string }>()
const route = useRoute()
// Fil d'Ariane par défaut : seulement dans l'espace Administration (« Administration / IPAM / Sites »). Les pages de l'application
// affichent directement leur titre ; une page peut fournir le sien par le slot « breadcrumb ».
const sections = computed<string[]>(() => {
  if (!route.path.startsWith('/admin')) return []
  const m = route.meta.section as string | string[] | undefined
  return m ? (Array.isArray(m) ? m : [m]) : []
})
void props
</script>

<template>
  <div class="mb-6 flex flex-wrap items-start justify-between gap-4">
    <div class="min-w-0">
      <slot name="breadcrumb">
        <nav v-if="sections.length" class="mb-2 flex flex-wrap items-center gap-2 text-sm text-slate-500" aria-label="Fil d'Ariane">
          <template v-for="sec in sections.filter((x) => x !== title)" :key="sec"><span>{{ sec }}</span><span class="text-slate-400" aria-hidden="true">/</span></template>
          <span class="text-slate-700">{{ title }}</span>
        </nav>
      </slot>
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="font-bold leading-tight text-slate-900" style="font-size: 22px">{{ title }}</h1>
        <slot name="title-suffix" />
      </div>
      <p v-if="subtitle" class="mt-1.5 text-sm text-slate-600">{{ subtitle }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2"><slot /></div>
  </div>
</template>
