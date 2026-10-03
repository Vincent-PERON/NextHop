<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { CheckCircle2, Copy, TriangleAlert, XCircle } from 'lucide-vue-next'
import { api, ApiError, listAll } from '@/api/client'
import { toast } from '@/composables/useUi'
import PageHeader from '@/components/PageHeader.vue'
import FormRow from '@/components/FormRow.vue'

type Type = 'ldap' | 'microsoft' | 'google'
interface Provider {
  type: Type
  licensed: boolean
  configured: boolean
  enabled: boolean
  label: string
  auto_create: boolean
  default_group_id: number | null
  config: Record<string, any>
  has_secret: boolean
  redirect_uri: string | null
}
interface Check { label: string; ok: boolean; detail?: string }
interface Field { key: string; label: string; help?: string; kind?: 'text' | 'checkbox' | 'textarea'; required?: boolean; placeholder?: string }

const tabs: { type: Type; title: string; secretLabel: string }[] = [
  { type: 'ldap', title: 'LDAP / Active Directory', secretLabel: 'Mot de passe du compte de service' },
  { type: 'microsoft', title: 'Microsoft (Entra ID)', secretLabel: 'Secret client' },
  { type: 'google', title: 'Google Workspace', secretLabel: 'Secret client' },
]
const fieldsByType: Record<Type, Field[]> = {
  ldap: [
    { key: 'url', label: "URL de l'annuaire", required: true, placeholder: 'ldaps://ldap.exemple.fr:636', help: 'ldaps:// (recommandé) ou ldap:// avec STARTTLS. Le certificat du serveur est toujours vérifié.' },
    { key: 'start_tls', label: 'Utiliser STARTTLS (avec ldap://)', kind: 'checkbox' },
    { key: 'bind_dn', label: 'DN du compte de service', required: true, placeholder: 'cn=ipam,ou=services,dc=exemple,dc=fr', help: "Compte en lecture seule qui recherche l'utilisateur ; le mot de passe de l'utilisateur est ensuite vérifié par une connexion à son nom." },
    { key: 'base_dn', label: 'DN de base des utilisateurs', required: true, placeholder: 'ou=personnes,dc=exemple,dc=fr' },
    { key: 'login_attribute', label: "Attribut d'identifiant", required: true, placeholder: 'uid', help: 'uid (OpenLDAP) ou sAMAccountName (Active Directory).' },
    { key: 'extra_filter', label: 'Filtre complémentaire (facultatif)', placeholder: '(memberOf=CN=ipam,OU=Groupes,DC=exemple,DC=fr)', help: 'Restreint qui peut se connecter, par exemple aux membres d’un groupe.' },
    { key: 'email_attribute', label: "Attribut de l'e-mail", required: true, placeholder: 'mail', help: "L'adresse e-mail identifie le compte NextHop : sans elle, la connexion est refusée." },
    { key: 'first_name_attribute', label: 'Attribut du prénom', required: true, placeholder: 'givenName' },
    { key: 'last_name_attribute', label: 'Attribut du nom', required: true, placeholder: 'sn' },
    { key: 'ca_certificate', label: "Autorité de certification (PEM, facultatif)", kind: 'textarea', help: "Pour un annuaire dont le certificat est signé par une autorité privée. Remplace la liste d'autorités par défaut." },
  ],
  microsoft: [
    { key: 'tenant_id', label: 'ID du locataire (tenant)', required: true, placeholder: '00000000-0000-0000-0000-000000000000', help: "Seuls les comptes de ce locataire peuvent se connecter. « common » / « organizations » sont refusés." },
    { key: 'client_id', label: "ID de l'application (client)", required: true, placeholder: '00000000-0000-0000-0000-000000000000' },
    { key: 'public_url', label: "URL publique de l'application", required: true, placeholder: 'https://ipam.exemple.fr', help: "Adresse par laquelle les utilisateurs accèdent à NextHop (https ; http n'est toléré que pour localhost)." },
  ],
  google: [
    { key: 'client_id', label: 'ID client OAuth', required: true, placeholder: '123456-abc.apps.googleusercontent.com' },
    { key: 'hosted_domain', label: 'Domaine Google Workspace', required: true, placeholder: 'exemple.fr', help: 'Seuls les comptes de ce domaine (et avec e-mail vérifié) peuvent se connecter ; les comptes Gmail personnels sont refusés.' },
    { key: 'public_url', label: "URL publique de l'application", required: true, placeholder: 'https://ipam.exemple.fr', help: "Adresse par laquelle les utilisateurs accèdent à NextHop (https ; http n'est toléré que pour localhost)." },
  ],
}

const active = ref<Type>('ldap')
const providers = reactive<Record<string, Provider>>({})
const groups = ref<{ value: number; label: string }[]>([])
const secrets = reactive<Record<string, string>>({})
const clearSecret = reactive<Record<string, boolean>>({})
const errors = ref<Record<string, string>>({})
const error = ref('')
const busy = ref(false)
const testUser = ref('')
const testing = ref(false)
const checks = ref<Check[] | null>(null)

const p = computed(() => providers[active.value])
const tab = computed(() => tabs.find((t) => t.type === active.value)!)
const redirectUri = computed(() => (p.value?.config.public_url ? `${String(p.value.config.public_url).replace(/\/$/, '')}/api/auth/sso/${active.value}/callback` : ''))

onMounted(async () => {
  const [list, g] = await Promise.all([api.get<Provider[]>('/admin/auth-providers'), listAll('groups').catch(() => [])])
  for (const item of list) {
    // l'URL publique est proposée d'après l'adresse actuelle du navigateur
    if (item.type !== 'ldap' && !item.config.public_url) item.config.public_url = window.location.origin
    providers[item.type] = item
  }
  groups.value = g.map((x: any) => ({ value: x.id, label: x.name }))
})

function pick(t: Type) {
  active.value = t
  errors.value = {}
  error.value = ''
  checks.value = null
}

async function save() {
  busy.value = true
  errors.value = {}
  error.value = ''
  checks.value = null
  const cur = p.value
  const config = { ...cur.config }
  for (const k of Object.keys(config)) if (typeof config[k] === 'string') config[k] = config[k].trim() || null
  const body: Record<string, unknown> = { enabled: cur.enabled, label: cur.label.trim(), auto_create: cur.auto_create, default_group_id: cur.default_group_id || null, config }
  if (clearSecret[active.value]) body.secret = null
  else if (secrets[active.value]) body.secret = secrets[active.value]
  try {
    const saved = await api.put<Provider>(`/admin/auth-providers/${active.value}`, body)
    providers[active.value] = saved
    secrets[active.value] = ''
    clearSecret[active.value] = false
    toast('Enregistré.')
  } catch (e) {
    if (e instanceof ApiError) {
      // les erreurs de champ arrivent sous la forme « config.url »
      errors.value = Object.fromEntries(Object.entries(e.fieldErrors).map(([k, v]) => [k.replace(/^config\./, ''), v]))
      error.value = e.message
    } else error.value = 'Erreur inattendue.'
  } finally {
    busy.value = false
  }
}

async function runTest() {
  testing.value = true
  checks.value = null
  try {
    const r = await api.post<{ ok: boolean; checks: Check[] }>(`/admin/auth-providers/${active.value}/test`, testUser.value.trim() ? { username: testUser.value.trim() } : {})
    checks.value = r.checks
  } catch (e) {
    checks.value = [{ label: 'Test', ok: false, detail: e instanceof ApiError ? e.message : 'Échec du test.' }]
  } finally {
    testing.value = false
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast('Copié.')
  } catch {
    toast('Copie impossible : sélectionnez le texte.', 'error')
  }
}
</script>

<template>
  <PageHeader title="Connexion externe (LDAP / SSO)" subtitle="Permet de se connecter avec un annuaire LDAP, un compte Microsoft ou un compte Google Workspace." />

  <p v-if="p && !p.licensed" class="mb-4 flex items-start gap-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
    <TriangleAlert :size="16" class="mt-0.5 shrink-0" />
    <span>Aucune licence valide : la connexion LDAP/SSO reste inactive, même si elle est configurée. <RouterLink to="/admin/license" class="font-semibold underline">Gérer la licence</RouterLink>.</span>
  </p>

  <p class="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
    La connexion par e-mail et mot de passe locale reste toujours disponible (accès de secours). Un compte créé automatiquement est un
    utilisateur classique : <b>lecture seule</b>, jamais super-utilisateur ; ses droits d'écriture viennent de ses groupes.
    Un compte existant est rapproché par adresse e-mail à la première connexion.
  </p>

  <div class="mb-4 flex flex-wrap gap-1 border-b border-slate-200" role="tablist">
    <button
      v-for="t in tabs" :key="t.type" role="tab" :aria-selected="active === t.type"
      class="-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium"
      :class="active === t.type ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'"
      @click="pick(t.type)"
    >
      {{ t.title }}
      <span v-if="providers[t.type]" class="badge" :class="providers[t.type].enabled ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-600'">{{ providers[t.type].enabled ? 'Actif' : 'Inactif' }}</span>
    </button>
  </div>

  <form v-if="p" class="card px-4 pb-4 pt-3 md:px-8" novalidate @submit.prevent="save">
    <p v-if="error" class="my-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ error }}</p>

    <FormRow>
      <label class="flex items-center gap-3"><input v-model="p.enabled" type="checkbox" class="h-4 w-4 rounded border-slate-300" /><span class="font-medium text-slate-800">Activer ce mode de connexion</span></label>
      <p class="mt-1 text-sm text-slate-500">Un bouton apparaît sur la page de connexion. Testez avant d'activer.</p>
    </FormRow>
    <FormRow label="Libellé du bouton" for-id="pv-label" required :error="errors.label"><input id="pv-label" v-model="p.label" class="input" maxlength="60" required /></FormRow>

    <FormRow v-if="active !== 'ldap'" label="URI de redirection" help="À déclarer telle quelle chez le fournisseur (Entra ID : « URI de redirection » de type Web ; Google : « URI de redirection autorisés »).">
      <div class="flex items-center gap-2">
        <input :value="redirectUri" class="input font-mono text-sm" readonly aria-label="URI de redirection" />
        <button type="button" class="btn-default" :disabled="!redirectUri" aria-label="Copier l'URI de redirection" @click="copy(redirectUri)"><Copy :size="14" /></button>
      </div>
    </FormRow>

    <FormRow v-for="f in fieldsByType[active]" :key="f.key" :label="f.label" :for-id="'pv-' + f.key" :required="f.required" :help="f.help" :error="errors[f.key]">
      <label v-if="f.kind === 'checkbox'" class="flex items-center gap-3 pt-1"><input :id="'pv-' + f.key" v-model="p.config[f.key]" type="checkbox" class="h-4 w-4 rounded border-slate-300" /></label>
      <textarea v-else-if="f.kind === 'textarea'" :id="'pv-' + f.key" v-model="p.config[f.key]" class="input h-28 font-mono text-xs" spellcheck="false" placeholder="-----BEGIN CERTIFICATE-----" />
      <input v-else :id="'pv-' + f.key" v-model="p.config[f.key]" class="input" :placeholder="f.placeholder" :required="f.required" autocomplete="off" />
    </FormRow>

    <FormRow :label="tab.secretLabel" for-id="pv-secret" required :error="errors.secret" :help="p.has_secret ? 'Un secret est enregistré (chiffré, jamais affiché). Laissez vide pour le conserver.' : 'Chiffré en base ; jamais réaffiché.'">
      <input id="pv-secret" v-model="secrets[active]" type="password" class="input" autocomplete="new-password" :placeholder="p.has_secret ? '(inchangé)' : ''" maxlength="1000" :disabled="clearSecret[active]" />
      <label v-if="p.has_secret" class="mt-2 flex items-center gap-2 text-sm text-slate-600"><input v-model="clearSecret[active]" type="checkbox" class="h-4 w-4 rounded border-slate-300" /> Supprimer le secret enregistré</label>
    </FormRow>

    <div class="grid gap-x-6 pt-5 sm:grid-cols-[13rem_1fr]"><span class="hidden sm:block" /><h2 class="text-base font-bold text-slate-800">Comptes</h2></div>
    <FormRow>
      <label class="flex items-start gap-3">
        <input v-model="p.auto_create" type="checkbox" class="mt-1 h-4 w-4 rounded border-slate-300" />
        <span><span class="font-medium text-slate-800">Créer automatiquement les comptes à la première connexion</span><br />
          <span class="text-sm text-slate-500">Désactivé (recommandé) : seuls les utilisateurs déjà créés dans NextHop avec la même adresse e-mail peuvent se connecter. Activé : toute personne autorisée par le fournisseur obtient un compte en lecture seule.</span></span>
      </label>
    </FormRow>
    <FormRow label="Groupe par défaut" for-id="pv-group" help="Groupe ajouté aux comptes créés automatiquement (pour leur donner des autorisations).">
      <select id="pv-group" v-model="p.default_group_id" class="input">
        <option :value="null">Aucun</option>
        <option v-for="g in groups" :key="g.value" :value="g.value">{{ g.label }}</option>
      </select>
    </FormRow>

    <div class="mt-6 flex justify-end border-t border-slate-200 pt-4"><button type="submit" class="btn-primary" :disabled="busy">{{ busy ? 'Enregistrement…' : 'Enregistrer' }}</button></div>

    <div class="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <h2 class="mb-1 font-semibold text-slate-800">Tester la configuration enregistrée</h2>
      <p class="mb-3 text-sm text-slate-500">
        <template v-if="active === 'ldap'">Vérifie la connexion (TLS), le compte de service et le DN de base ; avec un identifiant, vérifie aussi que l'utilisateur est trouvé. Aucun mot de passe utilisateur n'est demandé et aucun compte n'est créé.</template>
        <template v-else>Vérifie que le fournisseur répond (découverte OpenID Connect). Le secret client n'est vérifié qu'à la première connexion : faites un essai depuis une fenêtre privée avant d'activer pour tous.</template>
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <input v-if="active === 'ldap'" v-model="testUser" class="input w-64" placeholder="Identifiant à rechercher (facultatif)" maxlength="256" aria-label="Identifiant à rechercher" />
        <button type="button" class="btn-default" :disabled="testing || !p.configured" @click="runTest">{{ testing ? 'Test en cours…' : 'Tester la connexion' }}</button>
        <span v-if="!p.configured" class="text-sm text-slate-500">Enregistrez d'abord.</span>
      </div>
      <ul v-if="checks" class="mt-3 space-y-1 text-sm" aria-live="polite">
        <li v-for="c in checks" :key="c.label" class="flex items-start gap-2">
          <CheckCircle2 v-if="c.ok" :size="16" class="mt-0.5 shrink-0 text-green-600" /><XCircle v-else :size="16" class="mt-0.5 shrink-0 text-red-600" />
          <span><b>{{ c.label }}</b><template v-if="c.detail"> — {{ c.detail }}</template></span>
        </li>
      </ul>
    </div>
  </form>
</template>
