<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { ArrowLeft, Bell, ChevronDown, ChevronRight, LogOut, Menu, Search, Settings, UserRound, X } from 'lucide-vue-next'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import ToastHost from '@/components/ToastHost.vue'
import AppLogo from '@/components/AppLogo.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import { adminHome, adminNav, appNav, visibleNav, type NavItem } from '@/navigation'

const auth = useAuth()
const router = useRouter()
const route = useRoute()

const isAdmin = computed(() => route.path.startsWith('/admin'))

// Menus filtrés selon les droits : on ne montre que ce que le serveur laissera ouvrir
const gate = computed(() => ({ can: auth.can, isSuperuser: auth.isSuperuser }))
const nav = computed(() => visibleNav(isAdmin.value ? adminNav : appNav, gate.value))
const adminEntry = computed(() => adminHome(gate.value))
const isActive = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to))

// Menus déroulants : ouverts d'office quand la page courante est dans le groupe, sinon selon le choix de l'utilisateur
const openGroups = reactive<Record<string, boolean>>({})
const groupActive = (item: NavItem) => !!item.children?.some((c) => isActive(c.to))
const groupOpen = (item: NavItem) => openGroups[item.label] ?? groupActive(item)
const toggleGroup = (item: NavItem) => (openGroups[item.label] = !groupOpen(item))

// ---- volet mobile
const sidebarOpen = ref(false)
watch(() => route.fullPath, () => (sidebarOpen.value = false))

// ---- recherche globale
const q = ref('')
const results = ref<any>(null)
let timer: ReturnType<typeof setTimeout>
watch(q, (v) => {
  clearTimeout(timer)
  if (v.trim().length < 2) return (results.value = null)
  timer = setTimeout(async () => {
    try { results.value = await api.get('/search', { q: v.trim() }) } catch { results.value = null }
  }, 250)
})
const hasResults = computed(() => results.value && Object.values(results.value).some((l: any) => l.length))
function go(path: string) {
  q.value = ''
  results.value = null
  router.push(path)
}

// ---- menu utilisateur
const menuOpen = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const onDocClick = (e: MouseEvent) => {
  if (menuRoot.value && !menuRoot.value.contains(e.target as Node)) menuOpen.value = false
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
const displayName = computed(() => auth.user?.full_name || auth.user?.email?.split('@')[0] || '')
const initials = computed(() => displayName.value.slice(0, 2).toUpperCase())
</script>

<template>
  <div class="min-h-screen">
    <div v-if="sidebarOpen" class="fixed inset-0 z-40 bg-black/40 md:hidden" @click="sidebarOpen = false" />

    <aside
      class="fixed inset-y-0 left-0 z-50 flex w-[260px] flex-col border-r border-nav-border bg-nav text-nav-fg transition-transform md:translate-x-0"
      :class="sidebarOpen ? 'translate-x-0' : '-translate-x-full'"
      aria-label="Navigation principale"
    >
      <div class="flex items-center gap-3 px-5 py-5">
        <RouterLink to="/" class="leading-tight" aria-label="NextHop, accueil">
          <AppLogo :size="30" />
          <div v-if="isAdmin" class="mt-1.5 font-mono text-xs font-medium text-brand-600">admin</div>
        </RouterLink>
        <button class="ml-auto text-nav-fg/70 md:hidden" aria-label="Fermer le menu" @click="sidebarOpen = false"><X :size="20" /></button>
      </div>

      <nav class="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        <div v-for="g in nav" :key="g.title">
          <p class="mb-2 px-3 text-xs font-bold uppercase tracking-wider text-slate-400">{{ g.title }}</p>
          <template v-for="i in g.items" :key="i.label">
            <RouterLink
              v-if="!i.children"
              :to="i.to!"
              class="mb-1 flex items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-[0.95rem] text-nav-fg/90 transition-colors hover:bg-nav-active"
              :class="{ 'border-nav-border! bg-nav-active! font-semibold text-nav-fg': isActive(i.to!) }"
            >
              <component :is="i.icon" :size="18" /> {{ i.label }}
            </RouterLink>

            <div v-else class="mb-1">
              <button
                type="button"
                class="flex w-full items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-left text-[0.95rem] text-nav-fg/90 transition-colors hover:bg-nav-active"
                :class="{ 'font-semibold text-nav-fg': groupActive(i) }"
                :aria-expanded="groupOpen(i)"
                :aria-controls="'submenu-' + i.label"
                @click="toggleGroup(i)"
              >
                <component :is="i.icon" :size="18" /> {{ i.label }}
                <ChevronRight :size="16" class="ml-auto transition-transform" :class="groupOpen(i) ? 'rotate-90' : ''" />
              </button>
              <div v-show="groupOpen(i)" :id="'submenu-' + i.label" class="mt-1 space-y-1">
                <RouterLink
                  v-for="c in i.children"
                  :key="c.to"
                  :to="c.to"
                  class="flex items-center gap-3 rounded-lg border border-transparent py-2 pl-10 pr-3 text-[0.9rem] text-nav-fg/80 transition-colors hover:bg-nav-active"
                  :class="{ 'border-nav-border! bg-nav-active! font-semibold text-nav-fg': isActive(c.to) }"
                >
                  {{ c.label }}
                </RouterLink>
              </div>
            </div>
          </template>
        </div>
      </nav>

      <div class="px-3 pb-4">
        <RouterLink v-if="!isAdmin && adminEntry" :to="adminEntry" class="btn-secondary w-full justify-center"><Settings :size="18" /> Administration</RouterLink>
        <RouterLink v-else-if="isAdmin" to="/" class="btn-secondary w-full justify-center"><ArrowLeft :size="18" /> Retour à l'application</RouterLink>
      </div>
    </aside>

    <div class="md:pl-[260px]">
      <header class="flex items-center gap-3 px-4 pt-4 md:px-6">
        <button class="btn-default px-2.5 md:hidden" aria-label="Ouvrir le menu" @click="sidebarOpen = true"><Menu :size="18" /></button>

        <div v-if="!isAdmin" class="relative w-full max-w-md">
          <Search :size="16" class="pointer-events-none absolute left-3.5 top-3 text-slate-500" />
          <input v-model="q" type="search" placeholder="Rechercher IP, sous-réseau, hôte, MAC, rack…" aria-label="Recherche globale" class="input pl-10" />
          <div v-if="results" class="absolute left-0 right-0 top-12 z-30 max-h-96 overflow-y-auto rounded-lg border border-slate-200 bg-surface text-sm text-slate-700 shadow-lg">
            <p v-if="!hasResults" class="px-4 py-3 text-slate-500">Aucun résultat.</p>
            <template v-for="(label, key) in { sites: 'Sites', subnets: 'Sous-réseaux', ips: 'Adresses IP', racks: 'Racks', devices: 'Équipements' }" :key="key">
              <template v-if="results[key]?.length">
                <div class="bg-slate-50 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">{{ label }}</div>
                <button v-for="r in results[key]" :key="key + r.id" class="block w-full px-4 py-2 text-left hover:bg-slate-50"
                  @click="go(key === 'sites' ? `/sites/${r.id}` : key === 'subnets' ? `/subnets/${r.id}` : key === 'ips' ? `/subnets/${r.subnet_id}?ip=${r.ip}` : key === 'racks' ? `/racks/${r.id}` : auth.isSuperuser ? `/admin/racks/devices?q=${encodeURIComponent(r.name ?? '')}` : r.rack_id ? `/racks/${r.rack_id}` : '/racks')">
                  <span class="font-mono">{{ r.cidr ?? r.ip ?? r.name }}</span>
                  <span v-if="(r.name && (r.cidr || r.ip)) || r.hostname" class="ml-2 text-slate-500">{{ r.name ?? r.hostname }}</span>
                </button>
              </template>
            </template>
          </div>
        </div>

        <div class="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <RouterLink v-if="auth.isSuperuser" to="/admin/audit" class="relative rounded-full p-2 text-slate-700 hover:bg-surface" title="Journal d'audit" aria-label="Journal d'audit"><Bell :size="20" /></RouterLink>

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

      <main class="min-w-0 p-4 md:p-6"><RouterView /></main>
    </div>
    <ToastHost />
  </div>
</template>
