<script setup lang="ts">
import { ref } from 'vue'
import { useAuth } from '@/stores/auth'
import { ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { toast } from '@/composables/useUi'

const auth = useAuth()
const current = ref('')
const email = ref(auth.user?.email ?? '')
const next = ref('')
const confirm = ref('')
const error = ref('')

async function submit() {
  error.value = ''
  if (next.value !== confirm.value) return (error.value = 'La confirmation ne correspond pas.')
  try {
    const changed = email.value.trim().toLowerCase() !== auth.user?.email
    await auth.changeCredentials(current.value, next.value, changed ? email.value.trim() : undefined)
    toast('Identifiants modifiés.')
    current.value = next.value = confirm.value = ''
    email.value = auth.user?.email ?? ''
  } catch (e) {
    error.value = e instanceof ApiError ? (e.fieldErrors.new_password ?? e.fieldErrors.new_email ?? e.message) : 'Erreur.'
  }
}
</script>

<template>
  <PageHeader title="Mon compte" subtitle="Changer l'adresse e-mail de connexion et le mot de passe (12 caractères minimum)" />
  <form class="card max-w-md space-y-3 p-5" @submit.prevent="submit">
    <p v-if="error" class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ error }}</p>
    <div><label class="label" for="mail">Adresse e-mail</label><input id="mail" v-model="email" type="email" class="input" autocomplete="username" maxlength="254" required /></div>
    <div><label class="label" for="cur">Mot de passe actuel</label><input id="cur" v-model="current" type="password" class="input" autocomplete="current-password" required /></div>
    <div><label class="label" for="new">Nouveau mot de passe</label><input id="new" v-model="next" type="password" class="input" autocomplete="new-password" minlength="12" maxlength="128" required /></div>
    <div><label class="label" for="conf">Confirmation</label><input id="conf" v-model="confirm" type="password" class="input" autocomplete="new-password" required /></div>
    <button class="btn-primary">Enregistrer</button>
  </form>
</template>
