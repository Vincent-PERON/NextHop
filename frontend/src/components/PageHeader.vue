<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ChevronsRight, House } from 'lucide-vue-next'

const props = defineProps<{ title: string; subtitle?: string }>()
const route = useRoute()
const sections = computed<string[]>(() => {
  const m = route.meta.section as string | string[] | undefined
  return m ? (Array.isArray(m) ? m : [m]) : []
})
const home = computed(() => (route.path.startsWith('/admin') ? '/admin/sites' : '/'))
void props
</script>

<template>
  <div class="mb-5 flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0">
      <slot name="breadcrumb">
        <nav class="mb-2 flex items-center gap-1.5 text-sm text-slate-500" aria-label="Fil d'Ariane">
          <RouterLink :to="home" class="text-slate-600 hover:text-slate-900" aria-label="Accueil"><House :size="16" /></RouterLink>
          <template v-for="sec in sections" :key="sec"><ChevronsRight :size="14" class="text-slate-400" /><span>{{ sec }}</span></template>
          <ChevronsRight :size="14" class="text-slate-400" /><span class="text-slate-700">{{ title }}</span>
        </nav>
      </slot>
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="text-2xl font-bold text-slate-900">{{ title }}</h1>
        <slot name="title-suffix" />
      </div>
      <p v-if="subtitle" class="mt-1 text-slate-600">{{ subtitle }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2"><slot /></div>
  </div>
</template>
