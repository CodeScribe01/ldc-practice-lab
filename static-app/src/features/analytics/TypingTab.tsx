import { Link } from 'react-router'
import { GLYPH, keyFor } from '../../engines/devlys/index.ts'
import { fmtDateTime, fmtMarks, fmtNumber, fmtPercent } from '../../lib/format.ts'
import type { TypingAnalytics } from '../../lib/types.ts'
import { Alert, Card, Loading } from '../../ui/primitives.tsx'
import { DataTable, DotKey, Figure, RankedBars, ThresholdKey, Tile, TrendChart, type TrendPoint } from './charts.tsx'
import { accuracyFloor, marksTicks, paperScale } from './data.ts'
import { INTEGRITY_FLAG, modeLabel, typingErrorLabels, typingErrorLabel } from './labels.ts'
import { Delta, DevlysWord, EnglishWord, LoadError, Section } from './parts.tsx'
import { useOverallAnalytics, useTypingAnalytics } from './queries.ts'

type Row = TypingAnalytics['series'][number]

export default function TypingTab({ language }: { language: 'hi' | 'en' }) {
  const q = useTypingAnalytics(language)
  // Paper maximum and qualifying mark for the marks chart (the typing endpoint does not repeat them).
  const overall = useOverallAnalytics()
  const name = language === 'hi' ? 'Hindi typing' : 'English typing'
  const paperNo = language === 'hi' ? 1 : 2

  if (q.isPending) return <Loading label={`Loading ${name} analytics…`} />
  if (q.isError) return <LoadError error={q.error} onRetry={() => q.refetch()} what={`${name} analytics`} />
  const t = q.data

  if (t.attempts === 0)
    return (
      <Card>
        <h2 className="text-lg font-semibold text-ink">No {name} attempts yet</h2>
        <p className="mt-1 text-sm text-ink-2">Speed, accuracy, marks and your most frequent mistakes appear here after you submit a passage.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to={`/practice/${language}`} className="inline-flex h-10 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-ink hover:brightness-110">
            Type a passage
          </Link>
          {language === 'hi' && (
            <Link to="/typing/hi/drills" className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">
              DevLys 010 font and key drills
            </Link>
          )}
        </div>
      </Card>
    )

  const paper = overall.data?.papers.find((p) => p.number === paperNo)
  const series = t.series
  const latest = series.at(-1)!
  const best = Math.max(...series.map((r) => r.netWpm))
  const fullCount = series.filter((r) => r.fullLength).length

  return (
    <div className="space-y-10">
      <Section id={`ty-${language}-summary`} title={`${name}: summary`} description="Correct-word speed (correct words per minute) and accuracy are practice measures. Marks are official-style: correct words only, for full-length passages.">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Tile label="Attempts" value={t.attempts} sub={`${fullCount} full-length · ${t.attempts - fullCount} short passage`} />
          <Tile label="Latest correct-word speed" value={`${fmtNumber(latest.netWpm)} WPM`} sub={`Gross ${fmtNumber(latest.grossWpm)} WPM`} />
          <Tile label="Latest accuracy" value={fmtPercent(latest.accuracy)} sub={`${latest.correct} correct words`} />
          <Tile label="Best correct-word speed" value={`${fmtNumber(best)} WPM`} sub="Across all attempts" />
        </div>
        <Improvement t={t} />
      </Section>

      <Section id={`ty-${language}-trend`} title="Over your attempts" description="Every submitted attempt in order, all modes. Short passages are drawn as rings.">
        {series.length < 2 ? (
          <Card>
            <p className="text-sm text-ink-2">
              One attempt so far ({fmtDateTime(latest.date)}): <span className="font-semibold text-ink">{fmtNumber(latest.netWpm)} correct WPM</span> at{' '}
              <span className="font-semibold text-ink">{fmtPercent(latest.accuracy)}</span> accuracy. Trend charts appear after a second attempt.
            </p>
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <Figure
                title="Correct-word speed per attempt"
                description="Correct words per minute (practice measure)."
                legend={<ShapeLegend />}
                table={<SeriesTable rows={series} />}
              >
                <TrendChart points={points(series, (r) => r.netWpm, (v) => `${fmtNumber(v)} correct WPM`)} format={(v) => fmtNumber(v, 0)} ariaLabel="Correct words per minute per attempt" />
              </Figure>
            </Card>
            <Card>
              <Figure title="Accuracy per attempt" description="Correct words as a share of words judged (practice measure)." legend={<ShapeLegend />} table={<SeriesTable rows={series} />}>
                <TrendChart
                  points={points(series, (r) => r.accuracy, (v) => `${fmtPercent(v)} accuracy`)}
                  domain={[accuracyFloor(series.map((r) => r.accuracy)), 100]}
                  format={(v) => `${fmtNumber(v, 0)}%`}
                  ariaLabel="Accuracy per attempt"
                />
              </Figure>
            </Card>
          </div>
        )}
      </Section>

      <Section id={`ty-${language}-marks`} title="Marks on full-length passages" description={`Only full-length passages (${language === 'hi' ? '400' : '500'}-word papers) give marks comparable with the exam; short passages are left out.`}>
        <Card>
          {overall.isPending ? <Loading label="Loading paper details…" /> : <MarksChart series={series} max={paper?.maxMarks ?? null} qualifying={paper ? paperScale(paper, overall.data?.history).qualifying : null} />}
        </Card>
      </Section>

      <Section id={`ty-${language}-errors`} title="Where the marks go" description="Counts over all your attempts in this language.">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <ErrorTotals totals={t.errorTotals} />
          </Card>
          <Card>
            <DifficultKeys keys={t.difficultKeys} language={language} />
          </Card>
          <Card>
            <FrequentMistakes rows={t.frequentMistakes} language={language} />
          </Card>
          <Card>
            <MissedWords rows={t.frequentlyMissed} language={language} />
          </Card>
        </div>
      </Section>
    </div>
  )
}

function points(series: Row[], pick: (r: Row) => number, valueText: (v: number) => string): TrendPoint[] {
  return series.map((r, i) => ({
    n: i + 1,
    value: pick(r),
    hollow: !r.fullLength,
    tip: {
      title: `Attempt ${i + 1} · ${fmtDateTime(r.date)}`,
      value: valueText(pick(r)),
      lines: [`${modeLabel(r.mode)} · ${r.fullLength ? 'full-length' : 'short passage'}`, r.passageTitle],
    },
  }))
}

function ShapeLegend() {
  return (
    <>
      <DotKey>Full-length passage</DotKey>
      <DotKey hollow>Short passage</DotKey>
    </>
  )
}

function SeriesTable({ rows }: { rows: Row[] }) {
  return (
    <DataTable
      caption="Typing attempts"
      rows={rows}
      rowKey={(r) => r.id}
      columns={[
        { header: '#', cell: (r) => rows.indexOf(r) + 1, numeric: true },
        { header: 'Date', cell: (r) => fmtDateTime(r.date) },
        { header: 'Mode', cell: (r) => modeLabel(r.mode) },
        {
          header: 'Passage',
          cell: (r) => (
            <Link to={`/typing/result/${r.id}`} className="text-brand hover:underline">
              {r.passageTitle || 'Result'}
            </Link>
          ),
        },
        { header: 'Correct WPM', cell: (r) => fmtNumber(r.netWpm), numeric: true },
        { header: 'Gross WPM', cell: (r) => fmtNumber(r.grossWpm), numeric: true },
        { header: 'Accuracy', cell: (r) => fmtPercent(r.accuracy), numeric: true },
        { header: 'Marks', cell: (r) => (r.marks != null ? fmtMarks(r.marks) : 'short passage'), numeric: true },
      ]}
    />
  )
}

function Improvement({ t }: { t: TypingAnalytics }) {
  const i = t.improvement
  const k = Math.min(5, Math.floor(t.attempts / 2))
  return (
    <div className="mt-4 rounded-xl border border-line bg-surface p-4">
      <h3 className="font-semibold text-ink">Speed change</h3>
      {i ? (
        <>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-ink-2">
            <span>
              First {k} attempts: <span className="font-semibold text-ink">{fmtNumber(i.earlierNetWpm)} correct WPM</span>
            </span>
            <span aria-hidden="true">→</span>
            <span>
              Last {k} attempts: <span className="font-semibold text-ink">{fmtNumber(i.recentNetWpm)} correct WPM</span>
            </span>
            <Delta value={i.change} unit="WPM" digits={1} />
          </p>
          <p className="mt-1 text-xs text-ink-3">Average correct-word speed of your first and last attempts (up to 5 each, all modes and passage lengths).</p>
        </>
      ) : (
        <p className="mt-1 text-sm text-ink-2">Needs at least 4 attempts to compare earlier with recent speed (you have {t.attempts}).</p>
      )}
    </div>
  )
}

function MarksChart({ series, max, qualifying }: { series: Row[]; max: number | null; qualifying: number | null }) {
  const full = series.map((r, i) => ({ r, n: i + 1 })).filter((x) => x.r.fullLength && x.r.marks != null)
  const table = (
    <DataTable
      caption="Marks on full-length passages"
      rows={full}
      rowKey={(x) => x.r.id}
      columns={[
        { header: 'Attempt', cell: (x) => x.n, numeric: true },
        { header: 'Date', cell: (x) => fmtDateTime(x.r.date) },
        { header: 'Mode', cell: (x) => modeLabel(x.r.mode) },
        { header: 'Marks', cell: (x) => `${fmtMarks(x.r.marks)}${max != null ? ` / ${fmtMarks(max)}` : ''}`, numeric: true },
        { header: 'Correct words', cell: (x) => x.r.correct, numeric: true },
      ]}
    />
  )
  return (
    <Figure
      title="Marks per full-length attempt"
      description="Rings are practice or learning attempts (not timed); filled dots are timed or exam attempts, which also count towards the paper status."
      legend={
        full.length >= 2 ? (
          <>
            <DotKey>Timed or exam</DotKey>
            <DotKey hollow>Practice or learning</DotKey>
            {qualifying != null && <ThresholdKey>Qualifying mark ({fmtMarks(qualifying)})</ThresholdKey>}
          </>
        ) : undefined
      }
      table={full.length > 0 ? table : undefined}
    >
      {full.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-2">No full-length passage submitted yet.</p>
      ) : full.length === 1 ? (
        <p className="rounded-lg bg-surface-2 px-4 py-5 text-sm text-ink-2">
          One full-length attempt so far:{' '}
          <span className="font-semibold text-ink">
            {fmtMarks(full[0].r.marks)}
            {max != null && ` / ${fmtMarks(max)}`}
          </span>{' '}
          ({modeLabel(full[0].r.mode).toLowerCase()}, {fmtDateTime(full[0].r.date)}). A trend line needs at least two.
        </p>
      ) : (
        <TrendChart
          points={full.map(({ r, n }) => ({
            n,
            value: r.marks!,
            hollow: r.mode !== 'timed' && r.mode !== 'exam',
            tip: {
              title: `Attempt ${n} · ${fmtDateTime(r.date)}`,
              value: `${fmtMarks(r.marks)}${max != null ? ` / ${fmtMarks(max)}` : ''} marks`,
              lines: [`${modeLabel(r.mode)} · ${r.correct} correct words`, r.passageTitle],
            },
          }))}
          domain={max != null ? [0, max] : undefined}
          ticks={max != null ? marksTicks(max) : undefined}
          format={fmtMarks}
          reference={qualifying != null ? { value: qualifying } : undefined}
          ariaLabel="Marks per full-length attempt"
          xMax={series.length}
        />
      )}
    </Figure>
  )
}

function ErrorTotals({ totals }: { totals: Record<string, number> }) {
  const integrity = totals[INTEGRITY_FLAG] ?? 0
  const rows = Object.entries(totals)
    .filter(([k, v]) => k !== INTEGRITY_FLAG && v > 0)
    .sort((a, b) => b[1] - a[1])
  return (
    <Figure title="Errors by type" description="How your mistakes were classified, all attempts in this language. Each mistake counts once.">
      {rows.length === 0 ? (
        <p className="text-sm text-ink-2">No errors recorded.</p>
      ) : (
        <RankedBars
          label="Errors by type"
          rows={rows.map(([k, v]) => ({ key: k, label: typingErrorLabel(k), note: typingErrorLabels[k]?.hint, value: v, display: String(v) }))}
        />
      )}
      {integrity > 0 && (
        <Alert tone="warn" className="mt-4" title={`${integrity} timed or exam ${integrity === 1 ? 'attempt was' : 'attempts were'} given 0 marks`}>
          The text appeared without the keystrokes needed to type it (for example pasted or autofilled), so no marks were awarded.
        </Alert>
      )}
    </Figure>
  )
}

function FrequentMistakes({ rows, language }: { rows: TypingAnalytics['frequentMistakes']; language: 'hi' | 'en' }) {
  return (
    <Figure title="Frequent mistakes" description={language === 'hi' ? 'Passage word and what you typed. Hindi is shown in Unicode with the DevLys 010 keys below.' : 'Passage word and what you typed.'}>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-2">No wrongly typed words yet.</p>
      ) : (
        <div className="max-h-[28rem] overflow-y-auto rounded" tabIndex={0} role="region" aria-label="Frequent mistakes, scrollable">
          <DataTable
            caption="Frequent mistakes"
            rows={rows}
            rowKey={(r, i) => `${r.expected}|${r.typed}|${i}`}
            columns={[
              { header: 'Passage word', cell: (r) => (language === 'hi' ? <DevlysWord keys={r.expected} /> : <EnglishWord text={r.expected} />) },
              { header: 'You typed', cell: (r) => (language === 'hi' ? <DevlysWord keys={r.typed} /> : <EnglishWord text={r.typed} />) },
              { header: 'Times', cell: (r) => r.count, numeric: true },
            ]}
          />
        </div>
      )}
    </Figure>
  )
}

function MissedWords({ rows, language }: { rows: TypingAnalytics['frequentlyMissed']; language: 'hi' | 'en' }) {
  return (
    <Figure title="Frequently missed words" description="Passage words you skipped.">
      {rows.length === 0 ? (
        <p className="text-sm text-ink-2">No skipped words yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {rows.map((r) => (
            <li key={r.word} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
              {language === 'hi' ? <DevlysWord keys={r.word} /> : <EnglishWord text={r.word} />}
              <span className="text-sm font-medium text-ink tabular-nums" aria-label={`${r.count} times`}>
                ×{r.count}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Figure>
  )
}

function DifficultKeys({ keys, language }: { keys: TypingAnalytics['difficultKeys']; language: 'hi' | 'en' }) {
  return (
    <Figure
      title="Difficult keys"
      description={
        language === 'hi'
          ? 'Keys whose characters were most often missing or out of place in wrongly typed words. The glyph is what the key types in DevLys 010.'
          : 'Characters most often missing or out of place in wrongly typed words.'
      }
    >
      {keys.length === 0 ? (
        <p className="text-sm text-ink-2">No difficult keys yet.</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {keys.map((k) => {
            const cap = keyFor(k.key)
            const glyph = GLYPH[k.key]
            return (
              <li key={k.key} className="flex flex-col items-center rounded-lg border border-line-strong bg-surface-2 px-2 py-2 text-center">
                {language === 'hi' ? (
                  <>
                    <span lang="hi" className="font-hindi text-xl leading-tight text-ink">
                      {glyph ?? k.key}
                    </span>
                    <kbd className="font-mono text-xs text-ink-2">
                      {cap?.shift ? 'Shift + ' : ''}
                      {cap ? cap.cap.key : k.key}
                    </kbd>
                  </>
                ) : (
                  <kbd className="font-mono text-lg text-ink">{k.key === ' ' ? 'Space' : k.key}</kbd>
                )}
                <span className="mt-0.5 text-xs text-ink-3 tabular-nums">×{k.count}</span>
              </li>
            )
          })}
        </ul>
      )}
    </Figure>
  )
}
