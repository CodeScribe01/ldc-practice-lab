import { useSyncExternalStore } from 'react'
import { outboxStatus, subscribeOutbox } from '../lib/outbox.ts'

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}

/** Shows when the browser is offline or saves are waiting to be sent. */
export function OnlineStatus() {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine)
  const pending = useSyncExternalStore(subscribeOutbox, () => outboxStatus().pending)
  if (online && pending === 0) return null
  return (
    <span
      role="status"
      className={online ? 'rounded-full bg-info-soft px-2 py-0.5 text-xs font-medium text-info' : 'rounded-full bg-warn-soft px-2 py-0.5 text-xs font-medium text-warn'}
      title={online ? 'Saved work is being sent to the server.' : 'You are offline. Your work is kept on this device and will be sent when the connection returns.'}
    >
      {online ? `Syncing ${pending}…` : pending ? `Offline · ${pending} unsent` : 'Offline'}
    </span>
  )
}
