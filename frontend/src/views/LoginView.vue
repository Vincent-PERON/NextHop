<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Building2, Globe, Network, ShieldCheck } from 'lucide-vue-next'
import { useAuth } from '@/stores/auth'
import { api, ApiError } from '@/api/client'

const auth = useAuth()
const router = useRouter()
const route = useRoute()
const email = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)

// ---- connexion externe (LDAP / Microsoft / Google) : boutons proposés selon la configuration de l'administrateur
const providers = ref<{ type: 'ldap' | 'microsoft' | 'google'; label: string }[]>([])
const ldap = computed(() => providers.value.find((p) => p.type === 'ldap'))
const sso = computed(() => providers.value.filter((p) => p.type !== 'ldap'))
const mode = ref<'local' | 'ldap'>('local')
const icons = { microsoft: Building2, google: Globe, ldap: ShieldCheck }

const ssoErrors: Record<string, string> = {
  denied: 'Connexion refusée : compte non autorisé.',
  failed: 'La connexion a échoué. Réessayez ; si le problème persiste, contactez un administrateur.',
  disabled: "Ce mode de connexion n'est pas activé.",
  unavailable: "Le fournisseur d'identité est momentanément injoignable.",
  not_provisioned: 'Aucun compte IPAM ne correspond à votre identité. Contactez un administrateur.',
}

watch(
  () => route.query.sso_error,
  (code) => {
    if (typeof code !== 'string') return
    error.value = ssoErrors[code] ?? 'Connexion refusée.'
    router.replace({ name: 'login', query: route.query.redirect ? { redirect: route.query.redirect } : {} }) // ne pas laisser le code dans l'URL
  },
  { immediate: true }
)
onMounted(async () => {
  providers.value = await api.get('/auth/providers').catch(() => [])
})

async function submit() {
  busy.value = true
  error.value = ''
  try {
    if (mode.value === 'ldap') await auth.loginLdap(email.value.trim(), password.value)
    else await auth.login(email.value, password.value)
    const target = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') && !route.query.redirect.startsWith('//') ? route.query.redirect : '/'
    router.push(target)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Connexion impossible.'
  } finally {
    busy.value = false
    password.value = ''
  }
}
function switchMode(m: 'local' | 'ldap') {
  mode.value = m
  email.value = ''
  password.value = ''
  error.value = ''
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-slate-50 p-4">
    <div class="w-full max-w-md">
      <div class="mb-6 flex items-center justify-center gap-3">
        <span class="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-brand-500"><Network :size="24" /></span>
        <span class="text-2xl font-bold text-slate-900">IPAM</span>
      </div>
      <form class="card p-8" @submit.prevent="submit">
        <h1 class="mb-6 text-center text-2xl font-bold">Connexion à IPAM</h1>
        <p v-if="error" class="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ error }}</p>

        <template v-if="mode === 'local'">
          <label class="label" for="email">Adresse e-mail</label>
          <input id="email" v-model="email" type="email" class="input mb-4" placeholder="nom@societe.fr" autocomplete="username" required autofocus />
        </template>
        <template v-else>
          <p class="mb-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">Connexion avec votre compte <b>{{ ldap?.label }}</b>.</p>
          <label class="label" for="username">Identifiant</label>
          <input id="username" v-model="email" type="text" class="input mb-4" autocomplete="username" maxlength="256" required autofocus />
        </template>
        <label class="label" for="password">Mot de passe</label>
        <input id="password" v-model="password" type="password" class="input mb-6" placeholder="Mot de passe" autocomplete="current-password" required />
        <button class="btn-primary w-full justify-center" :disabled="busy">{{ busy ? 'Connexion…' : 'Se connecter' }}</button>

        <div v-if="ldap || sso.length" class="mt-6">
          <div class="mb-4 flex items-center gap-3 text-xs uppercase tracking-wider text-slate-400"><span class="h-px flex-1 bg-slate-200" />ou<span class="h-px flex-1 bg-slate-200" /></div>
          <div class="space-y-2">
            <!-- navigation complète (pas de fetch) : le navigateur est redirigé vers le fournisseur -->
            <a v-for="p in sso" :key="p.type" :href="`/api/auth/sso/${p.type}/start`" class="btn-default w-full justify-center">
              <component :is="icons[p.type]" :size="18" /> Se connecter avec {{ p.label }}
            </a>
            <button v-if="ldap && mode === 'local'" type="button" class="btn-default w-full justify-center" @click="switchMode('ldap')"><ShieldCheck :size="18" /> Se connecter avec {{ ldap.label }}</button>
            <button v-if="mode === 'ldap'" type="button" class="btn-default w-full justify-center" @click="switchMode('local')">Utiliser un compte local</button>
          </div>
        </div>
      </form>
    </div>
  </div>
</template>
