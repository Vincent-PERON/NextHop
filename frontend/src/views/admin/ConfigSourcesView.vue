<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { CircleCheck, CircleX, Eye, Fingerprint, Pencil, Play, Plus, RefreshCw, ShieldAlert, Trash2, TriangleAlert } from 'lucide-vue-next'
import { api, ApiError, listAll } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { authLabels, intervalLabel, intervalOptions, type ConfigSource, type DriverInfo, type Preview } from '@/composables/configSources'
import { deviceLabel, fmtDateTime } from '@/composables/exploitation'
import { confirmDialog, toast } from '@/composables/useUi'

const sources = ref<ConfigSource[]>([])
const drivers = ref<DriverInfo[]>([])
const devices = ref<any[]>([])
const loading = ref(true)
const error = ref('')
const busyId = ref<number | null>(null)

const driverOf = (id: string) => drivers.value.find((d) => d.id === id)

async function load() {
  error.value = ''
  try {
    const [s, d, dev] = await Promise.all([api.get<{ data: ConfigSource[] }>('/admin/config-sources'), api.get<DriverInfo[]>('/admin/config-sources/drivers'), listAll('devices', { sort: 'name' })])
    sources.value = s.data
    drivers.value = d
    devices.value = dev
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Chargement impossible.'
  } finally {
    loading.value = false
  }
}
onMounted(load)

// ---- formulaire
const editing = ref<null | { id: number | null }>(null)
const form = reactive({ device_id: '' as string, driver: '', host: '', port: 22, username: '', auth_type: 'password', secret: '', vdom: '', legacy_ssh: false, enabled: true, interval_minutes: 60 })
const errors = ref<Record<string, string>>({})
const globalError = ref('')
const busy = ref(false)
const formDriver = computed(() => driverOf(form.driver))
const freeDevices = computed(() => devices.value.filter((d) => !sources.value.some((s) => s.device_id === d.id) || (editing.value?.id && sources.value.find((s) => s.id === editing.value!.id)?.device_id === d.id)))

function pickDriver() {
  const d = formDriver.value
  if (!d) return
  form.port = d.defaultPort
  form.auth_type = d.authTypes[0]
  if (d.transport === 'rest') form.username = ''
}
function openCreate() {
  Object.assign(form, { device_id: '', driver: drivers.value[0]?.id ?? '', host: '', port: 22, username: '', auth_type: 'password', secret: '', vdom: '', legacy_ssh: false, enabled: true, interval_minutes: 60 })
  pickDriver()
  errors.value = {}
  globalError.value = ''
  editing.value = { id: null }
}
function openEdit(s: ConfigSource) {
  Object.assign(form, { device_id: String(s.device_id), driver: s.driver, host: s.host, port: s.port, username: s.username ?? '', auth_type: s.auth_type, secret: '', vdom: s.vdom ?? '', legacy_ssh: s.legacy_ssh, enabled: s.enabled, interval_minutes: s.interval_minutes })
  errors.value = {}
  globalError.value = ''
  editing.value = { id: s.id }
}
async function submit() {
  busy.value = true
  errors.value = {}
  globalError.value = ''
  const payload: Record<string, unknown> = {
    driver: form.driver, host: form.host.trim(), port: Number(form.port), username: form.username.trim() || null, auth_type: form.auth_type,
    vdom: form.vdom.trim() || null, legacy_ssh: form.legacy_ssh, enabled: form.enabled, interval_minutes: Number(form.interval_minutes),
  }
  if (form.secret) payload.secret = form.secret
  try {
    if (editing.value?.id) await api.put(`/admin/config-sources/${editing.value.id}`, payload)
    else await api.post('/admin/config-sources', { ...payload, device_id: Number(form.device_id) })
    editing.value = null
    toast('Enregistré.')
    await load()
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = e.fieldErrors
      globalError.value = e.message
    } else globalError.value = 'Erreur inattendue.'
  } finally {
    busy.value = false
    form.secret = '' // ne rien garder en mémoire de ce qui vient d'être saisi
  }
}

async function remove(s: ConfigSource) {
  if (!(await confirmDialog('Supprimer la source', `Supprimer la collecte de « ${deviceLabel(s.device ?? { id: s.device_id })} » ? Les changements déjà créés sont conservés.`))) return
  try {
    await api.del(`/admin/config-sources/${s.id}`)
    toast('Supprimé.')
    await load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Suppression impossible.', 'error')
  }
}

async function toggle(s: ConfigSource) {
  try {
    await api.put(`/admin/config-sources/${s.id}`, { driver: s.driver, host: s.host, port: s.port, username: s.username, auth_type: s.auth_type, vdom: s.vdom, legacy_ssh: s.legacy_ssh, enabled: !s.enabled, interval_minutes: s.interval_minutes })
    await load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Action impossible.', 'error')
  }
}

// ---- empreinte (« Tester la connexion »)
const trust = ref<null | { source: ConfigSource; fingerprint: string; approved: string | null; matches: boolean }>(null)
const trustError = ref('')
async function probe(s: ConfigSource) {
  busyId.value = s.id
  trustError.value = ''
  try {
    const r = await api.post<{ fingerprint: string; approved: string | null; matches: boolean }>(`/admin/config-sources/${s.id}/probe`)
    trust.value = { source: s, ...r }
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Connexion impossible.', 'error')
  } finally {
    busyId.value = null
  }
}
async function approve() {
  if (!trust.value) return
  trustError.value = ''
  try {
    await api.post(`/admin/config-sources/${trust.value.source.id}/trust`, { fingerprint: trust.value.fingerprint })
    trust.value = null
    toast('Empreinte approuvée.')
    await load()
  } catch (e) {
    trustError.value = e instanceof ApiError ? e.message : 'Approbation impossible.'
  }
}

// ---- aperçu de l'analyse
const preview = ref<null | { source: ConfigSource; data: Preview }>(null)
async function showPreview(s: ConfigSource) {
  busyId.value = s.id
  try {
    preview.value = { source: s, data: await api.post<Preview>(`/admin/config-sources/${s.id}/preview`) }
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Analyse impossible.', 'error')
  } finally {
    busyId.value = null
  }
}

// ---- collecte immédiate / réinitialisation de la référence
async function run(s: ConfigSource, rebase = false) {
  if (rebase && !(await confirmDialog('Réinitialiser la référence', "L'état actuel de l'équipement devient la référence : aucun changement n'est créé pour ce qui diffère de l'ancienne référence.", false))) return
  busyId.value = s.id
  try {
    const r = await api.post<{ result: { ok: boolean; baseline: boolean; changes: number; error?: string } }>(`/admin/config-sources/${s.id}/${rebase ? 'rebase' : 'run'}`)
    if (!r.result.ok) toast(r.result.error ?? 'La collecte a échoué.', 'error')
    else toast(r.result.baseline ? 'Référence enregistrée : les changements seront détectés à partir de maintenant.' : r.result.changes ? `${r.result.changes} changement(s) détecté(s).` : 'Aucun changement détecté.')
    await load()
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'Collecte impossible.', 'error')
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <PageHeader title="Collecte des configurations" subtitle="NextHop lit la configuration des équipements et crée automatiquement un changement dans le journal quand il en détecte un.">
    <button class="btn-add" @click="openCreate"><Plus :size="14" /> Ajouter une source</button>
  </PageHeader>

  <div class="mb-4 space-y-3 rounded-xl border border-slate-200 bg-surface p-4 text-sm text-slate-700">
    <p class="flex items-start gap-2"><ShieldAlert :size="16" class="mt-0.5 shrink-0 text-amber-600" /><span><strong class="font-semibold">Utilisez un compte en lecture seule</strong> dédié à NextHop sur chaque équipement. Son mot de passe, sa clé ou son jeton est enregistré <strong class="font-semibold">chiffré</strong> et n'est jamais affiché ni journalisé.</span></p>
    <p><strong class="font-semibold">Ce qui est détecté</strong> (rien d'autre) : une interface VLAN de niveau 3 <em>ajoutée ou modifiée</em>, un port <em>trunk 802.1Q modifié</em>, une <em>règle de pare-feu ajoutée</em>. La première lecture fixe seulement la référence ; aucun changement n'est créé pour l'existant.</p>
    <p>Les changements détectés apparaissent dans le <RouterLink to="/exploitation/changes?source=auto" class="text-brand-700 hover:underline">journal</RouterLink> avec le repère « automatique » et « à qualifier » : à vous d'indiquer le motif, l'incident éventuel et de confirmer le retour arrière.</p>
  </div>

  <p v-if="error" class="mb-3 text-sm text-red-600" role="alert">{{ error }}</p>
  <div class="card">
    <div class="overflow-x-auto">
      <table class="w-full">
        <thead class="border-b border-slate-200 bg-surface">
          <tr><th class="th">Équipement</th><th class="th">Pilote</th><th class="th">Adresse</th><th class="th">Fréquence</th><th class="th">Empreinte</th><th class="th">Dernière collecte</th><th class="th w-64" /></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="s in sources" :key="s.id" class="align-top hover:bg-slate-50">
            <td class="td font-medium">{{ deviceLabel(s.device ?? { id: s.device_id }) }}</td>
            <td class="td">
              {{ s.driver_label }}
              <span v-if="driverOf(s.driver)?.experimental" class="badge ml-1 bg-amber-100 text-amber-800" title="Pilote écrit d'après la documentation du constructeur : vérifiez-le avec « Aperçu de l'analyse » avant de vous y fier.">À valider</span>
            </td>
            <td class="td font-mono text-xs">{{ s.host }}:{{ s.port }}</td>
            <td class="td whitespace-nowrap text-slate-600">{{ intervalLabel(s.interval_minutes) }}<span v-if="!s.enabled" class="badge ml-1 bg-slate-100 text-slate-600">Arrêtée</span></td>
            <td class="td">
              <span v-if="s.trusted" class="inline-flex items-center gap-1 text-green-700" :title="s.host_fingerprint ?? ''"><CircleCheck :size="14" /> Approuvée</span>
              <button v-else class="inline-flex items-center gap-1 text-amber-700 hover:underline" @click="probe(s)"><TriangleAlert :size="14" /> À approuver</button>
            </td>
            <td class="td text-sm">
              <template v-if="s.last_status === 'never'"><span class="text-slate-400">Jamais</span></template>
              <template v-else>
                <span class="inline-flex items-center gap-1" :class="s.last_status === 'ok' ? 'text-green-700' : 'text-red-700'">
                  <component :is="s.last_status === 'ok' ? CircleCheck : CircleX" :size="14" /> {{ s.last_status === 'ok' ? (s.last_changes_count ? `${s.last_changes_count} changement(s)` : 'OK') : 'Échec' }}
                </span>
                <span class="block text-xs text-slate-500">{{ fmtDateTime(s.last_run_at) }}</span>
                <span v-if="s.last_error" class="block max-w-xs text-xs text-red-700">{{ s.last_error }}</span>
              </template>
              <span v-if="s.trusted && !s.has_baseline" class="block text-xs text-slate-400">Référence à venir</span>
            </td>
            <td class="td text-right">
              <div class="flex flex-wrap justify-end gap-1">
                <button class="btn-default btn-sm" :disabled="busyId === s.id" title="Lire l'empreinte de l'équipement et l'approuver" @click="probe(s)"><Fingerprint :size="12" /> Tester</button>
                <button class="btn-default btn-sm" :disabled="busyId === s.id || !s.trusted" title="Montre ce que NextHop reconnaît dans la configuration, sans rien enregistrer" @click="showPreview(s)"><Eye :size="12" /> Aperçu</button>
                <button class="btn-default btn-sm" :disabled="busyId === s.id || !s.trusted" title="Collecter maintenant" @click="run(s)"><Play :size="12" /></button>
                <button class="btn-default btn-sm" :disabled="busyId === s.id || !s.trusted || !s.has_baseline" title="Réinitialiser la référence" @click="run(s, true)"><RefreshCw :size="12" /></button>
                <button class="btn-default btn-sm" :title="s.enabled ? 'Arrêter la collecte automatique' : 'Reprendre la collecte automatique'" @click="toggle(s)">{{ s.enabled ? 'Arrêter' : 'Reprendre' }}</button>
                <button class="btn-default btn-sm" aria-label="Modifier" @click="openEdit(s)"><Pencil :size="12" /></button>
                <button class="btn-danger btn-sm" aria-label="Supprimer" @click="remove(s)"><Trash2 :size="12" /></button>
              </div>
            </td>
          </tr>
          <tr v-if="!sources.length && !loading"><td colspan="7" class="td py-8 text-center text-slate-400">Aucune source. Ajoutez un équipement pour détecter ses changements automatiquement.</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- ===== formulaire ===== -->
  <div v-if="editing" class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12" role="dialog" aria-modal="true" @keydown.esc="editing = null">
    <form class="card w-full max-w-2xl" autocomplete="off" @submit.prevent="submit">
      <div class="border-b border-slate-200 px-5 py-3"><h2 class="text-sm font-semibold">{{ editing.id ? 'Modifier la source' : 'Ajouter une source de configuration' }}</h2></div>
      <div class="grid gap-4 p-5 sm:grid-cols-2">
        <p v-if="globalError" class="col-span-full rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ globalError }}</p>
        <div class="sm:col-span-2">
          <label class="label" for="cs-device">Équipement<span class="text-red-500"> *</span></label>
          <select id="cs-device" v-model="form.device_id" class="input" :disabled="!!editing.id" required>
            <option value="" disabled>Choisir dans l'inventaire…</option>
            <option v-for="d in freeDevices" :key="d.id" :value="String(d.id)">{{ deviceLabel(d) }}</option>
          </select>
          <p v-if="errors.device_id" class="mt-1 text-xs text-red-600">{{ errors.device_id }}</p>
        </div>
        <div class="sm:col-span-2">
          <label class="label" for="cs-driver">Type d'équipement<span class="text-red-500"> *</span></label>
          <select id="cs-driver" v-model="form.driver" class="input" required @change="pickDriver">
            <option v-for="d in drivers" :key="d.id" :value="d.id">{{ d.label }}{{ d.experimental ? ' (à valider)' : '' }}</option>
          </select>
          <p v-if="formDriver?.note" class="mt-1 text-xs text-slate-500">{{ formDriver.note }}</p>
          <p v-if="formDriver?.experimental" class="mt-1 text-xs text-amber-700">Ce pilote suit la documentation du constructeur mais n'a pas encore été confronté à votre matériel : utilisez « Aperçu de l'analyse » avant de vous y fier.</p>
        </div>
        <div>
          <label class="label" for="cs-host">Adresse (IP ou nom)<span class="text-red-500"> *</span></label>
          <input id="cs-host" v-model="form.host" class="input font-mono" maxlength="253" required placeholder="10.0.0.5" />
          <p v-if="errors.host" class="mt-1 text-xs text-red-600">{{ errors.host }}</p>
        </div>
        <div>
          <label class="label" for="cs-port">Port<span class="text-red-500"> *</span></label>
          <input id="cs-port" v-model.number="form.port" type="number" min="1" max="65535" class="input" required />
        </div>
        <div v-if="formDriver?.transport === 'ssh'">
          <label class="label" for="cs-user">Identifiant (compte en lecture seule)<span class="text-red-500"> *</span></label>
          <input id="cs-user" v-model="form.username" class="input" maxlength="100" autocomplete="off" />
        </div>
        <div>
          <label class="label" for="cs-auth">Authentification</label>
          <select id="cs-auth" v-model="form.auth_type" class="input">
            <option v-for="a in formDriver?.authTypes ?? []" :key="a" :value="a">{{ authLabels[a] }}</option>
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="label" for="cs-secret">{{ authLabels[form.auth_type] }}<span v-if="!editing.id" class="text-red-500"> *</span></label>
          <textarea v-if="form.auth_type === 'key'" id="cs-secret" v-model="form.secret" class="input font-mono text-xs" rows="5" spellcheck="false" autocomplete="off" :placeholder="editing.id ? 'Laisser vide pour conserver la clé enregistrée' : '-----BEGIN OPENSSH PRIVATE KEY-----'" />
          <input v-else id="cs-secret" v-model="form.secret" type="password" class="input" autocomplete="new-password" :placeholder="editing.id ? 'Laisser vide pour conserver la valeur enregistrée' : ''" />
          <p class="mt-1 text-xs text-slate-500">Enregistré chiffré ; jamais réaffiché.</p>
          <p v-if="errors.secret" class="mt-1 text-xs text-red-600">{{ errors.secret }}</p>
        </div>
        <div v-if="formDriver?.transport === 'rest'">
          <label class="label" for="cs-vdom">VDOM (facultatif)</label>
          <input id="cs-vdom" v-model="form.vdom" class="input" maxlength="31" placeholder="root" />
        </div>
        <div>
          <label class="label" for="cs-interval">Fréquence de lecture</label>
          <select id="cs-interval" v-model.number="form.interval_minutes" class="input"><option v-for="m in intervalOptions" :key="m" :value="m">Toutes les {{ intervalLabel(m) }}</option></select>
        </div>
        <label v-if="formDriver?.transport === 'ssh'" class="flex items-start gap-2 text-sm text-slate-700 sm:col-span-2">
          <input v-model="form.legacy_ssh" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300" />
          <span>Équipement ancien : autoriser les algorithmes SSH anciens (CBC, SHA-1, ssh-rsa). <span class="text-amber-700">À ne cocher que si la connexion échoue sans cela : ces algorithmes sont moins sûrs.</span></span>
        </label>
        <label class="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input v-model="form.enabled" type="checkbox" class="h-4 w-4 rounded border-slate-300" /> Collecte automatique active</label>
        <p v-if="editing.id" class="rounded bg-slate-50 px-3 py-2 text-xs text-slate-600 sm:col-span-2">Changer l'adresse, le port, le type ou le VDOM efface l'empreinte approuvée et la référence : la cible doit être approuvée de nouveau.</p>
      </div>
      <div class="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <button type="button" class="btn-default" @click="editing = null">Annuler</button>
        <button type="submit" class="btn-primary" :disabled="busy">{{ busy ? 'Enregistrement…' : 'Enregistrer' }}</button>
      </div>
    </form>
  </div>

  <!-- ===== approbation de l'empreinte ===== -->
  <div v-if="trust" class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-24" role="dialog" aria-modal="true" @keydown.esc="trust = null">
    <div class="card w-full max-w-lg">
      <div class="border-b border-slate-200 px-5 py-3"><h2 class="text-sm font-semibold">Empreinte de {{ deviceLabel(trust.source.device ?? { id: trust.source.device_id }) }}</h2></div>
      <div class="space-y-3 p-5 text-sm">
        <p v-if="trust.matches" class="flex items-center gap-1.5 text-green-700"><CircleCheck :size="16" /> L'empreinte lue est celle déjà approuvée.</p>
        <p v-else-if="trust.approved" class="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-800"><strong class="font-semibold">L'empreinte a changé.</strong> Équipement remplacé, réinstallé… ou usurpé : vérifiez avant d'approuver.</p>
        <p class="text-slate-600">Empreinte présentée par l'équipement (lue sans envoyer d'identifiants) :</p>
        <p class="break-all rounded bg-slate-50 px-3 py-2 font-mono text-xs">{{ trust.fingerprint }}</p>
        <p class="text-xs text-slate-500">Comparez-la avec celle que l'équipement affiche lui-même (par exemple <span class="font-mono">ssh-keygen -lf</span> ou la page de certificat) avant d'approuver : NextHop n'enverra ses identifiants qu'à un équipement présentant cette empreinte.</p>
        <p v-if="trustError" class="text-red-700" role="alert">{{ trustError }}</p>
      </div>
      <div class="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <button class="btn-default" @click="trust = null">Fermer</button>
        <button v-if="!trust.matches" class="btn-primary" @click="approve"><Fingerprint :size="14" /> Approuver cette empreinte</button>
      </div>
    </div>
  </div>

  <!-- ===== aperçu de l'analyse ===== -->
  <div v-if="preview" class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12" role="dialog" aria-modal="true" @keydown.esc="preview = null">
    <div class="card w-full max-w-3xl">
      <div class="border-b border-slate-200 px-5 py-3"><h2 class="text-sm font-semibold">Aperçu de l'analyse — {{ deviceLabel(preview.source.device ?? { id: preview.source.device_id }) }}</h2></div>
      <div class="space-y-4 p-5 text-sm">
        <p v-if="!preview.data.complete" class="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-800">Lecture incomplète : {{ preview.data.problem }}</p>
        <p class="text-slate-600">NextHop reconnaît <strong>{{ preview.data.counts.l3Vlans }}</strong> interface(s) VLAN de niveau 3, <strong>{{ preview.data.counts.trunks }}</strong> trunk(s) et <strong>{{ preview.data.counts.rules }}</strong> règle(s) de pare-feu. Comparez avec votre équipement : si quelque chose manque ou est faux, le pilote est à corriger.</p>
        <div v-if="preview.data.l3Vlans.length">
          <h3 class="mb-1 font-semibold text-slate-900">Interfaces VLAN de niveau 3</h3>
          <ul class="space-y-0.5 font-mono text-xs"><li v-for="v in preview.data.l3Vlans" :key="v.vlan + v.interface">VLAN {{ v.vlan }} — {{ v.interface }} — {{ v.addresses.join(', ') }}<span v-if="v.shutdown" class="ml-1 text-slate-400">(désactivée)</span></li></ul>
        </div>
        <div v-if="preview.data.trunks.length">
          <h3 class="mb-1 font-semibold text-slate-900">Trunks 802.1Q</h3>
          <ul class="space-y-0.5 font-mono text-xs"><li v-for="t in preview.data.trunks" :key="t.port">{{ t.port }} — VLAN {{ t.tagged || '(aucun)' }}<span v-if="t.native !== null"> — natif {{ t.native }}</span></li></ul>
        </div>
        <div v-if="preview.data.rules.length">
          <h3 class="mb-1 font-semibold text-slate-900">Règles de pare-feu</h3>
          <ul class="space-y-0.5 font-mono text-xs"><li v-for="r in preview.data.rules" :key="r.id">{{ r.id }}<span v-if="r.name"> « {{ r.name }} »</span> — {{ r.summary }}</li></ul>
        </div>
        <div>
          <h3 class="mb-1 font-semibold text-slate-900">Ce que créerait une collecte maintenant</h3>
          <p v-if="!preview.data.hasBaseline" class="text-slate-500">Aucune référence encore : la première collecte la fixera sans créer de changement.</p>
          <ul v-else-if="preview.data.pending.length" class="list-disc space-y-0.5 pl-5"><li v-for="(p, i) in preview.data.pending" :key="i">{{ p.title }}</li></ul>
          <p v-else class="text-slate-500">Aucun changement par rapport à la référence.</p>
        </div>
      </div>
      <div class="flex justify-end border-t border-slate-200 px-5 py-3"><button class="btn-default" @click="preview = null">Fermer</button></div>
    </div>
  </div>
</template>
