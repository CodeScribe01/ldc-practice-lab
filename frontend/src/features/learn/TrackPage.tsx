import { Link, Navigate, useParams } from 'react-router'
import { Badge, Button, Card, Loading, PageHeader } from '../../ui/primitives.tsx'
import { tracks, useLessons } from './LearnHome.tsx'

export default function TrackPage() {
  const { track } = useParams()
  const t = tracks.find((x) => x.id === track)
  const lessons = useLessons()
  if (!t) return <Navigate to="/learn" replace />
  const list = (lessons.data ?? []).filter((l) => l.track === t.id).sort((a, b) => a.order - b.order)
  return (
    <div className="space-y-6">
      <PageHeader
        title={t.title}
        subtitle={t.text}
        actions={
          <>
            {'drills' in t && (
              <Link to={t.drills}>
                <Button variant="secondary">Typing drills</Button>
              </Link>
            )}
            <Link to="/learn">
              <Button variant="ghost">All tracks</Button>
            </Link>
          </>
        }
      />
      {lessons.isLoading ? (
        <Loading />
      ) : (
        <Card className="p-0">
          <ol className="divide-y divide-line">
            {list.map((l) => (
              <li key={l.slug}>
                <Link to={`/learn/lesson/${l.slug}`} className="flex items-center gap-4 px-5 py-3 hover:bg-surface-2">
                  <span className="w-6 text-right text-sm font-semibold text-ink-3 tabular-nums">{l.order}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink">{l.title}</span>
                    {l.titleHi && (
                      <span className="block font-hindi text-sm text-ink-3" lang="hi">
                        {l.titleHi}
                      </span>
                    )}
                  </span>
                  {l.bestScore != null && <span className="text-xs text-ink-3 tabular-nums">best {Math.round(l.bestScore)}%</span>}
                  <Badge tone={l.status === 'completed' ? 'good' : l.status === 'started' ? 'info' : 'neutral'}>
                    {l.status === 'completed' ? 'Completed' : l.status === 'started' ? 'Started' : 'Not started'}
                  </Badge>
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  )
}
