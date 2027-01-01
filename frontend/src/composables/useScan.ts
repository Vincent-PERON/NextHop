import { computed, onBeforeUnmount, ref } from 'vue'
import { api, ApiError } from '@/api/client'
import { toast } from '@/composables/useUi'

export type ScanType = 'status' | 'ping' | 'nmap' | 'snmp' | 'ping_snmp'

export const scanTypeLabels: Record<string, string> = {
  status: "Scan d'état",
  ping: 'Découverte (ping)',
  nmap: 'Découverte (nmap)',
  snmp: 'Découverte (SNMP)',
  ping_snmp: 'Découverte (ping + ARP SNMP)',
}

const ACTIVE = ['pending', 'running']

/** Suivi d'un scan de sous-réseau : lancement, interrogation périodique, décompte. */
export function useScan(subnetId: () => number | string, onFinished: () => void) {
  const current = ref<any>(null)
  const history = ref<any[]>([])
  const receivedAt = ref(Date.now())
  const now = ref(Date.now())
  let poll: ReturnType<typeof setInterval> | undefined
  const ticker = setInterval(() => (now.value = Date.now()), 250)

  const active = computed(() => !!current.value && ACTIVE.includes(current.value.status))

  function stopPoll() {
    if (poll) clearInterval(poll)
    poll = undefined
  }
  function accept(scan: any) {
    const wasActive = active.value
    current.value = scan
    receivedAt.value = Date.now()
    if (wasActive && !ACTIVE.includes(scan.status)) {
      stopPoll()
      loadHistory()
      onFinished()
    }
  }
  function startPoll(id: number) {
    stopPoll()
    poll = setInterval(async () => {
      try {
        accept(await api.get(`/scans/${id}`))
      } catch {
        /* réseau : on réessaie au prochain tour */
      }
    }, 1000)
  }

  async function loadHistory() {
    history.value = await api.get(`/subnets/${subnetId()}/scans`)
  }
  /** Reprend un scan en cours (page rechargée ou revisitée). */
  async function resume() {
    await loadHistory()
    const running = history.value.find((s) => ACTIVE.includes(s.status))
    if (running) {
      current.value = await api.get(`/scans/${running.id}`)
      receivedAt.value = Date.now()
      startPoll(running.id)
    }
  }
  async function open(id: number) {
    stopPoll()
    current.value = await api.get(`/scans/${id}`)
    receivedAt.value = Date.now()
    if (active.value) startPoll(id)
  }
  async function start(type: ScanType, autoApply = false) {
    try {
      const scan = await api.post(`/subnets/${subnetId()}/scans`, autoApply ? { type, auto_apply: true } : { type })
      current.value = { ...scan, elapsed_seconds: 0, processed: 0 }
      receivedAt.value = Date.now()
      startPoll(scan.id)
      loadHistory()
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Lancement impossible.', 'error')
    }
  }
  function close() {
    stopPoll()
    current.value = null
  }
  function reset() {
    close()
    history.value = []
  }

  onBeforeUnmount(() => {
    stopPoll()
    clearInterval(ticker)
  })

  /** Secondes écoulées depuis le début du scan, extrapolées entre deux interrogations. */
  const elapsed = computed(() => (current.value ? (current.value.elapsed_seconds ?? 0) + (active.value ? (now.value - receivedAt.value) / 1000 : 0) : 0))

  return { current, history, active, elapsed, resume, open, start, close, reset, loadHistory }
}

export const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.round(sec))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
