<script setup lang="ts">
import { setThemeMode, themeMode, type ThemeMode } from '@/composables/useTheme'

// Aperçus : couleurs propres à chaque thème (ils montrent l'AUTRE thème, ils ne suivent donc pas le thème actif).
const options: { mode: ThemeMode; label: string; help: string }[] = [
  { mode: 'light', label: 'Clair', help: 'Fond crème, encre graphite' },
  { mode: 'dark', label: 'Sombre', help: 'Fond graphite, texte crème' },
  { mode: 'system', label: 'Système', help: "Suit le réglage de votre appareil" },
]
</script>

<template>
  <div role="radiogroup" aria-label="Thème d'affichage" class="grid gap-3 sm:grid-cols-3">
    <label v-for="o in options" :key="o.mode" class="cursor-pointer">
      <input
        type="radio"
        name="theme"
        class="peer sr-only"
        :value="o.mode"
        :checked="themeMode === o.mode"
        @change="setThemeMode(o.mode)"
      />
      <span
        class="block rounded-lg border border-slate-300 p-3 transition-colors hover:border-slate-400 peer-checked:border-brand-500 peer-checked:ring-2 peer-checked:ring-brand-500/30 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500"
      >
        <!-- aperçu miniature d'une page : barre latérale, titre, carte -->
        <span class="mb-3 block h-20 overflow-hidden rounded-md border border-black/10" aria-hidden="true">
          <span v-if="o.mode !== 'system'" class="flex h-full" :class="o.mode === 'dark' ? 'bg-[#16171a]' : 'bg-[#ece9e2]'">
            <span class="w-1/4" :class="o.mode === 'dark' ? 'bg-[#1e1f22]' : 'bg-[#faf9f5]'" />
            <span class="flex-1 space-y-1.5 p-2">
              <span class="block h-1.5 w-1/2 rounded-full" :class="o.mode === 'dark' ? 'bg-[#f3efe6]' : 'bg-[#1e1f22]'" />
              <span class="block h-8 rounded" :class="o.mode === 'dark' ? 'bg-[#1e1f22]' : 'bg-[#faf9f5]'">
                <span class="mx-1.5 mt-1.5 block h-1 w-1/3 rounded-full bg-[#3f9e7f]" />
              </span>
            </span>
          </span>
          <!-- système : moitié clair, moitié sombre -->
          <span v-else class="flex h-full">
            <span class="flex w-1/2 bg-[#ece9e2]"><span class="w-1/3 bg-[#faf9f5]" /><span class="flex-1 p-1.5"><span class="block h-1.5 w-2/3 rounded-full bg-[#1e1f22]" /><span class="mt-1.5 block h-8 rounded bg-[#faf9f5]" /></span></span>
            <span class="flex w-1/2 bg-[#16171a]"><span class="flex-1 p-1.5"><span class="block h-1.5 w-2/3 rounded-full bg-[#f3efe6]" /><span class="mt-1.5 block h-8 rounded bg-[#1e1f22]" /></span></span>
          </span>
        </span>
        <span class="block text-sm font-semibold text-slate-900">{{ o.label }}</span>
        <span class="block text-xs text-slate-500">{{ o.help }}</span>
      </span>
    </label>
  </div>
</template>
