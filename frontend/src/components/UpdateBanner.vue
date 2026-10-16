<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { CircleArrowUp, ShieldAlert, X } from 'lucide-vue-next'
import { useUpdates } from '@/stores/updates'
import { typeInfo } from '@/composables/updateInfo'

const updates = useUpdates()
const u = computed(() => updates.update)
const info = computed(() => (u.value?.type ? typeInfo[u.value.type] : null))
</script>

<template>
  <div
    v-if="u && updates.bannerVisible"
    class="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-sm"
    :class="u.security ? 'border-red-200 bg-red-50 text-red-800' : 'border-brand-300 bg-brand-50 text-slate-800'"
    role="status"
  >
    <component :is="u.security ? ShieldAlert : CircleArrowUp" :size="20" class="shrink-0" :class="u.security ? 'text-red-600' : 'text-brand-600'" />
    <p class="min-w-0 flex-1">
      <strong class="font-semibold">NextHop {{ u.target }} est disponible</strong>
      <span class="ml-1.5 inline-flex items-center rounded-full px-2.5 py-0.5 align-middle text-xs font-semibold" :class="info?.badge">{{ info?.label }}</span>
      <span v-if="u.security" class="ml-1.5 inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 align-middle text-xs font-semibold text-red-800">Sécurité</span>
      <span v-if="u.requiresMigration" class="ml-1.5 text-slate-600">· modifie la base de données</span>
    </p>
    <RouterLink to="/admin/updates" class="btn-primary btn-sm">Voir la mise à jour</RouterLink>
    <button v-if="!u.security" type="button" class="rounded-md p-1 text-slate-500 hover:bg-black/5 hover:text-slate-800" aria-label="Me le rappeler demain" title="Me le rappeler demain" @click="updates.dismiss()">
      <X :size="16" />
    </button>
  </div>
</template>
