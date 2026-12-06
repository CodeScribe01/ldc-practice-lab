import { FINGER, KEYBOARD, type KeyCap } from '../../engines/devlys/index.ts'
import { cx } from '../../ui/primitives.tsx'

const FINGER_NAME: Record<string, string> = {
  L5: 'left little finger',
  L4: 'left ring finger',
  L3: 'left middle finger',
  L2: 'left index finger',
  R2: 'right index finger',
  R3: 'right middle finger',
  R4: 'right ring finger',
  R5: 'right little finger',
}

/** Physical key and Shift state for a character, on the DevLys layout (Hindi) or US layout (English). */
export function locateKey(ch: string): { cap: KeyCap; shift: boolean } | null {
  for (const row of KEYBOARD) {
    for (const cap of row) {
      if (cap.key === ch) return { cap, shift: false }
      if (cap.shiftKey === ch) return { cap, shift: true }
    }
  }
  if (/^[A-Z]$/.test(ch)) {
    const lower = locateKey(ch.toLowerCase())
    return lower ? { cap: lower.cap, shift: true } : null
  }
  return null
}

export function fingerHint(ch: string | null, language: 'hi' | 'en'): string | null {
  if (ch === null) return null
  if (ch === ' ') return 'Space bar — thumb'
  if (ch === '\n') return 'Enter — right little finger'
  const loc = locateKey(ch)
  if (!loc) return null
  const f = FINGER[loc.cap.key]
  const glyph = language === 'hi' ? ` (${loc.shift ? loc.cap.shiftGlyph : loc.cap.glyph})` : ''
  const shift = loc.shift ? ` + ${f?.startsWith('L') ? 'right' : 'left'} Shift` : ''
  return `Key ${loc.shift ? loc.cap.shiftKey : loc.cap.key}${glyph}: ${f ? FINGER_NAME[f] : ''}${shift}`
}

const offsets = ['ml-0', 'ml-[1.5rem]', 'ml-[2rem]', 'ml-[3rem]']

/**
 * On-screen keyboard generated from the DevLys 010 mapping (engines/devlys/keymap.ts), not copied from any picture.
 * Hindi keys show the glyph drawn by DevLys (shifted glyph on top) and the English key underneath.
 */
export function VisualKeyboard({ language, next, className }: { language: 'hi' | 'en'; next: string | null; className?: string }) {
  const loc = next && next !== ' ' && next !== '\n' ? locateKey(next) : null
  const shiftSide = loc?.shift ? (FINGER[loc.cap.key]?.startsWith('L') ? 'right' : 'left') : null
  return (
    <div className={cx('rounded-xl border border-line bg-surface-2 p-3 select-none', className)} aria-hidden="true">
      {KEYBOARD.map((row, r) => (
        <div key={r} className={cx('mb-1 flex gap-1', offsets[r])}>
          {r === 3 && <Mod label="Shift" active={shiftSide === 'left'} wide />}
          {row.map((cap) => {
            const active = loc?.cap.key === cap.key
            return (
              <div
                key={cap.key}
                className={cx(
                  'flex h-12 w-10 flex-col items-center justify-between rounded-md border px-0.5 py-0.5 text-center sm:w-11',
                  active ? 'border-brand bg-brand text-brand-ink shadow' : 'border-line-strong bg-surface text-ink',
                  ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'].includes(cap.key) && !active && 'border-b-2',
                )}
              >
                {language === 'hi' ? (
                  <>
                    <span className={cx('font-hindi text-[0.7rem] leading-none', active && loc?.shift ? 'font-bold' : 'opacity-70')}>{cap.shiftGlyph}</span>
                    <span className={cx('font-hindi text-sm leading-none', active && !loc?.shift && 'font-bold')}>{cap.glyph}</span>
                    <span className="font-mono text-[0.6rem] leading-none opacity-60">{cap.key}</span>
                  </>
                ) : (
                  <>
                    <span className="font-mono text-[0.65rem] leading-none opacity-60">{/[a-z]/.test(cap.key) ? '' : cap.shiftKey}</span>
                    <span className="font-mono text-sm leading-none">{/[a-z]/.test(cap.key) ? cap.key.toUpperCase() : cap.key}</span>
                    <span />
                  </>
                )}
              </div>
            )
          })}
          {r === 3 && <Mod label="Shift" active={shiftSide === 'right'} wide />}
        </div>
      ))}
      <div className="mt-1 flex justify-center">
        <div className={cx('h-9 w-72 rounded-md border text-center text-xs leading-9', next === ' ' ? 'border-brand bg-brand text-brand-ink' : 'border-line-strong bg-surface text-ink-3')}>
          Space
        </div>
      </div>
    </div>
  )
}

function Mod({ label, active, wide }: { label: string; active: boolean; wide?: boolean }) {
  return (
    <div className={cx('flex h-12 items-center justify-center rounded-md border text-xs', wide ? 'w-14' : 'w-10', active ? 'border-brand bg-brand text-brand-ink' : 'border-line-strong bg-surface text-ink-3')}>
      {label}
    </div>
  )
}
