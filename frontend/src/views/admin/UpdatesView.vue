<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { CircleArrowUp, CircleCheck, Clock, Copy, Download, History, Info, RefreshCw, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-vue-next'
import { ApiError, downloadPost } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { useUpdates } from '@/stores/updates'
import { downtimeLabels, typeInfo, updateCommands } from '@/composables/updateInfo'
import { toast } from '@/composables/useUi'

const updates = useUpdates()
const loading = ref(true)
const checking = ref(false)
const saving = ref(false)
const error = ref('')

const enabled = ref(false)
const url = ref('')
const acknowledged = ref(false)
const backupPassword = ref('')
const backupPassphrase = ref('')
const backupConfirm = ref('')
const backupBusy = ref(false)
const backupError = ref('')
const backupDone = ref('')
const MIN_PASSPHRASE = 12

const status = computed(() => updates.status)
const u = computed(() => (status.value?.state === 'available' ? status.value.update : null))
const info = computed(() => (u.value?.type ? typeInfo[u.value.type] : null))
// Une mise à jour majeure, qui modifie la base ou qui rompt des usages : confirmation avant d'afficher la procédure.
const needsAck = computed(() => !!u.value && (u.value.type === 'major' || u.value.requiresMigration || u.value.breaking.length > 0))
const showCommands = computed(() => !needsAck.value || acknowledged.value)
const commands = computed(() => (u.value?.target ? updateCommands(u.value.target) : ''))

function syncForm() {
  enabled.value = !!status.value?.enabled
  url.value = status.value?.manifest_url ?? ''
}

onMounted(async () => {
  await updates.refresh(true)
  syncForm()
  loading.value = false
})

async function save() {
  saving.value = true
  error.value = ''
  try {
    await updates.saveSettings(enabled.value, url.value.trim() || null)
    syncForm()
    if (status.value?.enabled) await updates.check()
    toast('Enregistré.')
  } catch (e) {
    error.value = e instanceof ApiError ? (e.fieldErrors.manifest_url ?? e.message) : 'Enregistrement impossible.'
  } finally {
    saving.value = false
  }
}

async function check() {
  checking.value = true
  error.value = ''
  try {
    await updates.check()
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Vérification impossible.'
  } finally {
    checking.value = false
  }
}

async function downloadBackup() {
  backupError.value = ''
  backupDone.value = ''
  // Confort de saisie uniquement : le serveur revalide tout (longueur, mot de passe du compte).
  if (backupPassphrase.value.length < MIN_PASSPHRASE) return void (backupError.value = `La phrase secrète doit faire au moins ${MIN_PASSPHRASE} caractères.`)
  if (backupPassphrase.value !== backupConfirm.value) return void (backupError.value = 'Les deux phrases secrètes ne sont pas identiques.')
  backupBusy.value = true
  try {
    const { blob, filename } = await downloadPost('/admin/updates/backup', { password: backupPassword.value, passphrase: backupPassphrase.value })
    const link = document.createElement('a')
    const href = URL.createObjectURL(blob)
    link.href = href
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(href), 10_000)
    backupDone.value = filename
    // Ne rien garder en mémoire de ce qui vient d'être saisi.
    backupPassword.value = backupPassphrase.value = backupConfirm.value = ''
  } catch (e) {
    backupError.value = e instanceof ApiError ? e.message : 'Téléchargement impossible : la sauvegarde a été interrompue.'
  } finally {
    backupBusy.value = false
  }
}

async function copyCommands() {
  try {
    await navigator.clipboard.writeText(commands.value)
    toast('Commandes copiées.')
  } catch {
    toast('Copie impossible : sélectionnez le texte manuellement.', 'error')
  }
}

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
</script>

<template>
  <PageHeader title="Mises à jour" subtitle="Version installée, nouvelles versions et procédure de mise à jour.">
    <button v-if="status?.enabled" class="btn-default" :disabled="checking" @click="check">
      <RefreshCw :size="14" :class="checking ? 'animate-spin' : ''" /> {{ checking ? 'Vérification…' : 'Vérifier maintenant' }}
    </button>
  </PageHeader>

  <p v-if="loading" class="text-slate-500">Chargement…</p>

  <div v-else-if="status" class="max-w-3xl space-y-5">
    <p v-if="error" class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{{ error }}</p>

    <!-- État -->
    <section class="card p-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p class="text-sm text-slate-600">Version installée</p>
          <p class="mt-0.5 font-mono text-2xl font-semibold text-slate-900">{{ status.current_version ?? 'développement' }}</p>
        </div>
        <div class="text-sm">
          <p v-if="status.state === 'up_to_date'" class="flex items-center gap-1.5 font-semibold text-green-700"><CircleCheck :size="18" /> À jour</p>
          <p v-else-if="status.state === 'available' && u" class="flex items-center gap-1.5 font-semibold text-brand-700"><CircleArrowUp :size="18" /> {{ u.target }} disponible</p>
          <p v-else-if="status.state === 'disabled'" class="flex items-center gap-1.5 text-slate-600"><Info :size="18" /> Vérification désactivée</p>
          <p v-else-if="status.state === 'unknown_version'" class="flex items-center gap-1.5 text-slate-600"><Info :size="18" /> Version de développement</p>
          <p v-else-if="status.state === 'unreachable'" class="flex items-center gap-1.5 font-semibold text-amber-700"><TriangleAlert :size="18" /> Mise à jour directe impossible</p>
          <p v-else class="flex items-center gap-1.5 text-slate-600"><Clock :size="18" /> Pas encore vérifié</p>
          <p v-if="status.enabled" class="mt-1 text-xs text-slate-500">Dernière vérification : {{ fmtDateTime(status.last_checked_at) }}</p>
          <p v-if="status.manifest" class="mt-1 flex items-center gap-1 text-xs text-green-700" :title="'Clé ' + status.manifest.key_id + ' · valable jusqu\'au ' + fmtDate(status.manifest.expires_at)">
            <ShieldCheck :size="14" /> Fichier authentifié (signature de l'éditeur)
          </p>
        </div>
      </div>
      <p v-if="status.state === 'unknown_version'" class="mt-4 text-sm text-slate-600">
        Cette installation ne porte pas de numéro de version (image de développement) : aucune comparaison n'est faite.
      </p>
      <p v-if="status.state === 'unreachable'" class="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        La version {{ status.update?.latest }} existe, mais ne peut pas être installée directement depuis votre version : une étape intermédiaire est
        nécessaire. Contactez votre interlocuteur NextHop avant de continuer.
      </p>
      <p v-if="status.last_error" class="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
        <TriangleAlert :size="16" class="mt-0.5 shrink-0" /> La dernière vérification a échoué : {{ status.last_error }}
      </p>
    </section>

    <!-- Mise à jour disponible -->
    <section v-if="u && info" class="card p-6">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-lg font-semibold text-slate-900">NextHop {{ u.target }}</h2>
        <span class="badge" :class="info.badge">{{ info.label }}</span>
        <span v-if="u.security" class="badge bg-red-100 text-red-800"><ShieldAlert :size="13" class="mr-1" /> Sécurité</span>
      </div>
      <p class="mt-2 text-sm text-slate-600">{{ info.summary }}</p>

      <ul class="mt-4 space-y-2 text-sm">
        <li class="flex items-start gap-2"><Clock :size="16" class="mt-0.5 shrink-0 text-slate-500" /> {{ u.downtime ? downtimeLabels[u.downtime] : '' }}</li>
        <li v-if="u.requiresMigration" class="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
          <TriangleAlert :size="16" class="mt-0.5 shrink-0" />
          <span>
            <strong class="font-semibold">Cette mise à jour modifie la base de données.</strong> Les changements s'appliquent automatiquement au démarrage et ne
            s'annulent pas : pour revenir en arrière, il faut restaurer la sauvegarde faite avant la mise à jour.
          </span>
        </li>
        <li v-if="u.stepwise" class="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
          <Info :size="16" class="mt-0.5 shrink-0" />
          <span>
            Mise à jour en <strong class="font-semibold">plusieurs étapes</strong> : installez d'abord la {{ u.target }}, puis relancez cette procédure pour
            atteindre la {{ u.latest }}.
          </span>
        </li>
      </ul>

      <div v-if="u.breaking.length" class="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        <p class="flex items-center gap-1.5 font-semibold"><TriangleAlert :size="16" /> Changements pouvant affecter votre utilisation</p>
        <ul class="mt-1.5 list-disc space-y-1 pl-5">
          <li v-for="b in u.breaking" :key="b.version + b.text"><span class="font-mono text-xs">{{ b.version }}</span> — {{ b.text }}</li>
        </ul>
      </div>

      <!-- Notes de version -->
      <h3 class="mb-2 mt-6 text-sm font-semibold text-slate-900">Ce que {{ u.releases.length > 1 ? 'ces versions apportent' : 'cette version apporte' }}</h3>
      <div class="space-y-3">
        <details v-for="(r, i) in u.releases" :key="r.version" class="rounded-lg border border-slate-200 px-4 py-3" :open="i === 0">
          <summary class="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
            <span class="font-mono">{{ r.version }}</span>
            <span class="badge" :class="typeInfo[r.type].badge">{{ typeInfo[r.type].label }}</span>
            <span v-if="r.security" class="badge bg-red-100 text-red-800">Sécurité</span>
            <span v-if="r.releasedAt" class="text-xs font-normal text-slate-500">{{ fmtDate(r.releasedAt) }}</span>
          </summary>
          <p class="mt-2 text-sm text-slate-700">{{ r.summary }}</p>
          <ul v-if="r.notes.length" class="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
            <li v-for="n in r.notes" :key="n">{{ n }}</li>
          </ul>
          <a v-if="r.notesUrl" :href="r.notesUrl" target="_blank" rel="noopener noreferrer" class="mt-2 inline-block text-sm text-brand-700 underline">Notes de version complètes</a>
        </details>
      </div>

      <!-- Procédure -->
      <h3 class="mb-3 mt-6 text-sm font-semibold text-slate-900">Procédure</h3>
      <ol class="space-y-5 text-sm">
        <li class="flex gap-3">
          <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">1</span>
          <div>
            <p class="font-semibold text-slate-900">Sauvegarder la base</p>
            <p class="mt-0.5 text-slate-600">
              Téléchargez une sauvegarde complète (photos d'équipements comprises) et copiez-la <strong class="font-semibold">hors du serveur</strong>.
              Elle contient toutes vos données : elle est <strong class="font-semibold">chiffrée</strong> avec une phrase secrète que vous choisissez ici.
            </p>
            <form class="mt-3 max-w-md space-y-3" autocomplete="off" @submit.prevent="downloadBackup">
              <div>
                <label class="label" for="bk-password">Votre mot de passe (confirmation d'identité)</label>
                <input id="bk-password" v-model="backupPassword" class="input" type="password" autocomplete="current-password" maxlength="200" required />
              </div>
              <div>
                <label class="label" for="bk-pass">Phrase secrète de la sauvegarde ({{ MIN_PASSPHRASE }} caractères au moins)</label>
                <input id="bk-pass" v-model="backupPassphrase" class="input" type="password" autocomplete="new-password" maxlength="256" required />
              </div>
              <div>
                <label class="label" for="bk-confirm">Confirmer la phrase secrète</label>
                <input id="bk-confirm" v-model="backupConfirm" class="input" type="password" autocomplete="new-password" maxlength="256" required />
              </div>
              <p class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Cette phrase n'est <strong>jamais conservée</strong> par NextHop et ne peut pas être récupérée : sans elle, la sauvegarde est perdue.
                Notez-la dans un gestionnaire de mots de passe, différente de celle de votre compte.
              </p>
              <button class="btn-default" :disabled="backupBusy"><Download :size="14" /> {{ backupBusy ? 'Préparation…' : 'Télécharger la sauvegarde chiffrée' }}</button>
              <p v-if="backupError" class="text-sm text-red-700" role="alert">{{ backupError }}</p>
              <p v-if="backupDone" class="text-sm text-slate-600">
                « {{ backupDone }} » téléchargé : vérifiez que le fichier n'est pas vide, copiez-le hors du serveur, et <strong class="font-semibold">supprimez-le de cet ordinateur</strong> une fois la mise à jour réussie.
              </p>
            </form>
            <details class="mt-3 text-slate-600">
              <summary class="cursor-pointer text-sm font-medium text-slate-700">Restaurer une sauvegarde chiffrée</summary>
              <pre class="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">docker compose run --rm --no-deps --user "$(id -u):$(id -g)" --entrypoint node -v "$PWD:/restore" backend \
  scripts/decrypt-backup.mjs /restore/NOM.sql.gz.enc /restore/NOM.sql.gz</pre>
              <p class="mt-1 text-xs">
                La phrase secrète est demandée au clavier. Le fichier déchiffré n'apparaît qu'une fois toute la sauvegarde vérifiée. Restaurez ensuite ce
                fichier .sql.gz comme une sauvegarde ordinaire (guide de déploiement, § « Restauration »).
              </p>
            </details>
          </div>
        </li>
        <li class="flex gap-3">
          <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">2</span>
          <div class="min-w-0 flex-1">
            <p class="font-semibold text-slate-900">Appliquer la mise à jour sur le serveur</p>
            <label v-if="needsAck" class="mt-2 flex items-start gap-2 text-slate-700">
              <input v-model="acknowledged" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300" />
              <span>J'ai lu les notes ci-dessus et je dispose d'une sauvegarde de la base.</span>
            </label>
            <div v-if="showCommands" class="mt-2">
              <div class="relative">
                <pre class="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 pr-12 font-mono text-xs leading-relaxed text-slate-800">{{ commands }}</pre>
                <button type="button" class="btn-default btn-sm absolute right-2 top-2" aria-label="Copier les commandes" @click="copyCommands"><Copy :size="12" /></button>
              </div>
              <p class="mt-2 text-slate-600">À lancer par un administrateur du serveur. NextHop ne se met pas à jour seul : il n'a aucun accès à Docker.</p>
            </div>
          </div>
        </li>
        <li class="flex gap-3">
          <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">3</span>
          <div>
            <p class="font-semibold text-slate-900">Vérifier</p>
            <p class="mt-0.5 text-slate-600">
              Une fois l'application redémarrée, reconnectez-vous : cette page affichera la nouvelle version installée et l'historique ci-dessous sera
              complété.
            </p>
          </div>
        </li>
      </ol>
    </section>

    <!-- Réglages -->
    <section class="card p-6">
      <h2 class="text-base font-semibold text-slate-900">Vérification des nouvelles versions</h2>
      <p class="mt-1 text-sm text-slate-600">
        Désactivée par défaut. Une fois activée, NextHop lit de temps en temps le fichier de mises à jour publié à l'adresse ci-dessous (en https) et lui
        indique seulement sa version installée. Aucune autre donnée n'est envoyée. Le fichier doit être <strong>signé par l'éditeur</strong> : un fichier non
        signé, modifié, expiré ou plus ancien que le précédent est refusé et ne déclenche aucune notification.
      </p>
      <form class="mt-4 space-y-4" @submit.prevent="save">
        <label class="flex items-center gap-3">
          <input v-model="enabled" type="checkbox" class="h-4 w-4 rounded border-slate-300" />
          <span class="font-medium text-slate-800">Vérifier automatiquement les nouvelles versions</span>
        </label>
        <div>
          <label class="label" for="upd-url">Adresse du fichier de mises à jour</label>
          <input id="upd-url" v-model="url" class="input font-mono text-sm" type="url" maxlength="500" :placeholder="status.default_manifest_url ?? 'https://exemple.fr/nexthop/maj.json'" autocomplete="off" />
          <p v-if="status.default_manifest_url && !url" class="mt-1 text-xs text-slate-500">Vide : l'adresse fournie avec votre installation est utilisée ({{ status.default_manifest_url }}).</p>
        </div>
        <button class="btn-primary" :disabled="saving">{{ saving ? 'Enregistrement…' : 'Enregistrer' }}</button>
      </form>
    </section>

    <!-- Historique -->
    <section class="card p-6">
      <h2 class="flex items-center gap-2 text-base font-semibold text-slate-900"><History :size="18" /> Historique des versions installées</h2>
      <p v-if="!status.history.length" class="mt-3 text-sm text-slate-500">Aucune version enregistrée pour l'instant.</p>
      <table v-else class="mt-3 w-full text-sm">
        <thead>
          <tr class="border-b border-slate-200"><th class="th !px-0">Date</th><th class="th">De</th><th class="th">Vers</th></tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="h in status.history" :key="h.applied_at + h.to_version">
            <td class="py-2.5 pr-4 text-slate-600">{{ fmtDateTime(h.applied_at) }}</td>
            <td class="px-4 py-2.5 font-mono text-slate-600">{{ h.from_version ?? '—' }}</td>
            <td class="px-4 py-2.5 font-mono font-semibold text-slate-900">{{ h.to_version }}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>
