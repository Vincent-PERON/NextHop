<script setup lang="ts">
import { setThemeMode, themeMode, type ThemeMode } from '@/composables/useTheme'

// Aperçus : couleurs propres à chaque thème (ils montrent l'AUTRE thème, ils ne suivent donc pas le thème actif).
const options: { mode: ThemeMode; label: string; help: string }[] = [
  { mode: 'light', label: 'Clair', help: 'Fond gris clair, cartes blanches' },
  { mode: 'dark', label: 'Sombre', help: 'Fond noir bleuté, texte clair' },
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
          <span v-if="o.mode !== 'system'" class="flex h-full" :class="o.mode === 'dark' ? 'bg-[#0c1013]' : 'bg-[#f3f5f7]'">
            <span class="w-1/4" :class="o.mode === 'dark' ? 'bg-[#080a0b]' : 'bg-[#111518]'" />
            <span class="flex-1 space-y-1.5 p-2">
              <span class="block h-1.5 w-1/2 rounded-full" :class="o.mode === 'dark' ? 'bg-[#eff3f8]' : 'bg-[#101417]'" />
              <span class="block h-8 rounded" :class="o.mode === 'dark' ? 'bg-[#151a22]' : 'bg-[#ffffff]'">
                <span class="mx-1.5 mt-1.5 block h-1 w-1/3 rounded-full" :class="o.mode === 'dark' ? 'bg-[#16807a]' : 'bg-[#0a6065]'" />
              </span>
            </span>
          </span>
          <!-- système : moitié clair, moitié sombre -->
          <span v-else class="flex h-full">
            <span class="flex w-1/2 bg-[#f3f5f7]"><span class="w-1/3 bg-[#111518]" /><span class="flex-1 p-1.5"><span class="block h-1.5 w-2/3 rounded-full bg-[#101417]" /><span class="mt-1.5 block h-8 rounded bg-[#ffffff]" /></span></span>
            <span class="flex w-1/2 bg-[#0c1013]"><span class="flex-1 p-1.5"><span class="block h-1.5 w-2/3 rounded-full bg-[#eff3f8]" /><span class="mt-1.5 block h-8 rounded bg-[#151a22]" /></span></span>
          </span>
        </span>
        <span class="block text-sm font-semibold text-slate-900">{{ o.label }}</span>
        <span class="block text-xs text-slate-500">{{ o.help }}</span>
      </span>
    </label>
  </div>
</template>
