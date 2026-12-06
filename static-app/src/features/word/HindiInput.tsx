/**
 * Text field with an optional "Hindi (DevLys keys)" mode: the user types DevLys 010 keystrokes (ASCII) and the
 * field shows / stores the Unicode Devanagari produced by devlysToUnicode. A hidden keystroke buffer is kept and
 * decoded on every change; Backspace removes the last keystroke.
 */
import { useRef, type KeyboardEvent } from 'react'
import { cx } from '../../ui/primitives.tsx'
import { devlysKey, devlysValue, type DevlysBuffer } from './devlysBuffer.ts'

export function HindiInput({
  value,
  onChange,
  hindi,
  label,
  id,
  autoFocus,
  width,
  onEnter,
}: {
  value: string
  onChange: (v: string) => void
  hindi: boolean
  label: string
  id?: string
  autoFocus?: boolean
  width?: number | string
  onEnter?: () => void
}) {
  const buf = useRef<DevlysBuffer>({ prefix: value, keys: '' })
  const emitted = useRef(value)
  const emit = (v: string) => {
    emitted.current = v
    onChange(v)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (onEnter) {
        e.preventDefault()
        onEnter()
      }
      return
    }
    if (!hindi) return
    // A value that did not come from this field (dialog reset, typed in English mode) restarts the buffer.
    if (value !== emitted.current) {
      buf.current = { prefix: value, keys: '' }
      emitted.current = value
    }
    const next = devlysKey(buf.current, e.key, { ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey })
    if (!next) return
    e.preventDefault()
    buf.current = next
    const v = devlysValue(next)
    emit(v)
    const el = e.currentTarget
    requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length))
  }
  return (
    <input
      id={id}
      className={cx('wd-in', 'is-hindi')}
      aria-label={label}
      autoFocus={autoFocus}
      autoComplete="off"
      spellCheck={false}
      style={{ width }}
      value={value}
      onKeyDown={onKeyDown}
      onChange={(e) => {
        // English mode, or input that bypassed keydown (IME): take the text as is.
        buf.current = { prefix: e.target.value, keys: '' }
        emit(e.target.value)
      }}
    />
  )
}

export function HindiToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="wd-hindi-toggle" title="Type with DevLys 010 keys; the text is stored as Unicode Hindi">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      Hindi (DevLys keys)
    </label>
  )
}
