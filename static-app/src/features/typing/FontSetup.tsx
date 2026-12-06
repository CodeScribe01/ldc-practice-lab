import { useRef, useState } from 'react'
import { Alert, Badge, Button } from '../../ui/primitives.tsx'
import { loadUserFont, removeUserFont, useDevlysFont } from './devlysFont.ts'

/** Official mock portal (source S3 in docs/official-exam-spec.md), which offers the DevLys 010 font download. */
export const OFFICIAL_MOCK_PORTAL = 'https://k43sn34s.rtq3.in/'

export function FontStatusBadge() {
  const { status } = useDevlysFont()
  if (status === 'checking') return <Badge>Checking font…</Badge>
  if (status === 'missing') return <Badge tone="warn">DevLys 010 not found</Badge>
  return <Badge tone="good">DevLys 010 {status === 'user-file' ? '(your file)' : 'installed'}</Badge>
}

/** Explains the font requirement and lets the user load their own copy of the font file. */
export function FontSetup({ compact }: { compact?: boolean }) {
  const { status, userFileName } = useDevlysFont()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const choose = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      await loadUserFont(file)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  if (status === 'installed' && compact) return null

  return (
    <div className="space-y-3">
      {status === 'installed' && (
        <Alert tone="good" title="DevLys 010 is installed on this computer">
          Hindi passages and your typing are shown in DevLys 010, as in the examination.
        </Alert>
      )}
      {status === 'user-file' && (
        <Alert tone="good" title="Using your DevLys 010 font file">
          {userFileName ? <span className="font-mono">{userFileName}</span> : 'Loaded'} is stored in this browser only (it is never uploaded).{' '}
          <button type="button" className="underline" onClick={() => void removeUserFont()}>
            Remove it
          </button>
        </Alert>
      )}
      {status === 'missing' && (
        <Alert tone="warn" title="DevLys 010 font not found">
          <p>
            Paper 1 is typed with the <strong>DevLys 010</strong> legacy font on the "Standard" (Remington-style) layout: you press English keys and the font draws Hindi letters.
            Without the font, this app shows the Unicode Devanagari reading of the passage and of your typing, so you can still practise, but the screen will not look like the examination.
          </p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>
              Download the font from the{' '}
              <a href={OFFICIAL_MOCK_PORTAL} target="_blank" rel="noreferrer noopener" className="font-medium underline">
                RSSB official mock-test portal
              </a>{' '}
              ("Download Devlys_010 font") and install it, then reload this page; <em>or</em>
            </li>
            <li>load the .ttf file here (it stays in this browser only).</li>
          </ol>
          <p className="mt-2 text-xs">
            This app does not distribute the font: its redistribution licence could not be confirmed. Keep your keyboard layout on English (US); do not use a Hindi
            InScript/phonetic input method.
          </p>
        </Alert>
      )}
      {status !== 'installed' && (
        <div className="flex flex-wrap items-center gap-2">
          <input ref={input} type="file" accept=".ttf,.otf,font/ttf,font/otf" className="hidden" onChange={(e) => void choose(e.target.files?.[0])} />
          <Button variant="secondary" size="sm" busy={busy} onClick={() => input.current?.click()}>
            {status === 'user-file' ? 'Load a different font file' : 'Load DevLys 010 font file…'}
          </Button>
        </div>
      )}
      {error && <Alert tone="bad">{error}</Alert>}
    </div>
  )
}
