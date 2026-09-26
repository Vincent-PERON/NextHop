<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { ApiError } from '@/api/client'
import { toast } from '@/composables/useUi'
import ToastHost from '@/components/ToastHost.vue'

const auth = useAuth()
const router = useRouter()
const current = ref('')
const email = ref('')
const next = ref('')
const confirm = ref('')
const error = ref('')
const fieldErrors = ref<Record<string, string>>({})
const busy = ref(false)
// L'adresse par défaut doit être remplacée ; un compte créé par un administrateur garde la sienne
const needsEmail = !!auth.user?.must_change_email

async function submit() {
  error.value = ''
  fieldErrors.value = {}
  if (next.value !== confirm.value) return (error.value = 'La confirmation du mot de passe ne correspond pas.')
  busy.value = true
  try {
    await auth.changeCredentials(current.value, next.value, needsEmail ? email.value.trim() : undefined)
    toast('Identifiants mis à jour. Bienvenue !')
    router.push({ name: 'dashboard' })
  } catch (e) {
    if (e instanceof ApiError) {
      fieldErrors.value = e.fieldErrors
      error.value = e.message
    } else error.value = 'Erreur inattendue.'
  } finally {
    busy.value = false
    current.value = next.value = confirm.value = ''
  }
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-slate-50 p-4">
    <form class="card w-full max-w-md p-8" @submit.prevent="submit">
      <h1 class="mb-1 text-2xl font-bold text-slate-900">Première connexion</h1>
      <p class="mb-4 text-sm text-slate-500">
        Pour sécuriser l'application, choisissez {{ needsEmail ? 'votre propre adresse e-mail de connexion et ' : '' }}un nouveau mot de passe
        (12 caractères minimum). Vous ne pouvez pas accéder au reste de l'application avant.
      </p>
      <p v-if="error" class="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ error }}</p>

      <label class="label" for="cur">Mot de passe actuel</label>
      <input id="cur" v-model="current" type="password" class="input mb-3" autocomplete="current-password" required />

      <template v-if="needsEmail">
        <label class="label" for="mail">Nouvelle adresse e-mail (identifiant)</label>
        <input id="mail" v-model="email" type="email" class="input" autocomplete="username" maxlength="254" required />
        <p v-if="fieldErrors.new_email" class="mb-2 mt-1 text-xs text-red-600">{{ fieldErrors.new_email }}</p>
        <div v-else class="mb-3" />
      </template>

      <label class="label" for="new">Nouveau mot de passe</label>
      <input id="new" v-model="next" type="password" class="input" autocomplete="new-password" minlength="12" maxlength="128" required />
      <p v-if="fieldErrors.new_password" class="mb-2 mt-1 text-xs text-red-600">{{ fieldErrors.new_password }}</p>
      <div v-else class="mb-3" />

      <label class="label" for="conf">Confirmation du mot de passe</label>
      <input id="conf" v-model="confirm" type="password" class="input mb-5" autocomplete="new-password" required />

      <div class="flex items-center gap-2">
        <button class="btn-primary flex-1 justify-center" :disabled="busy">{{ busy ? 'Enregistrement…' : 'Enregistrer et continuer' }}</button>
        <button type="button" class="btn-default" @click="auth.logout()">Déconnexion</button>
      </div>
    </form>
  </div>
  <ToastHost />
</template>
