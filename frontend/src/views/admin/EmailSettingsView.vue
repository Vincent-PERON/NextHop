<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Send, ShieldAlert } from 'lucide-vue-next'
import { api, ApiError } from '@/api/client'
import { useAuth } from '@/stores/auth'
import PageHeader from '@/components/PageHeader.vue'
import { toast } from '@/composables/useUi'

const auth = useAuth()
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const errors = ref<Record<string, string>>({})
const hasPassword = ref(false)
const configured = ref(false)
const clearPassword = ref(false)

const form = reactive({
  enabled: false,
  host: '',
  port: 587 as number | null,
  security: 'starttls' as 'none' | 'starttls' | 'tls',
  username: '',
  password: '',
  from_email: '',
  from_name: '',
})

const securityOptions = [
  { value: 'starttls', label: 'STARTTLS (port 587)', port: 587 },
  { value: 'tls', label: 'TLS implicite (port 465)', port: 465 },
  { value: 'none', label: 'Aucun chiffrement (port 25)', port: 25 },
]

async function load() {
  try {
    const s = await api.get('/admin/smtp')
    Object.assign(form, { enabled: s.enabled, host: s.host, port: s.port, security: s.security, username: s.username ?? '', from_email: s.from_email, from_name: s.from_name ?? '', password: '' })
    hasPassword.value = s.has_password
    configured.value = s.configured
  } finally {
    loading.value = false
  }
}
onMounted(load)

// Propose le port usuel quand on change de mode de chiffrement (sans écraser un port personnalisé)
watch(() => form.security, (now, before) => {
  const usual = securityOptions.map((o) => o.port)
  if (form.port === null || usual.includes(form.port)) form.port = securityOptions.find((o) => o.value === now)?.port ?? form.port
  void before
})

const authWithoutTls = computed(() => form.security === 'none' && !!form.username.trim())

async function save() {
  saving.value = true
  error.value = ''
  errors.value = {}
  const body: Record<string, unknown> = {
    enabled: form.enabled,
    host: form.host.trim(),
    port: Number(form.port),
    security: form.security,
    username: form.username.trim() || null,
    from_email: form.from_email.trim(),
    from_name: form.from_name.trim() || null,
  }
  if (clearPassword.value) body.password = null
  else if (form.password) body.password = form.password
  try {
    const s = await api.put('/admin/smtp', body)
    hasPassword.value = s.has_password
    configured.value = true
    form.password = ''
    clearPassword.value = false
    toast('Paramètres e-mail enregistrés.')
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = e.fieldErrors
      error.value = e.message
    } else error.value = 'Erreur inattendue.'
  } finally {
    saving.value = false
  }
}

// ---- e-mail de test
const testTo = ref(auth.user?.email ?? '')
const testing = ref(false)
const testResult = ref<null | { ok: boolean; text: string }>(null)
async function sendTest() {
  testing.value = true
  testResult.value = null
  try {
    await api.post('/admin/smtp/test', { to: testTo.value.trim() })
    testResult.value = { ok: true, text: `E-mail de test envoyé à ${testTo.value.trim()}.` }
  } catch (e) {
    testResult.value = { ok: false, text: e instanceof ApiError ? e.message : 'Envoi impossible.' }
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <PageHeader title="Paramètres e-mails" subtitle="Serveur et compte SMTP utilisés par l'application pour envoyer des e-mails." />

  <form v-if="!loading" class="space-y-5" @submit.prevent="save">
    <p v-if="error" class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{{ error }}</p>

    <section class="card p-6">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-xl font-bold">Serveur SMTP</h2>
        <label class="flex cursor-pointer items-center gap-3 text-sm font-semibold text-slate-700">
          <button type="button" role="switch" :aria-checked="form.enabled" aria-label="Activer l'envoi d'e-mails" class="relative h-6 w-11 rounded-full transition-colors" :class="form.enabled ? 'bg-slate-900' : 'bg-slate-300'" @click="form.enabled = !form.enabled">
            <span class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface transition-transform" :class="form.enabled ? 'translate-x-5' : ''" />
          </button>
          {{ form.enabled ? 'Envoi activé' : 'Envoi désactivé' }}
        </label>
      </div>
      <div class="grid gap-4 md:grid-cols-6">
        <div class="md:col-span-3">
          <label class="label" for="host">Serveur (hôte)</label>
          <input id="host" v-model="form.host" class="input" placeholder="smtp.exemple.fr" maxlength="253" required autocomplete="off" />
          <p v-if="errors.host" class="mt-1 text-xs text-red-600">{{ errors.host }}</p>
        </div>
        <div class="md:col-span-1">
          <label class="label" for="port">Port</label>
          <input id="port" v-model.number="form.port" type="number" min="1" max="65535" class="input" required />
          <p v-if="errors.port" class="mt-1 text-xs text-red-600">{{ errors.port }}</p>
        </div>
        <div class="md:col-span-2">
          <label class="label" for="security">Chiffrement</label>
          <select id="security" v-model="form.security" class="input">
            <option v-for="o in securityOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </div>
      </div>
      <p v-if="form.security === 'none'" class="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
        <ShieldAlert :size="16" class="mt-0.5 shrink-0" /> Sans chiffrement, les e-mails circulent en clair sur le réseau. L'authentification est alors refusée.
      </p>
    </section>

    <section class="card p-6">
      <h2 class="mb-4 text-xl font-bold">Compte SMTP</h2>
      <div class="grid gap-4 md:grid-cols-2">
        <div>
          <label class="label" for="username">Identifiant</label>
          <input id="username" v-model="form.username" class="input" placeholder="compte@exemple.fr" maxlength="254" autocomplete="off" />
          <p v-if="errors.username" class="mt-1 text-xs text-red-600">{{ errors.username }}</p>
        </div>
        <div>
          <label class="label" for="password">Mot de passe</label>
          <input id="password" v-model="form.password" type="password" class="input" :placeholder="hasPassword && !clearPassword ? '•••••••• (inchangé si vide)' : ''" maxlength="256" autocomplete="new-password" :disabled="clearPassword" />
          <label v-if="hasPassword" class="mt-2 flex items-center gap-2 text-xs text-slate-600"><input v-model="clearPassword" type="checkbox" class="h-4 w-4" /> Effacer le mot de passe enregistré</label>
          <p class="mt-1 text-xs text-slate-500">Stocké chiffré ; il n'est jamais réaffiché.</p>
        </div>
        <div>
          <label class="label" for="from_email">Adresse d'expédition</label>
          <input id="from_email" v-model="form.from_email" type="email" class="input" placeholder="ipam@exemple.fr" maxlength="254" required />
          <p v-if="errors.from_email" class="mt-1 text-xs text-red-600">{{ errors.from_email }}</p>
        </div>
        <div>
          <label class="label" for="from_name">Nom d'expéditeur</label>
          <input id="from_name" v-model="form.from_name" class="input" placeholder="NextHop" maxlength="100" />
        </div>
      </div>
      <p v-if="authWithoutTls" class="mt-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        <ShieldAlert :size="16" class="mt-0.5 shrink-0" /> Choisissez STARTTLS ou TLS pour utiliser un compte : l'authentification sans chiffrement est refusée.
      </p>
    </section>

    <div class="flex justify-end"><button class="btn-primary" :disabled="saving">{{ saving ? 'Enregistrement…' : 'Enregistrer' }}</button></div>
  </form>

  <section class="card mt-5 p-6">
    <h2 class="mb-1 text-xl font-bold">E-mail de test</h2>
    <p class="mb-4 text-sm text-slate-600">Envoie un message avec la configuration <b>enregistrée</b> (enregistrez d'abord vos modifications).</p>
    <form class="flex flex-wrap items-end gap-3" @submit.prevent="sendTest">
      <div class="min-w-64 flex-1">
        <label class="label" for="to">Destinataire</label>
        <input id="to" v-model="testTo" type="email" class="input" maxlength="254" required />
      </div>
      <button class="btn-secondary" :disabled="testing || !configured"><Send :size="16" /> {{ testing ? 'Envoi…' : 'Envoyer un e-mail de test' }}</button>
    </form>
    <p v-if="testResult" class="mt-3 rounded-lg px-3 py-2 text-sm" :class="testResult.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'" role="status">{{ testResult.text }}</p>
  </section>
</template>
