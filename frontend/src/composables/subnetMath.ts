export function usableCount(version: number, mask: number): bigint {
  const total = 1n << BigInt((version === 4 ? 32 : 128) - mask)
  if (version === 4 && mask <= 30) return total - 2n
  if (version === 6 && mask <= 126) return total - 1n
  return total
}

export function percentUsed(version: number, mask: number, used: number): number {
  const total = usableCount(version, mask)
  if (total <= 0n) return 0
  return Math.min(100, Number((BigInt(used) * 10000n) / total) / 100)
}

export function fmtTotal(version: number, mask: number): string {
  const t = usableCount(version, mask)
  return t > 1_000_000_000n ? '> 10⁹' : t.toString()
}
