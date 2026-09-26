<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, ApiError, listAll } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { toast } from '@/composables/useUi'
import FormShell from '@/components/FormShell.vue'
import FormRow from '@/components/FormRow.vue'
import FormSection from '@/components/FormSection.vue'
import MultiSelect, { type Option } from '@/components/MultiSelect.vue'

const props = defineProps<{ id?: string }>()
const router = useRouter()
const auth = useAuth()
const editing = computed(() => !!props.id)
const isSelf = computed(() => editing.value && auth.user?.id === Number(props.id))

const form = reactive({
  email: '', password: '', password_confirmation: '', first_name: '', last_name: '',
  is_active: true, is_superuser: false, group_ids: [] as number[], permission_ids: [] as number[],
})
const groupOptions = ref<Option[]>([])
const permOptions = ref<Option[]>([])
const errors = ref<Record<string, string>>({})
const error = ref('')
const busy = ref(false)

onMounted(async () => {
  const [groups, perms] = await Promise.all([listAll('groups'), listAll('object-permissions')])
  groupOptions.value = groups.map((g) => ({ value: g.id, label: g.name }))
  permOptions.value = perms.map((p) => ({ value: p.id, label: p.name }))
  if (props.id) {
    try {
      const u = await api.get(`/users/${props.id}`)
      Object.assign(form, { email: u.email, first_name: u.first_name ?? '', last_name: u.last_name ?? '', is_active: u.is_active, is_superuser: u.is_superuser, group_ids: u.group_ids, permission_ids: u.permission_ids })
    } catch {
      toast('Utilisateur introuvable.', 'error')
      router.replace('/admin/users')
    }
  }
})

async function submit() {
  busy.value = true
  errors.value = {}
  error.value = ''
  const body: Record<string, unknown> = {
    email: form.email.trim(),
    first_name: form.first_name.trim() || null,
    last_name: form.last_name.trim() || null,
    is_active: form.is_active,
    is_superuser: form.is_superuser,
    group_ids: form.group_ids,
    permission_ids: form.permission_ids,
  }
  if (!editing.value || form.password) Object.assign(body, { password: form.password, password_confirmation: form.password_confirmation })
  try {
    if (editing.value) await api.put(`/users/${props.id}`, body)
    else await api.post('/users', body)
    if (isSelf.value) await auth.init() // l'adresse ou les droits ont pu changer
    form.password = form.password_confirmation = ''
    toast('Enregistré.')
    router.push('/admin/users')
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
    :title="editing ? 'Modifier l\'utilisateur' : 'Ajouter un nouvel utilisateur'"
    :submit-label="editing ? 'Enregistrer' : 'Créer'"
    :busy="busy"
    :error="error"
    @submit="submit"
    @cancel="router.push('/admin/users')"
  >
    <FormSection title="Utilisateur" />
    <FormRow label="Adresse e-mail" for-id="u-email" required help="Sert d'identifiant de connexion." :error="errors.email">
      <input id="u-email" v-model="form.email" type="email" class="input" maxlength="254" autocomplete="off" required />
    </FormRow>
    <FormRow
      label="Mot de passe" for-id="u-pass" :required="!editing" :error="errors.password ?? errors.password_confirmation"
      :help="editing ? 'Laisser vide pour ne pas le changer. ' + 'Un nouveau mot de passe devra être remplacé par l\'utilisateur à sa prochaine connexion.' : '12 caractères minimum. L\'utilisateur devra le remplacer par le sien à sa première connexion.'"
    >
      <input id="u-pass" v-model="form.password" type="password" class="input" minlength="12" maxlength="128" autocomplete="new-password" :required="!editing" />
    </FormRow>
    <FormRow label="Confirmer le mot de passe" for-id="u-pass2" :required="!editing" help="Saisissez le même mot de passe, à des fins de vérification.">
      <input id="u-pass2" v-model="form.password_confirmation" type="password" class="input" maxlength="128" autocomplete="new-password" :required="!editing" />
    </FormRow>
    <FormRow label="Prénom" for-id="u-fn" :error="errors.first_name"><input id="u-fn" v-model="form.first_name" class="input" maxlength="100" /></FormRow>
    <FormRow label="Nom de famille" for-id="u-ln" :error="errors.last_name"><input id="u-ln" v-model="form.last_name" class="input" maxlength="100" /></FormRow>

    <FormSection title="Groupes" />
    <FormRow label="Groupes" for-id="u-groups" help="L'utilisateur hérite des autorisations de ses groupes.">
      <MultiSelect id="u-groups" v-model="form.group_ids" :options="groupOptions" placeholder="Aucun groupe" />
    </FormRow>

    <FormSection title="Statut" />
    <FormRow>
      <label class="flex items-start gap-3">
        <input v-model="form.is_active" type="checkbox" class="mt-1 h-4 w-4 rounded border-slate-300" :disabled="isSelf" />
        <span><span class="font-medium text-slate-800">Actif</span><br /><span class="text-sm text-slate-500">Indique si ce compte peut se connecter. Désélectionnez cette option plutôt que de supprimer le compte (l'historique reste attribué).</span></span>
      </label>
    </FormRow>
    <FormRow>
      <label class="flex items-start gap-3">
        <input v-model="form.is_superuser" type="checkbox" class="mt-1 h-4 w-4 rounded border-slate-300" :disabled="isSelf" />
        <span><span class="font-medium text-slate-800">Statut super-utilisateur</span><br /><span class="text-sm text-slate-500">Possède toutes les permissions sans les assigner explicitement, et gère les utilisateurs, groupes, autorisations et paramètres e-mails.</span></span>
      </label>
      <p v-if="isSelf" class="mt-1 text-sm text-slate-500">Vous ne pouvez pas modifier votre propre statut : un autre super-utilisateur doit le faire.</p>
    </FormRow>

    <FormSection title="Autorisations" />
    <FormRow label="Autorisations" for-id="u-perms" help="Autorisations attribuées directement, en plus de celles des groupes. Préférez les groupes.">
      <MultiSelect id="u-perms" v-model="form.permission_ids" :options="permOptions" placeholder="Aucune autorisation directe" />
    </FormRow>
  </FormShell>
</template>
