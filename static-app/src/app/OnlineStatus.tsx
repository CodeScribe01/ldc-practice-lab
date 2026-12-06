import { useSyncExternalStore } from 'react'
import { outboxStatus, subscribeOutbox } from '../lib/outbox.ts'

/**
 * Shows while autosaves are being written. Everything is stored in this browser, so the connection does not matter
 * once the app has loaded; the badge only appears if writes are queued (for example while another tab holds the database).
 */
export function OnlineStatus() {
  const pending = useSyncExternalStore(subscribeOutbox, () => outboxStatus().pending)
  if (pending === 0) return null
  return (
    <span role="status" className="rounded-full bg-info-soft px-2 py-0.5 text-xs font-medium text-info" title="Your latest work is being saved in this browser.">
      Saving {pending}…
    </span>
  )
}
