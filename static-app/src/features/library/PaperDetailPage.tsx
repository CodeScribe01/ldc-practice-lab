import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { get } from '../../lib/api.ts'
import { fmtDate, fmtMarks } from '../../lib/format.ts'
import type { PaperDetail } from '../../lib/types.ts'
import { Alert, Button, Card, Loading, PageHeader } from '../../ui/primitives.tsx'
import { useStartEfficiency } from '../efficiency/EfficiencyHub.tsx'
import { useStartTyping } from '../typing/TypingHub.tsx'
import { AuthenticityBadge, authenticityLabel, paperTypeLabel } from './AuthenticityBadge.tsx'

export default function PaperDetailPage() {
  const { slug = '' } = useParams()
  const q = useQuery({ queryKey: ['paper', slug], queryFn: ({ signal }) => get<PaperDetail>(`/papers/${slug}`, signal) })
  const startTyping = useStartTyping()
  const startEff = useStartEfficiency()
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <Alert tone="bad">{(q.error as Error)?.message ?? 'Paper not found.'}</Alert>
  const { paper: p, source, tasks, passage } = q.data
  const a = authenticityLabel[p.authenticity]
  const hindi = p.language === 'hi'

  return (
    <div className="space-y-6">
      <PageHeader
        title={p.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <AuthenticityBadge authenticity={p.authenticity} />
            <span>{paperTypeLabel[p.paperType] ?? p.paperType}</span>
            <span>· Paper {p.paperNumber}</span>
            <span>
              · {p.durationSeconds / 60} min · {fmtMarks(p.maxMarks)} marks · qualifying {fmtMarks(p.qualifyingMarks)}
            </span>
          </span>
        }
        actions={
          p.kind === 'typing' ? (
            <>
              <Button variant="secondary" busy={startTyping.isPending} onClick={() => startTyping.mutate({ paperSlug: p.slug, mode: 'practice' })}>
                Practice
              </Button>
              <Button busy={startTyping.isPending} onClick={() => startTyping.mutate({ paperSlug: p.slug, mode: 'exam' })}>
                Exam mode
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" busy={startEff.isPending} onClick={() => startEff.mutate({ paperSlug: p.slug, mode: 'guided' })}>
                Guided practice
              </Button>
              <Button busy={startEff.isPending} onClick={() => startEff.mutate({ paperSlug: p.slug, mode: 'exam' })}>
                Exam mode
              </Button>
            </>
          )
        }
      />
      {(startTyping.error || startEff.error) && <Alert tone="bad">{((startTyping.error ?? startEff.error) as Error).message}</Alert>}

      <Card>
        <h2 className="font-semibold text-ink">Where this paper comes from</h2>
        <p className="mt-1 text-sm text-ink-2">{a?.long}</p>
        {p.authenticityNotes && <p className="mt-2 text-sm whitespace-pre-line text-ink-2">{p.authenticityNotes}</p>}
        {source && (
          <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[8rem_1fr]">
            <dt className="text-ink-3">Source</dt>
            <dd className="text-ink">{source.url ? <a href={source.url} target="_blank" rel="noreferrer noopener" className="underline">{source.title}</a> : source.title}</dd>
            {source.publisher && (
              <>
                <dt className="text-ink-3">Publisher</dt>
                <dd className="text-ink">{source.publisher}</dd>
              </>
            )}
            {source.notes && (
              <>
                <dt className="text-ink-3">Notes</dt>
                <dd className="text-ink-2">{source.notes}</dd>
              </>
            )}
          </dl>
        )}
        {p.year && <p className="mt-2 text-sm text-ink-2">Year {p.year}{p.examDate ? ` · ${fmtDate(p.examDate)}` : ''}{p.setCode ? ` · set ${p.setCode}` : ''}</p>}
      </Card>

      {passage && (
        <Card>
          <h2 className="font-semibold text-ink">Passage</h2>
          <p className="mt-1 text-sm text-ink-2">
            <span lang={p.language}>{passage.title}</span> · {passage.wordCount} words · {passage.difficulty}. The text is shown when you start.
          </p>
        </Card>
      )}

      {tasks.length > 0 && (
        <Card>
          <h2 className="mb-3 font-semibold text-ink">Questions ({tasks.length})</h2>
          <ol className="space-y-2">
            {tasks.map((t) => (
              <li key={t.order} className="flex gap-3 text-sm">
                <span className="w-6 shrink-0 text-right font-semibold text-ink-3">{t.order}.</span>
                <div className="flex-1">
                  <p className={hindi ? 'font-hindi text-base text-ink' : 'text-ink'} lang={p.language}>
                    {t.instruction}
                  </p>
                  {hindi && t.instructionEn && <p className="text-xs text-ink-3">{t.instructionEn}</p>}
                </div>
                <span className="shrink-0 text-ink-3 tabular-nums">{fmtMarks(t.marks)}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}
      <Link to="/papers" className="text-sm text-brand hover:underline">
        ← All papers
      </Link>
    </div>
  )
}
