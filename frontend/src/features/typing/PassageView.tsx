import { memo, useEffect, useMemo, useRef } from 'react'
import { devlysToUnicode } from '../../engines/devlys/index.ts'
import { cx } from '../../ui/primitives.tsx'
import type { HindiLayout } from './layouts.ts'
import { typingTextClass, type TypingFontSize } from './testSettings.ts'

export type WordState = 'correct' | 'incorrect' | 'missed' | 'pending'

interface Token {
  word: string
  /** Line break(s) before this word. */
  breaks: number
}

export function passageTokens(text: string): Token[] {
  const out: Token[] = []
  let breaks = 0
  for (const part of text.split(/([ \t]+|\n)/)) {
    if (part === '\n') breaks++
    else if (part && !/^[ \t]+$/.test(part)) {
      out.push({ word: part, breaks })
      breaks = 0
    }
  }
  return out
}

/**
 * The passage to copy. Hindi passages are DevLys 010 keystroke text: drawn with the DevLys font when available, otherwise
 * each word is shown in its Unicode reading (always, for the Unicode keyboards). In practice modes, words are coloured
 * by the live comparison.
 */
export const PassageView = memo(function PassageView({
  text,
  language,
  devlysFont,
  currentWord,
  states,
  fontSize = 'medium',
  layout = 'devlys',
  className,
}: {
  text: string
  language: 'hi' | 'en'
  devlysFont: boolean
  /** Index of the word being typed (-1 = none shown). */
  currentWord: number
  /** Per-word feedback (practice only); omit in timed/exam modes. */
  states?: WordState[]
  fontSize?: TypingFontSize
  /** Kruti Dev 010 draws the text in the Kruti Dev font; pass devlysFont=false for the Unicode keyboards. */
  layout?: HindiLayout
  className?: string
}) {
  const tokens = useMemo(() => passageTokens(text), [text])
  const unicode = language === 'hi' && !devlysFont
  const shown = useMemo(() => (unicode ? tokens.map((t) => devlysToUnicode(t.word)) : null), [tokens, unicode])
  const box = useRef<HTMLDivElement>(null)

  // Keep the word being typed, and the line after it, in view: when it gets near either edge, scroll it to a third of the
  // way down. Positions come from the screen, not offsetTop (the box is position: relative, so offsetTop is already
  // measured from the box; subtracting the box's own offset scrolled too little and left the word below the edge).
  useEffect(() => {
    const view = box.current
    const el = view?.querySelector<HTMLElement>(`[data-w="${currentWord}"]`)
    if (!view || !el) return
    const top = el.getBoundingClientRect().top - view.getBoundingClientRect().top - view.clientTop
    const line = el.offsetHeight
    if (top < 8 || top + 2 * line > view.clientHeight) {
      view.scrollTo({ top: Math.max(0, view.scrollTop + top - view.clientHeight / 3), behavior: 'smooth' })
    }
  }, [currentWord])

  return (
    <div
      ref={box}
      className={cx(
        'relative overflow-y-auto rounded-lg border border-line bg-white p-4 text-[#111] select-none',
        language === 'hi' && devlysFont ? (layout === 'krutidev' ? 'font-krutidev' : 'font-devlys') + ' leading-loose' : language === 'hi' ? 'font-hindi leading-loose' : 'leading-loose',
        typingTextClass(language, devlysFont, fontSize, 'passage'),
        className,
      )}
      style={language === 'en' ? { fontFamily: 'Calibri, Carlito, "Segoe UI", sans-serif' } : undefined}
      onCopy={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      aria-label="Passage"
    >
      {tokens.map((t, i) => {
        const st = states?.[i]
        return (
          <span key={i}>
            {Array.from({ length: t.breaks }, (_, b) => (
              <br key={b} />
            ))}
            <span
              data-w={i}
              aria-current={i === currentWord ? 'true' : undefined}
              className={cx(
                'rounded px-0.5',
                i === currentWord && 'bg-[#fff3b0] outline outline-1 outline-[#e0b400]',
                st === 'correct' && 'text-[#15803d]',
                st === 'incorrect' && 'bg-[#fde4e1] text-[#b42318]',
                st === 'missed' && 'text-[#b42318] line-through decoration-2',
              )}
            >
              {shown ? shown[i] : t.word}
            </span>{' '}
          </span>
        )
      })}
    </div>
  )
})

/** Unicode reading of typed DevLys text, shown under the typing box when the font is not available. */
export function UnicodePreview({ devlys }: { devlys: string }) {
  const text = useMemo(() => devlysToUnicode(devlys), [devlys])
  return (
    <div className="rounded-lg border border-dashed border-line-strong bg-surface-2 px-4 py-2 font-hindi text-lg text-ink" aria-live="off">
      <span className="mr-2 text-xs font-medium tracking-wide text-ink-3 uppercase">Your typing (Unicode view)</span>
      {text || <span className="text-ink-3">—</span>}
    </div>
  )
}
