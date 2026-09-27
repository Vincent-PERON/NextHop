<script setup lang="ts">
import { Monitor, Moon, Sun } from 'lucide-vue-next'
import { setThemeMode, themeMode, type ThemeMode } from '@/composables/useTheme'

const options: { mode: ThemeMode; label: string; icon: any }[] = [
  { mode: 'light', label: 'Thème clair', icon: Sun },
  { mode: 'system', label: 'Thème du système', icon: Monitor },
  { mode: 'dark', label: 'Thème sombre', icon: Moon },
]
</script>

<template>
  <div class="inline-flex rounded-lg border border-slate-300 bg-surface p-0.5" role="group" aria-label="Thème d'affichage">
    <button
      v-for="o in options"
      :key="o.mode"
      type="button"
      class="flex h-8 w-8 items-center justify-center rounded-md transition-colors"
      :class="themeMode === o.mode ? 'bg-slate-900 text-paper' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'"
      :aria-pressed="themeMode === o.mode"
      :aria-label="o.label"
      :title="o.label"
      @click="setThemeMode(o.mode)"
    >
      <component :is="o.icon" :size="15" />
    </button>
  </div>
</template>
