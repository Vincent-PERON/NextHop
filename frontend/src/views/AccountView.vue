<script setup lang="ts">
import { ref } from 'vue'
import { useAuth } from '@/stores/auth'
import { ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import ThemeSelector from '@/components/ThemeSelector.vue'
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
    await auth.changeCredentials(next.value, changed ? email.value.trim() : undefined, current.value)
    toast('Identifiants modifiés.')
    current.value = next.value = confirm.value = ''
    email.value = auth.user?.email ?? ''
  } catch (e) {
    error.value = e instanceof ApiError ? (e.fieldErrors.new_password ?? e.fieldErrors.new_email ?? e.message) : 'Erreur.'
  }
}
</script>

<template>
  <PageHeader title="Mon compte" subtitle="Apparence, adresse e-mail de connexion et mot de passe" />

  <section class="card mb-6 max-w-2xl p-5" aria-labelledby="appearance-title">
    <h2 id="appearance-title" class="mb-1 text-base font-bold">Apparence</h2>
    <p class="mb-4 text-sm text-slate-500">Choisissez le thème de l'interface. Ce choix est mémorisé sur cet appareil.</p>
    <ThemeSelector />
  </section>

  <form class="card max-w-md space-y-3 p-5" @submit.prevent="submit">
    <h2 class="text-base font-bold">Identifiants de connexion</h2>
    <p class="text-sm text-slate-500">Changer l'adresse e-mail et le mot de passe (12 caractères minimum).</p>
    <p v-if="error" class="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{{ error }}</p>
    <div><label class="label" for="mail">Adresse e-mail</label><input id="mail" v-model="email" type="email" class="input" autocomplete="username" maxlength="254" required /></div>
    <div><label class="label" for="cur">Mot de passe actuel</label><input id="cur" v-model="current" type="password" class="input" autocomplete="current-password" required /></div>
    <div><label class="label" for="new">Nouveau mot de passe</label><input id="new" v-model="next" type="password" class="input" autocomplete="new-password" minlength="12" maxlength="128" required /></div>
    <div><label class="label" for="conf">Confirmation</label><input id="conf" v-model="confirm" type="password" class="input" autocomplete="new-password" required /></div>
    <button class="btn-primary">Enregistrer</button>
  </form>
</template>
