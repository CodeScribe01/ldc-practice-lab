import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { get } from '../../lib/api.ts'
import { fmtDateTime, fmtNumber } from '../../lib/format.ts'
import { usePaperSpec } from '../../lib/queries.ts'
import { useStartTyping } from '../../lib/startAttempt.ts'
import type { PassageWithStats, TypingMode } from '../../lib/types.ts'
import { Alert, Badge, Button, Card, cx, EmptyState, Loading, PageHeader, Segmented, Tabs } from '../../ui/primitives.tsx'
import { levelSoft, levelText } from '../practice/levels.ts'
import { FontSetup } from './FontSetup.tsx'
import { hindiLayouts, unicodeLayout } from './layouts.ts'
import {
  backspaceModes,
  durationLabel,
  durations,
  fontSizes,
  numberTests,
  resetTestSettings,
  setTestSettings,
  settingsSummary,
  startOptions,
  TYPING_LANG_KEY,
  useTestSettings,
  type NumberedTest,
  type TypingTestSettings,
} from './testSettings.ts'

interface Resumable {
  id: string
  mode: TypingMode
  language: 'hi' | 'en'
  passageTitle: string
  lastSavedAt: string
  deadlineAt: string | null
}

const groups = [
  { value: 'all', label: 'All' },
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Exam length' },
] as const
type Group = (typeof groups)[number]['value']

export default function TypingHub() {
  const { lang } = useParams()
  const language = lang === 'en' ? 'en' : lang === 'hi' ? 'hi' : null
  if (!language) return <Navigate to="/typing/hi" replace />
  return <Hub key={language} language={language} />
}

function Hub({ language }: { language: 'hi' | 'en' }) {
  const spec = usePaperSpec(language === 'hi' ? 1 : 2)
  const start = useStartTyping()
  const navigate = useNavigate()
  const settings = useTestSettings()
  const [group, setGroup] = useState<Group>('all')
  useEffect(() => localStorage.setItem(TYPING_LANG_KEY, language), [language])

  const passages = useQuery({ queryKey: ['passages', language], queryFn: ({ signal }) => get<PassageWithStats[]>(`/passages?language=${language}`, signal) })
  const resumable = useQuery({ queryKey: ['typing-resumable'], queryFn: ({ signal }) => get<Resumable[]>('/typing-attempts/resumable', signal) })

  const tests = useMemo(() => numberTests(passages.data ?? []), [passages.data])
  const shown = group === 'all' ? tests : tests.filter((t) => t.difficulty === group)
  const done = tests.filter((t) => t.attempts > 0).length
  const nextTest = shown.find((t) => t.attempts === 0) ?? null
  const mine = (resumable.data ?? []).filter((r) => r.language === language)
  const name = language === 'hi' ? 'Hindi' : 'English'

  // Learning mode keeps the chosen Hindi keyboard; the RSSB preset types in DevLys 010.
  const layout = settings.rssb ? 'devlys' : settings.layout
  const begin = (slug: string, mode?: TypingMode) =>
    start.mutate(mode === 'learning' ? { passageSlug: slug, mode, layout } : { passageSlug: slug, ...startOptions(settings) })
  const random = () => {
    const pool = shown.filter((t) => t.attempts === 0)
    const from = pool.length ? pool : shown
    if (from.length) begin(from[Math.floor(Math.random() * from.length)].slug)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${name} typing tests`}
        subtitle={
          <>
            A numbered series of timed tests on original passages written for this app (not previous-year papers). Pick your settings once; every test uses them.
            {spec && (
              <>
                {' '}
                RSSB pattern: {spec.passageWords} words in {spec.durationSeconds / 60} minutes{spec.font ? `, ${spec.font}` : ''}.
              </>
            )}
          </>
        }
        actions={
          <>
            <Tabs
              value={language}
              onChange={(l) => navigate(`/typing/${l}`)}
              items={[
                { value: 'hi', label: 'Hindi' },
                { value: 'en', label: 'English' },
              ]}
            />
            <Link to={`/typing/${language}/drills`}>
              <Button variant="secondary">Key drills</Button>
            </Link>
          </>
        }
      />

      {language === 'hi' && !unicodeLayout(layout) && <FontSetup compact />}
      {start.error && <Alert tone="bad">{(start.error as Error).message}</Alert>}

      <div className="grid items-start gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <SettingsPanel s={settings} language={language} />

        <div className="min-w-0 space-y-6">
          {mine.length > 0 && (
            <Card>
              <h2 className="mb-2 font-semibold text-ink">Unfinished</h2>
              <ul className="divide-y divide-line">
                {mine.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="font-medium text-ink" lang={language}>
                        {r.passageTitle}
                      </p>
                      <p className="text-xs text-ink-3">
                        last saved {fmtDateTime(r.lastSavedAt)}
                        {r.deadlineAt ? ` · time ends ${fmtDateTime(r.deadlineAt)}` : ''}
                      </p>
                    </div>
                    <Button size="sm" onClick={() => navigate(`/typing/session/${r.id}`)}>
                      Resume
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div>
                <h2 className="font-semibold text-ink">Test series</h2>
                <p className="text-xs text-ink-3">
                  {done} of {tests.length} tests done · each start uses: {settingsSummary(settings, language)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={random} disabled={!shown.length || start.isPending}>
                  Random test
                </Button>
                {nextTest && (
                  <Button size="sm" busy={start.isPending} onClick={() => begin(nextTest.slug)}>
                    Start test {nextTest.number}
                  </Button>
                )}
              </div>
            </div>
            <div className="border-b border-line px-4 py-2">
              <Tabs value={group} onChange={setGroup} items={groups.map((g) => ({ value: g.value, label: g.label }))} />
            </div>
            {passages.isLoading ? (
              <Loading />
            ) : shown.length === 0 ? (
              <div className="p-4">
                <EmptyState title="No tests in this group yet" />
              </div>
            ) : (
              <ol className="divide-y divide-line" aria-label={`${name} tests`}>
                {shown.map((t) => (
                  <TestRow
                    key={t.slug}
                    t={t}
                    language={language}
                    busy={start.isPending}
                    keyHints={language === 'en' || !unicodeLayout(layout)}
                    onStart={() => begin(t.slug)}
                    onLearn={() => begin(t.slug, 'learning')}
                  />
                ))}
              </ol>
            )}
          </Card>
          <p className="text-xs text-ink-3">
            Speed, accuracy and full/half mistakes are practice measures. The RSSB marks each test as correct words × {spec?.marksPerWord ?? (language === 'hi' ? 0.0625 : 0.05)}
            {spec ? ` (maximum ${spec.maxMarks}, ${spec.qualifyingMarks} to qualify)` : ''}; every result shows that figure separately.
          </p>
        </div>
      </div>
    </div>
  )
}

function TestRow({
  t,
  language,
  busy,
  keyHints,
  onStart,
  onLearn,
}: {
  t: NumberedTest
  language: 'hi' | 'en'
  busy: boolean
  keyHints: boolean
  onStart: () => void
  onLearn: () => void
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-lg text-sm font-semibold tabular-nums', t.attempts ? 'bg-good-soft text-good' : 'bg-surface-2 text-ink-2')}>
        {t.number}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-ink" lang={language}>
          <span className="sr-only">Test {t.number}: </span>
          {t.title}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
          {t.level && (
            <span className={cx('rounded px-1.5 py-0.5 font-semibold uppercase', levelSoft[t.level], levelText[t.level])} title="Also a ranked practice set on the Practice page">
              Model paper · {t.level}
            </span>
          )}
          <span>
            {t.wordCount} words{t.topic ? ` · ${t.topic}` : ''}
            {t.difficulty === 'advanced' && !t.level && ' · exam length'}
          </span>
        </p>
      </div>
      <div className="w-40 text-right text-xs">
        {t.attempts ? (
          <>
            <p className="font-medium text-ink tabular-nums">
              best {fmtNumber(t.bestGrossWpm ?? 0)} wpm · {fmtNumber(t.bestAccuracy ?? 0)}%
            </p>
            <p className="text-ink-3">
              {t.attempts} {t.attempts === 1 ? 'attempt' : 'attempts'}
            </p>
          </>
        ) : (
          <Badge>New</Badge>
        )}
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" onClick={onLearn} disabled={busy} title={keyHints ? 'Untimed, with the on-screen keyboard and finger hints' : 'Untimed, with words coloured as you type'}>
          Learn
        </Button>
        <Button size="sm" onClick={onStart} disabled={busy}>
          {t.attempts ? 'Retake' : 'Start'}
        </Button>
      </div>
    </li>
  )
}

function SettingsPanel({ s, language }: { s: TypingTestSettings; language: 'hi' | 'en' }) {
  const id = useId()
  const locked = s.rssb
  return (
    <Card className="space-y-5 xl:sticky xl:top-6">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-ink">Test settings</h2>
        <button type="button" className="text-xs text-ink-3 underline hover:text-ink" onClick={resetTestSettings}>
          Reset
        </button>
      </div>

      <label className={cx('flex cursor-pointer gap-3 rounded-lg border p-3', locked ? 'border-brand bg-brand-soft' : 'border-line')}>
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--c-brand)]" checked={s.rssb} onChange={(e) => setTestSettings({ rssb: e.target.checked })} />
        <span>
          <span className="block text-sm font-medium text-ink">RSSB exam conditions</span>
          <span className="block text-xs text-ink-2">
            The examination's own rules: its time, Backspace only inside the current word, no highlighting or live feedback, no early submission.
          </span>
        </span>
      </label>

      <fieldset disabled={locked} className={cx('space-y-5', locked && 'opacity-50')}>
        <Setting label="Time (minutes)" id={`${id}-time`}>
          <Segmented
            labelledBy={`${id}-time`}
            value={s.duration}
            onChange={(v) => setTestSettings({ duration: v })}
            disabled={locked}
            options={durations.map((d) => ({ value: d, label: d === 0 ? 'No limit' : `${d / 60}`, title: durationLabel(d) }))}
          />
        </Setting>

        {language === 'hi' && (
          <Setting label="Hindi keyboard" id={`${id}-kb`}>
            <div role="radiogroup" aria-labelledby={`${id}-kb`} className="space-y-1.5">
              {hindiLayouts.map((l) => (
                <label key={l.value} className="flex cursor-pointer items-start gap-2 text-sm">
                  <input type="radio" name={`${id}-kb`} className="mt-1 accent-[var(--c-brand)]" checked={s.layout === l.value} onChange={() => setTestSettings({ layout: l.value })} />
                  <span>
                    <span className="font-medium text-ink">{l.label}</span>
                    {l.value === 'devlys' && <span className="ml-1.5 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink-2">RSSB</span>}
                    <span className="block text-xs text-ink-3">{l.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-ink-3">
              The RSSB test is typed in DevLys 010. The other keyboards are for practice; every test is still marked the RSSB way.
            </p>
          </Setting>
        )}

        <Setting label="Backspace" id={`${id}-bs`}>
          <div role="radiogroup" aria-labelledby={`${id}-bs`} className="space-y-1.5">
            {backspaceModes.map((b) => (
              <label key={b.value} className="flex cursor-pointer items-start gap-2 text-sm">
                <input type="radio" name={`${id}-bs`} className="mt-1 accent-[var(--c-brand)]" checked={s.backspace === b.value} onChange={() => setTestSettings({ backspace: b.value })} />
                <span>
                  <span className="font-medium text-ink">{b.label}</span>
                  {b.value === 'word' && <span className="ml-1.5 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink-2">RSSB</span>}
                  <span className="block text-xs text-ink-3">{b.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </Setting>

        <Setting label="While typing" id={`${id}-show`}>
          <div role="group" aria-labelledby={`${id}-show`} className="space-y-1.5">
            <Check checked={s.highlight} onChange={(v) => setTestSettings({ highlight: v })}>
              Highlight the current word
            </Check>
            <Check checked={s.liveColours} onChange={(v) => setTestSettings({ liveColours: v })}>
              Colour words right/wrong as I type
            </Check>
            <Check checked={s.liveSpeed} onChange={(v) => setTestSettings({ liveSpeed: v })}>
              Show my speed
            </Check>
          </div>
        </Setting>

        <Setting label="Text size" id={`${id}-size`}>
          <Segmented labelledBy={`${id}-size`} value={s.fontSize} onChange={(v) => setTestSettings({ fontSize: v })} disabled={locked} options={fontSizes} />
        </Setting>
      </fieldset>
      <p className="text-xs text-ink-3">Kept on this device. The passage is shown above the typing box, as in the examination.</p>
    </Card>
  )
}

function Setting({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div>
      <p id={id} className="mb-1.5 text-xs font-medium tracking-wide text-ink-3 uppercase">
        {label}
      </p>
      {children}
    </div>
  )
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
      <input type="checkbox" className="h-4 w-4 accent-[var(--c-brand)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}
