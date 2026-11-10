<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Trash2, Upload } from 'lucide-vue-next'
import { api, ApiError, uploadFile } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { toast } from '@/composables/useUi'

const loading = ref(true)
const saving = ref(false)
const error = ref('')
const errors = ref<Record<string, string>>({})

const KEYS = ['name', 'address', 'postal_code', 'city', 'country', 'phone', 'email', 'website', 'registration'] as const
const form = reactive<Record<(typeof KEYS)[number], string>>({ name: '', address: '', postal_code: '', city: '', country: '', phone: '', email: '', website: '', registration: '' })

const MAX_W = 160
const MAX_H = 40
const hasLogo = ref(false)
const logoVersion = ref<number | null>(null)
const logoBusy = ref(false)
const logoError = ref('')
const logoInput = ref<HTMLInputElement | null>(null)

const fill = (c: Record<string, any>) => {
  for (const k of KEYS) form[k] = c[k] ?? ''
  hasLogo.value = !!c.has_logo
  logoVersion.value = c.logo_version ?? null
}

/** Dimensions lues côté navigateur : message immédiat avant l'envoi (le serveur les revérifie). */
const imageDims = (f: File) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
      URL.revokeObjectURL(url)
    }
    img.onerror = () => {
      reject(new Error("Image illisible (PNG, JPEG ou WebP attendu)."))
      URL.revokeObjectURL(url)
    }
    img.src = url
  })

async function pickLogo(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  logoError.value = ''
  logoBusy.value = true
  try {
    const { width, height } = await imageDims(f)
    if (width > MAX_W || height > MAX_H) throw new Error(`Logo trop grand : ${width} × ${height} px. Maximum ${MAX_W} × ${MAX_H} px.`)
    fill(await uploadFile('PUT', '/admin/company/logo', f, 'logo'))
    toast('Logo enregistré.')
  } catch (err) {
    logoError.value = err instanceof Error ? err.message : "Envoi impossible."
  } finally {
    logoBusy.value = false
  }
}

async function removeLogo() {
  logoBusy.value = true
  logoError.value = ''
  try {
    fill(await api.del('/admin/company/logo').then(() => api.get('/company')))
    toast('Logo supprimé.')
  } catch (err) {
    logoError.value = err instanceof ApiError ? err.message : 'Suppression impossible.'
  } finally {
    logoBusy.value = false
  }
}

onMounted(async () => {
  try {
    fill(await api.get('/company'))
  } finally {
    loading.value = false
  }
})

async function save() {
  saving.value = true
  error.value = ''
  errors.value = {}
  try {
    // une valeur vide est envoyée à null : le champ est effacé
    const body = Object.fromEntries(KEYS.map((k) => [k, form[k].trim() || null]))
    const saved = await api.put<Record<string, any>>('/admin/company', body)
    fill(saved)
    toast('Coordonnées enregistrées.')
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = e.fieldErrors
      error.value = e.message
    } else error.value = 'Erreur inattendue.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageHeader title="Société" subtitle="Nom, logo et coordonnées de votre société : ils figurent en en-tête de l'export PDF des baies." />

  <form v-if="!loading" class="space-y-5" @submit.prevent="save">
    <p v-if="error" class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{{ error }}</p>

    <section class="card p-6">
      <h2 class="mb-1 text-base font-bold">Logo</h2>
      <p class="mb-4 text-sm text-slate-600">PNG, JPEG ou WebP, {{ MAX_W }} × {{ MAX_H }} pixels au maximum (100 Ko). Il s'enregistre immédiatement.</p>
      <div class="flex flex-wrap items-center gap-4">
        <div class="flex items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-2" :style="{ minWidth: MAX_W + 16 + 'px', minHeight: MAX_H + 16 + 'px' }">
          <img v-if="hasLogo" :src="`/api/company/logo?v=${logoVersion}`" alt="Logo de la société" class="block max-h-10 max-w-40" />
          <span v-else class="text-xs text-slate-400">Aucun logo</span>
        </div>
        <div class="flex gap-2">
          <input ref="logoInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="pickLogo" />
          <button type="button" class="btn-default" :disabled="logoBusy" @click="logoInput?.click()"><Upload :size="14" /> {{ hasLogo ? 'Remplacer' : 'Choisir un logo' }}</button>
          <button v-if="hasLogo" type="button" class="btn-danger" :disabled="logoBusy" @click="removeLogo"><Trash2 :size="14" /> Supprimer</button>
        </div>
      </div>
      <p v-if="logoError" class="mt-3 text-sm text-red-600" role="alert">{{ logoError }}</p>
    </section>

    <section class="card p-6">
      <h2 class="mb-4 text-base font-bold">Identité</h2>
      <div class="grid gap-4 md:grid-cols-2">
        <div>
          <label class="label" for="name">Nom de la société</label>
          <input id="name" v-model="form.name" class="input" maxlength="150" autocomplete="organization" />
          <p v-if="errors.name" class="mt-1 text-xs text-red-600">{{ errors.name }}</p>
        </div>
        <div>
          <label class="label" for="registration">N° SIRET / TVA (facultatif)</label>
          <input id="registration" v-model="form.registration" class="input" maxlength="100" />
          <p v-if="errors.registration" class="mt-1 text-xs text-red-600">{{ errors.registration }}</p>
        </div>
      </div>
    </section>

    <section class="card p-6">
      <h2 class="mb-4 text-base font-bold">Adresse</h2>
      <div class="grid gap-4 md:grid-cols-6">
        <div class="md:col-span-6">
          <label class="label" for="address">Adresse</label>
          <textarea id="address" v-model="form.address" class="input" rows="2" maxlength="300" autocomplete="street-address" />
          <p v-if="errors.address" class="mt-1 text-xs text-red-600">{{ errors.address }}</p>
        </div>
        <div class="md:col-span-1">
          <label class="label" for="postal_code">Code postal</label>
          <input id="postal_code" v-model="form.postal_code" class="input" maxlength="20" autocomplete="postal-code" />
        </div>
        <div class="md:col-span-3">
          <label class="label" for="city">Ville</label>
          <input id="city" v-model="form.city" class="input" maxlength="100" autocomplete="address-level2" />
        </div>
        <div class="md:col-span-2">
          <label class="label" for="country">Pays</label>
          <input id="country" v-model="form.country" class="input" maxlength="100" autocomplete="country-name" />
        </div>
      </div>
    </section>

    <section class="card p-6">
      <h2 class="mb-4 text-base font-bold">Contact</h2>
      <div class="grid gap-4 md:grid-cols-3">
        <div>
          <label class="label" for="phone">Téléphone</label>
          <input id="phone" v-model="form.phone" class="input" maxlength="40" autocomplete="tel" />
        </div>
        <div>
          <label class="label" for="email">E-mail</label>
          <input id="email" v-model="form.email" type="email" class="input" maxlength="254" autocomplete="email" />
          <p v-if="errors.email" class="mt-1 text-xs text-red-600">{{ errors.email }}</p>
        </div>
        <div>
          <label class="label" for="website">Site web</label>
          <input id="website" v-model="form.website" class="input" maxlength="200" autocomplete="url" />
        </div>
      </div>
    </section>

    <div class="flex justify-end"><button class="btn-primary" :disabled="saving">{{ saving ? 'Enregistrement…' : 'Enregistrer' }}</button></div>
  </form>
</template>
