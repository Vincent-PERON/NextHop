import { ref } from 'vue'

export type ThemeMode = 'system' | 'light' | 'dark'
const KEY = 'nexthop-theme'
const META_COLOR = { light: '#f3f5f7', dark: '#0c1013' }

const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null

function read(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch {
    /* stockage indisponible (navigation privée…) : le thème suit le système */
  }
  return 'system'
}

/** Préférence de l'utilisateur (« system » = suit le réglage de l'appareil). */
export const themeMode = ref<ThemeMode>(read())
/** Thème réellement affiché. */
export const resolvedTheme = ref<'light' | 'dark'>('light')

function apply() {
  const resolved = themeMode.value === 'system' ? (query?.matches ? 'dark' : 'light') : themeMode.value
  resolvedTheme.value = resolved
  document.documentElement.setAttribute('data-theme', resolved)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLOR[resolved])
}

export function setThemeMode(mode: ThemeMode) {
  themeMode.value = mode
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    /* la préférence ne sera pas mémorisée, le thème change quand même */
  }
  apply()
}

/** À appeler une fois au démarrage : synchronise l'état et suit les changements du système. */
export function initTheme() {
  apply()
  query?.addEventListener('change', () => {
    if (themeMode.value === 'system') apply()
  })
}
