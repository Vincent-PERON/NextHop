import { ref } from 'vue'
import { countPendingOps } from '@/offline/db'

/** Compteur partagé (bandeau « Synchroniser ») : évité de le faire transiter par des événements à travers <RouterView>. */
export const pendingOpsCount = ref(0)

export async function refreshPendingOpsCount(): Promise<void> {
  pendingOpsCount.value = await countPendingOps().catch(() => 0)
}
