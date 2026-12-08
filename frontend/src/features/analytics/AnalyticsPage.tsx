import { useId, useRef, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router'
import { cx, PageHeader } from '../../ui/primitives.tsx'
import { PracticeActivity } from './ActivityPanel.tsx'
import EfficiencyTab from './EfficiencyTab.tsx'
import OverallTab from './OverallTab.tsx'
import TypingTab from './TypingTab.tsx'

const tabs = [
  { value: 'overall', label: 'Overall' },
  { value: 'hi', label: 'Hindi typing' },
  { value: 'en', label: 'English typing' },
  { value: 'word', label: 'Word' },
  { value: 'excel', label: 'Excel' },
] as const

type TabValue = (typeof tabs)[number]['value']
const isTab = (v: string | null): v is TabValue => tabs.some((t) => t.value === v)

export default function AnalyticsPage() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: TabValue = isTab(raw) ? raw : 'overall'
  const id = useId()
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  const select = (v: TabValue, focus = false) => {
    const next = new URLSearchParams(params)
    if (v === 'overall') next.delete('tab')
    else next.set('tab', v)
    setParams(next, { replace: true })
    if (focus) refs.current[tabs.findIndex((t) => t.value === v)]?.focus()
  }

  // WAI-ARIA tabs: arrow keys move between tabs, Home/End jump to the ends.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = tabs.length - 1
    if (next >= 0) {
      e.preventDefault()
      select(tabs[next].value, true)
    }
  }

  return (
    <div>
      <PageHeader
        title="Progress"
        subtitle="Calculated only from attempts you have submitted. Marks follow the exam's marking; speed (WPM) and accuracy are practice measures. Each paper is qualified separately."
      />
      <div className="-mx-4 overflow-x-auto px-4 pb-1">
        <div role="tablist" aria-label="Analytics sections" className="inline-flex min-w-max rounded-lg border border-line bg-surface-2 p-1">
          {tabs.map((t, i) => (
            <button
              key={t.value}
              ref={(el) => {
                refs.current[i] = el
              }}
              role="tab"
              type="button"
              id={`${id}-tab-${t.value}`}
              aria-selected={tab === t.value}
              aria-controls={`${id}-panel`}
              tabIndex={tab === t.value ? 0 : -1}
              onClick={() => select(t.value)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cx('rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap', tab === t.value ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink')}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tab}`} className="mt-6">
        {tab === 'overall' && (
          <div className="space-y-10">
            <OverallTab />
            <PracticeActivity />
          </div>
        )}
        {tab === 'hi' && <TypingTab key="hi" language="hi" />}
        {tab === 'en' && <TypingTab key="en" language="en" />}
        {tab === 'word' && <EfficiencyTab key="word" application="word" />}
        {tab === 'excel' && <EfficiencyTab key="excel" application="excel" />}
      </div>
    </div>
  )
}
