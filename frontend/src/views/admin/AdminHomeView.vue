<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import PageHeader from '@/components/PageHeader.vue'
import { useAuth } from '@/stores/auth'
import { useModules } from '@/stores/modules'
import { adminNav, visibleNav, type NavItem } from '@/navigation'

const auth = useAuth()
const modules = useModules()
const gate = computed(() => ({ can: auth.can, isSuperuser: auth.isSuperuser, enabledModules: modules.enabledModules, ldapSsoLicensed: modules.ldapSsoLicensed }))

// Regroupe les items de `adminNav` filtrés selon les droits : les groupes (sous-menus) d'un côté,
// les entrées isolées (ex. « Licence & Modules », « Journal d'audit ») rassemblées sous un groupe « Autres ».
const groups = computed(() => {
  const items = visibleNav(adminNav, gate.value).flatMap((s) => s.items)
  const result: { label: string; items: NavItem[] }[] = []
  const leaves: NavItem[] = []
  for (const item of items) {
    if (item.children) result.push({ label: item.label, items: item.children })
    else leaves.push(item)
  }
  if (leaves.length) result.push({ label: 'Autres', items: leaves })
  return result
})
</script>

<template>
  <PageHeader title="Administration" subtitle="Choisissez une section à configurer." />
  <div class="space-y-6">
    <div v-for="g in groups" :key="g.label">
      <h2 class="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">{{ g.label }}</h2>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <RouterLink
          v-for="item in g.items"
          :key="item.to"
          :to="item.to!"
          class="card flex items-center gap-3 p-4 transition-colors hover:border-brand-400"
        >
          <component :is="item.icon" :size="20" class="shrink-0 text-brand-600" />
          <span class="font-semibold text-slate-800">{{ item.label }}</span>
        </RouterLink>
      </div>
    </div>
  </div>
</template>
