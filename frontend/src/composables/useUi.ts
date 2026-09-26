import { reactive, ref } from 'vue'

export interface ToastItem { id: number; kind: 'success' | 'error'; text: string }
export const toasts = reactive<ToastItem[]>([])
let seq = 0
export function toast(text: string, kind: 'success' | 'error' = 'success') {
  const id = ++seq
  toasts.push({ id, kind, text })
  setTimeout(() => {
    const i = toasts.findIndex((t) => t.id === id)
    if (i >= 0) toasts.splice(i, 1)
  }, 4500)
}

export const confirmState = ref<null | { title: string; message: string; danger: boolean; resolve: (v: boolean) => void }>(null)
export function confirmDialog(title: string, message: string, danger = true): Promise<boolean> {
  return new Promise((resolve) => {
    confirmState.value = { title, message, danger, resolve }
  })
}
