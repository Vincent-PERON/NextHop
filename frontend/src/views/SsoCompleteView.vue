<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Network } from 'lucide-vue-next'
import { useAuth } from '@/stores/auth'

// Retour du SSO : le billet à usage unique est retiré de l'URL (historique, Referer) puis échangé contre une session.
const auth = useAuth()
const router = useRouter()
const route = useRoute()
const failed = ref(false)

onMounted(async () => {
  const ticket = typeof route.query.ticket === 'string' ? route.query.ticket : ''
  await router.replace({ name: 'sso-complete' })
  if (!ticket) return router.replace({ name: 'login', query: { sso_error: 'failed' } })
  try {
    await auth.completeSso(ticket)
    router.replace(auth.user?.must_change_credentials ? { name: 'first-login' } : { name: 'dashboard' })
  } catch {
    failed.value = true
    router.replace({ name: 'login', query: { sso_error: 'failed' } })
  }
})
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-slate-50 p-4">
    <div class="text-center">
      <span class="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-brand-500"><Network :size="24" /></span>
      <p class="text-slate-600" role="status">{{ failed ? 'Connexion impossible.' : 'Connexion en cours…' }}</p>
    </div>
  </div>
</template>
