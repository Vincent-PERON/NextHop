<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, ApiError } from '@/api/client'
import PageHeader from '@/components/PageHeader.vue'
import { toast } from '@/composables/useUi'

const loading = ref(true)
const saving = ref(false)
const error = ref('')
const recipientsText = ref('')

async function load() {
  try {
    const s = await api.get<{ recipients: string[] }>('/admin/rack-inspection-report-settings')
    recipientsText.value = (s.recipients ?? []).join('\n')
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function save() {
  saving.value = true
  error.value = ''
  const recipients = [...new Set(recipientsText.value.split('\n').map((l) => l.trim()).filter(Boolean))]
  try {
    const s = await api.put<{ recipients: string[] }>('/admin/rack-inspection-report-settings', { recipients })
    recipientsText.value = (s.recipients ?? []).join('\n')
    toast('Destinataires enregistrés.')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Erreur inattendue.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageHeader title="Destinataires des comptes-rendus de ronde" subtitle="Ces adresses reçoivent le compte-rendu PDF par e-mail à chaque clôture de ronde (SMTP configuré dans Paramètres e-mails)." />
  <form v-if="!loading" class="card max-w-xl space-y-4 p-6" @submit.prevent="save">
    <p v-if="error" class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{{ error }}</p>
    <div>
      <label class="label" for="recipients">Adresses e-mail (une par ligne)</label>
      <textarea id="recipients" v-model="recipientsText" class="input" rows="6" placeholder="exploitation@exemple.fr" />
    </div>
    <div class="flex justify-end"><button class="btn-primary" :disabled="saving">{{ saving ? 'Enregistrement…' : 'Enregistrer' }}</button></div>
  </form>
</template>
