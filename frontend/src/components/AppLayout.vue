<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { ArrowLeft, ChevronDown, ChevronRight, LogOut, Menu, Search, Settings, UserRound, X } from 'lucide-vue-next'
import { useAuth } from '@/stores/auth'
import { useModules } from '@/stores/modules'
import { useUpdates } from '@/stores/updates'
import ToastHost from '@/components/ToastHost.vue'
import AppLogo from '@/components/AppLogo.vue'
import UpdateBanner from '@/components/UpdateBanner.vue'
import { adminNav, appNav, visibleNav, type NavItem } from '@/navigation'

const auth = useAuth()
const modules = useModules()
const updates = useUpdates()
const router = useRouter()
const route = useRoute()

const isAdmin = computed(() => route.path.startsWith('/admin'))

// Menus filtrés selon les droits : on ne montre que ce que le serveur laissera ouvrir
const gate = computed(() => ({ can: auth.can, isSuperuser: auth.isSuperuser, enabledModules: modules.enabledModules }))
const nav = computed(() => visibleNav(isAdmin.value ? adminNav : appNav, gate.value))
const adminEntry = computed(() => (gate.value.isSuperuser ? '/admin' : null))
const isActive = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to))

// Menus déroulants : ouverts d'office quand la page courante est dans le groupe, sinon selon le choix de l'utilisateur
const openGroups = reactive<Record<string, boolean>>({})
const groupActive = (item: NavItem) => !!item.children?.some((c) => isActive(c.to))
const groupOpen = (item: NavItem) => openGroups[item.label] ?? groupActive(item)
const toggleGroup = (item: NavItem) => (openGroups[item.label] = !groupOpen(item))

// ---- volet mobile
const sidebarOpen = ref(false)
watch(() => route.fullPath, () => (sidebarOpen.value = false))

// ---- recherche globale : la saisie ouvre la page « Recherche » (résultats complets, façon phpIPAM)
const q = ref(typeof route.query.q === 'string' ? route.query.q : '')
watch(() => route.query.q, (v) => (q.value = typeof v === 'string' ? v : route.name === 'search' ? q.value : ''))
function submitSearch() {
  const term = q.value.trim()
  if (term.length < 2) return
  router.push({ name: 'search', query: { q: term } })
}

// ---- menu utilisateur
const menuOpen = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const onDocClick = (e: MouseEvent) => {
  if (menuRoot.value && !menuRoot.value.contains(e.target as Node)) menuOpen.value = false
}
onMounted(() => {
  document.addEventListener('click', onDocClick)
  // Mises à jour : réservé aux super-utilisateurs (le serveur refuse les autres) ; au plus une lecture toutes les 10 minutes
  if (auth.isSuperuser) {
    updates.restoreDismissal()
    updates.refresh()
  }
})
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
const displayName = computed(() => auth.user?.full_name || auth.user?.email?.split('@')[0] || '')
const initials = computed(() => displayName.value.slice(0, 2).toUpperCase())
</script>

<template>
  <div class="min-h-screen">
    <div v-if="sidebarOpen" class="fixed inset-0 z-40 bg-black/40 md:hidden" @click="sidebarOpen = false" />

    <aside
      class="fixed inset-y-0 left-0 z-50 flex w-[232px] flex-col border-r border-nav-border bg-nav text-nav-fg transition-transform md:translate-x-0"
      :class="sidebarOpen ? 'translate-x-0' : '-translate-x-full'"
      aria-label="Navigation principale"
    >
      <div class="flex items-center gap-3 px-5 pb-5 pt-6">
        <RouterLink to="/" class="leading-tight" aria-label="NextHop, accueil">
          <AppLogo :size="28" on-dark />
          <div v-if="isAdmin" class="mt-1.5 font-mono text-xs font-medium text-brand-400">admin</div>
        </RouterLink>
        <button class="ml-auto text-nav-fg/70 md:hidden" aria-label="Fermer le menu" @click="sidebarOpen = false"><X :size="20" /></button>
      </div>

      <div class="mx-5 mb-4 border-t border-nav-border" role="separator"></div>

      <nav class="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        <div v-for="(g, i) in nav" :key="g.title + i">
          <p v-if="g.title" class="mb-2 px-3 text-[11px] font-medium uppercase tracking-[0.1em] text-nav-muted">{{ g.title }}</p>
          <div :class="g.title ? 'ml-4' : ''">
          <template v-for="i in g.items" :key="i.label">
            <RouterLink
              v-if="!i.children"
              :to="i.to!"
              class="mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-nav-fg transition-colors hover:bg-white/5"
              :class="{ 'bg-nav-active! font-semibold text-white': isActive(i.to!) }"
            >
              <component :is="i.icon" :size="18" :stroke-width="1.75" class="shrink-0" /> {{ i.label }}
              <span v-if="i.to === '/admin/updates' && updates.update" class="ml-auto h-2.5 w-2.5 rounded-full" :class="updates.update.security ? 'bg-red-500' : 'bg-brand-400'" aria-label="Mise à jour disponible" role="img" />
            </RouterLink>

            <div v-else class="mb-0.5">
              <button
                type="button"
                class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-nav-fg transition-colors hover:bg-white/5"
                :class="{ 'font-semibold text-white': groupActive(i) }"
                :aria-expanded="groupOpen(i)"
                :aria-controls="'submenu-' + i.label"
                @click="toggleGroup(i)"
              >
                <component :is="i.icon" :size="18" :stroke-width="1.75" class="shrink-0" /> {{ i.label }}
                <ChevronRight :size="16" class="ml-auto transition-transform" :class="groupOpen(i) ? 'rotate-90' : ''" />
              </button>
              <div v-show="groupOpen(i)" :id="'submenu-' + i.label" class="mt-0.5 space-y-0.5">
                <RouterLink
                  v-for="c in i.children"
                  :key="c.to"
                  :to="c.to"
                  class="flex items-center gap-3 rounded-lg py-2 pl-10 pr-3 text-sm text-nav-fg/85 transition-colors hover:bg-white/5"
                  :class="{ 'bg-nav-active! font-semibold text-white': isActive(c.to) }"
                >
                  {{ c.label }}
                </RouterLink>
              </div>
            </div>
          </template>
          </div>
        </div>
      </nav>

      <div class="px-3 pb-5">
        <RouterLink v-if="!isAdmin && adminEntry" :to="adminEntry" class="btn-admin w-full justify-center"><Settings :size="18" /> Administration<span v-if="updates.update" class="h-2 w-2 rounded-full bg-white" aria-label="Mise à jour disponible" role="img" /></RouterLink>
        <RouterLink v-else-if="isAdmin" to="/" class="btn-secondary w-full justify-center"><ArrowLeft :size="18" /> Retour à l'application</RouterLink>
        <p class="mt-3 text-center text-xs text-slate-500">
          <a href="https://github.com/Vincent-PERON/NextHop" target="_blank" rel="noopener noreferrer" class="underline hover:text-slate-700">Code source</a> · AGPL-3.0
        </p>
      </div>
    </aside>

    <div class="md:pl-[232px]">
      <header class="flex items-center gap-3 px-4 pt-5 md:px-10">
        <button class="btn-default px-2.5 md:hidden" aria-label="Ouvrir le menu" @click="sidebarOpen = true"><Menu :size="18" /></button>

        <form v-if="!isAdmin" class="flex w-full max-w-lg gap-2" role="search" @submit.prevent="submitSearch">
          <div class="relative min-w-0 flex-1">
            <Search :size="16" class="pointer-events-none absolute left-3.5 top-3 text-slate-500" />
            <input v-model="q" type="search" minlength="2" maxlength="100" placeholder="Rechercher IP, sous-réseau, hôte, MAC, VLAN, baie, circuit…" aria-label="Recherche globale" class="input pl-10" />
          </div>
          <button type="submit" class="btn-default" aria-label="Lancer la recherche"><Search :size="16" /><span class="hidden lg:inline">Rechercher</span></button>
        </form>

        <div class="ml-auto flex items-center gap-2">
          <div ref="menuRoot" class="relative">
            <button class="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-surface" aria-haspopup="menu" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">
              <span class="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 font-mono text-xs font-semibold text-paper">{{ initials }}</span>
              <span class="hidden text-sm font-semibold text-slate-900 sm:inline">{{ displayName }}</span>
              <ChevronDown :size="14" class="text-slate-500" />
            </button>
            <div v-if="menuOpen" class="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-slate-200 bg-surface py-1 shadow-lg" role="menu">
              <p class="truncate px-4 py-2 text-xs text-slate-500">{{ auth.user?.email }}</p>
              <RouterLink to="/account" class="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50" role="menuitem" @click="menuOpen = false"><UserRound :size="16" /> Mon compte</RouterLink>
              <button class="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50" role="menuitem" @click="auth.logout()"><LogOut :size="16" /> Déconnexion</button>
            </div>
          </div>
        </div>
      </header>

      <main class="min-w-0 px-4 pb-10 pt-5 md:px-10">
        <UpdateBanner v-if="auth.isSuperuser" />
        <RouterView />
      </main>
    </div>
    <ToastHost />
  </div>
</template>
