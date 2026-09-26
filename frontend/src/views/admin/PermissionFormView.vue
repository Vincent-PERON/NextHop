<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api, ApiError, listAll } from '@/api/client'
import { toast } from '@/composables/useUi'
import { actionLabels, loadObjectTypes, type ObjectTypesResponse } from '@/composables/objectTypes'
import FormShell from '@/components/FormShell.vue'
import FormRow from '@/components/FormRow.vue'
import FormSection from '@/components/FormSection.vue'
import MultiSelect, { type Option } from '@/components/MultiSelect.vue'
import DualList, { type Group } from '@/components/DualList.vue'

const props = defineProps<{ id?: string }>()
const router = useRouter()
const editing = computed(() => !!props.id)

const form = reactive({
  name: '', description: '', enabled: true,
  object_types: [] as string[], actions: [] as string[],
  constraints: '', group_ids: [] as number[], user_ids: [] as number[],
})
const registry = ref<ObjectTypesResponse | null>(null)
const groupOptions = ref<Option[]>([])
const userOptions = ref<Option[]>([])
const errors = ref<Record<string, string>>({})
const error = ref('')
const busy = ref(false)

onMounted(async () => {
  const [reg, groups, users] = await Promise.all([loadObjectTypes(), listAll('groups'), listAll('users')])
  registry.value = reg
  groupOptions.value = groups.map((g) => ({ value: g.id, label: g.name }))
  userOptions.value = users.map((u) => ({ value: u.id, label: u.full_name ? `${u.full_name} (${u.email})` : u.email }))
  if (props.id) {
    try {
      const p = await api.get(`/object-permissions/${props.id}`)
      Object.assign(form, {
        name: p.name, description: p.description ?? '', enabled: p.enabled, object_types: p.object_types, actions: p.actions,
        constraints: p.constraints ? JSON.stringify(p.constraints, null, 2) : '', group_ids: p.group_ids, user_ids: p.user_ids,
      })
    } catch {
      toast('Autorisation introuvable.', 'error')
      router.replace('/admin/permissions')
    }
  }
})

// Types regroupés par domaine (Sites, IPAM, Racks, Système), comme dans NetBox
const groups = computed<Group[]>(() => {
  const by = new Map<string, Group>()
  for (const t of registry.value?.types ?? []) {
    if (!by.has(t.group)) by.set(t.group, { name: t.group, options: [] })
    by.get(t.group)!.options.push({ value: t.key, label: t.label })
  }
  return [...by.values()]
})
const selectedTypes = computed(() => (registry.value?.types ?? []).filter((t) => form.object_types.includes(t.key)))

// Actions proposées = celles qu'au moins un des types choisis accepte
const availableActions = computed(() => {
  const keys = new Set(selectedTypes.value.flatMap((t) => t.actions))
  const base = (registry.value?.base_actions ?? []).filter((a) => keys.has(a.key))
  const extras = new Map<string, string>()
  for (const t of selectedTypes.value) for (const a of t.extra_actions) extras.set(a.key, a.label)
  return { base, extras: [...extras].map(([key, label]) => ({ key, label })) }
})
watch(availableActions, (a) => {
  const ok = new Set([...a.base.map((x) => x.key), ...a.extras.map((x) => x.key)])
  form.actions = form.actions.filter((x) => ok.has(x))
})
const toggleAction = (key: string, on: boolean) => (form.actions = on ? [...new Set([...form.actions, key])] : form.actions.filter((a) => a !== key))

// Clés de contrainte utilisables = celles communes à TOUS les types choisis
const constraintKeys = computed(() => {
  const lists = selectedTypes.value.map((t) => t.constraint_fields)
  if (!lists.length) return []
  return lists[0].filter((k) => lists.every((l) => l.includes(k)))
})

async function submit() {
  errors.value = {}
  error.value = ''
  let constraints: unknown = null
  if (form.constraints.trim()) {
    try {
      constraints = JSON.parse(form.constraints)
    } catch {
      errors.value = { constraints: 'JSON invalide.' }
      error.value = 'Certains champs sont invalides.'
      return
    }
  }
  busy.value = true
  const body = {
    name: form.name.trim(), description: form.description.trim() || null, enabled: form.enabled,
    object_types: form.object_types, actions: form.actions, constraints, group_ids: form.group_ids, user_ids: form.user_ids,
  }
  try {
    if (editing.value) await api.put(`/object-permissions/${props.id}`, body)
    else await api.post('/object-permissions', body)
    toast('Enregistré.')
    router.push('/admin/permissions')
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = { ...e.fieldErrors, ...(e.status === 422 && !Object.keys(e.fieldErrors).length ? { object_types: '', actions: '' } : {}) }
      error.value = e.message
    } else error.value = 'Erreur inattendue.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <FormShell
    :title="editing ? 'Modifier l\'autorisation' : 'Ajouter une nouvelle autorisation'"
    :submit-label="editing ? 'Enregistrer' : 'Créer'"
    :busy="busy"
    :error="error"
    @submit="submit"
    @cancel="router.push('/admin/permissions')"
  >
    <FormRow label="Nom" for-id="p-name" required :error="errors.name"><input id="p-name" v-model="form.name" class="input" maxlength="100" required /></FormRow>
    <FormRow label="Description" for-id="p-desc" :error="errors.description"><input id="p-desc" v-model="form.description" class="input" maxlength="200" /></FormRow>
    <FormRow>
      <label class="flex items-center gap-3"><input v-model="form.enabled" type="checkbox" class="h-4 w-4 rounded border-slate-300" /><span class="font-medium text-slate-800">Activée</span></label>
      <p class="mt-1 text-sm text-slate-500">Une autorisation désactivée n'a aucun effet, sans avoir à la supprimer.</p>
    </FormRow>

    <p class="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
      <b>Lecture seule par défaut.</b> Tout utilisateur peut déjà consulter
      {{ (registry?.baseline ?? []).map((t) => t.label.toLowerCase()).join(', ') }}. Une autorisation sert donc à <b>ajouter des droits d'écriture</b>
      (ou à consulter les équipements) ; elle ne peut pas retirer la lecture. Les autres actions (VLAN, sites, catalogue, champs personnalisés, comptes…) relèvent des super-utilisateurs, via l'espace Administration.
    </p>

    <FormSection title="Objets" />
    <FormRow label="Types d'objets" for-id="p-types" required help="Sélectionnez les types d'objets auxquels l'autorisation s'appliquera.">
      <DualList id="p-types" v-model="form.object_types" :groups="groups" />
    </FormRow>

    <FormSection title="Actions" />
    <FormRow label="Actions" required :error="errors.actions">
      <p v-if="!selectedTypes.length" class="pt-2 text-sm text-slate-500">Choisissez d'abord au moins un type d'objet.</p>
      <div v-else class="space-y-2 pt-1">
        <label v-for="a in availableActions.base" :key="a.key" class="flex items-center gap-3">
          <input type="checkbox" class="h-4 w-4 rounded border-slate-300" :checked="form.actions.includes(a.key)" @change="toggleAction(a.key, ($event.target as HTMLInputElement).checked)" />
          <span>{{ actionLabels[a.key] ?? a.label }} <code class="text-xs text-slate-400">{{ a.key }}</code></span>
        </label>
        <label v-for="a in availableActions.extras" :key="a.key" class="flex items-start gap-3">
          <input type="checkbox" class="mt-1 h-4 w-4 rounded border-slate-300" :checked="form.actions.includes(a.key)" @change="toggleAction(a.key, ($event.target as HTMLInputElement).checked)" />
          <span>{{ a.label }} <code class="text-xs text-slate-400">{{ a.key }}</code></span>
        </label>
      </div>
    </FormRow>

    <FormSection title="Affectation" />
    <FormRow label="Groupes" for-id="p-groups"><MultiSelect id="p-groups" v-model="form.group_ids" :options="groupOptions" placeholder="Aucun groupe" /></FormRow>
    <FormRow label="Utilisateurs" for-id="p-users"><MultiSelect id="p-users" v-model="form.user_ids" :options="userOptions" placeholder="Aucun utilisateur" /></FormRow>

    <FormSection title="Contraintes" />
    <FormRow label="Contraintes" for-id="p-constraints" :error="errors.constraints">
      <textarea id="p-constraints" v-model="form.constraints" class="input h-40 font-mono text-sm" spellcheck="false" placeholder='{"site_id": 3}' />
      <template v-if="selectedTypes.length">
        <p class="mt-1 text-sm text-slate-500">
          Restreint l'autorisation à certains objets (JSON). Laissez vide pour ne pas restreindre. Un objet = conditions cumulées (ET) ; une liste d'objets = alternatives (OU) ; une liste de valeurs = l'une d'elles.
        </p>
        <p class="mt-1 text-sm text-slate-500">
          Clés utilisables pour les types choisis :
          <template v-if="constraintKeys.length"><code v-for="k in constraintKeys" :key="k" class="mr-1.5 text-xs">{{ k }}</code></template>
          <template v-else>aucune en commun — choisissez des types plus proches, ou créez une autorisation par type.</template>
        </p>
        <p class="mt-1 text-sm text-slate-500">Exemples : <code class="text-xs">{"site_id": [1, 2]}</code> · <code class="text-xs">[{"site_id": 1}, {"status": "active"}]</code></p>
      </template>
    </FormRow>
  </FormShell>
</template>
