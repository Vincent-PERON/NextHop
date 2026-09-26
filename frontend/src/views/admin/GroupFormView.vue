<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, ApiError, listAll } from '@/api/client'
import { toast } from '@/composables/useUi'
import FormShell from '@/components/FormShell.vue'
import FormRow from '@/components/FormRow.vue'
import FormSection from '@/components/FormSection.vue'
import MultiSelect, { type Option } from '@/components/MultiSelect.vue'

const props = defineProps<{ id?: string }>()
const router = useRouter()
const editing = computed(() => !!props.id)

const form = reactive({ name: '', description: '', user_ids: [] as number[], permission_ids: [] as number[] })
const userOptions = ref<Option[]>([])
const permOptions = ref<Option[]>([])
const errors = ref<Record<string, string>>({})
const error = ref('')
const busy = ref(false)

onMounted(async () => {
  const [users, perms] = await Promise.all([listAll('users'), listAll('object-permissions')])
  userOptions.value = users.map((u) => ({ value: u.id, label: u.full_name ? `${u.full_name} (${u.email})` : u.email }))
  permOptions.value = perms.map((p) => ({ value: p.id, label: p.name }))
  if (props.id) {
    try {
      const g = await api.get(`/groups/${props.id}`)
      Object.assign(form, { name: g.name, description: g.description ?? '', user_ids: g.user_ids, permission_ids: g.permission_ids })
    } catch {
      toast('Groupe introuvable.', 'error')
      router.replace('/admin/groups')
    }
  }
})

async function submit() {
  busy.value = true
  errors.value = {}
  error.value = ''
  const body = { name: form.name.trim(), description: form.description.trim() || null, user_ids: form.user_ids, permission_ids: form.permission_ids }
  try {
    if (editing.value) await api.put(`/groups/${props.id}`, body)
    else await api.post('/groups', body)
    toast('Enregistré.')
    router.push('/admin/groups')
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = e.fieldErrors
      error.value = e.message
    } else error.value = 'Erreur inattendue.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <FormShell
    :title="editing ? 'Modifier le groupe' : 'Ajouter un nouveau groupe'"
    :submit-label="editing ? 'Enregistrer' : 'Créer'"
    :busy="busy"
    :error="error"
    @submit="submit"
    @cancel="router.push('/admin/groups')"
  >
    <FormRow label="Nom" for-id="g-name" required :error="errors.name"><input id="g-name" v-model="form.name" class="input" maxlength="100" required /></FormRow>
    <FormRow label="Description" for-id="g-desc" :error="errors.description"><input id="g-desc" v-model="form.description" class="input" maxlength="200" /></FormRow>

    <FormSection title="Utilisateurs" />
    <FormRow label="Utilisateurs" for-id="g-users"><MultiSelect id="g-users" v-model="form.user_ids" :options="userOptions" placeholder="Aucun utilisateur" /></FormRow>

    <FormSection title="Autorisations" />
    <FormRow label="Autorisations" for-id="g-perms" help="Tous les membres du groupe bénéficient de ces autorisations.">
      <MultiSelect id="g-perms" v-model="form.permission_ids" :options="permOptions" placeholder="Aucune autorisation" />
    </FormRow>
  </FormShell>
</template>
