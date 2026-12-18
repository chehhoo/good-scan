import { STALE_AFTER_MS } from '../sync/stale'
import { useState } from 'react'

interface StatusDotProps {
  online: boolean
  pendingCount: number
  lastSyncAt: Date | null
  onSync: () => Promise<void>
}

export default function StatusDot({ online, pendingCount, lastSyncAt, onSync }: StatusDotProps) {
  const [syncing, setSyncing] = useState(false)

  const stale = lastSyncAt
    ? Date.now() - lastSyncAt.getTime() > STALE_AFTER_MS
    : true

  let color: string
  let label: string

  if (!online) {
    color = 'bg-yellow-400'
    label = pendingCount > 0 ? `離線 ${pendingCount} 待同步` : '離線 Offline'
  } else if (stale) {
    color = syncing ? 'bg-yellow-400 animate-pulse' : 'bg-red-500'
    label = syncing ? '同步中…' : '緩存過期 · 點擊同步'
  } else {
    color = 'bg-green-400'
    label = '在線 Online'
  }

  const tappable = online && stale && !syncing

  const handleTap = async () => {
    if (!tappable) return
    setSyncing(true)
    try {
      await onSync()
    } finally {
      setSyncing(false)
    }
  }

  return (
    <button
      onClick={handleTap}
      disabled={!tappable}
      className={`flex items-center gap-1.5 text-xs text-white/70 rounded-full px-2 py-1 -mr-2 transition-colors ${
        tappable ? 'active:bg-blue-800 cursor-pointer' : 'cursor-default'
      }`}
    >
      <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${color}`} />
      <span>{label}</span>
    </button>
  )
}
