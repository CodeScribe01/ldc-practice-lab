import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { get } from '../../lib/api.ts'
import type { LessonListItem } from '../../lib/types.ts'
import { Card, Loading, PageHeader } from '../../ui/primitives.tsx'

export const tracks = [
  { id: 'typing-hi', title: 'Hindi typing (DevLys 010)', titleHi: 'हिंदी टाइपिंग', text: 'Remington-style layout, matras, half letters, conjuncts and reph.', drills: '/typing/hi/drills' },
  { id: 'typing-en', title: 'English typing', titleHi: 'अंग्रेज़ी टाइपिंग', text: 'Posture, rows of keys, capitals, punctuation and accuracy.', drills: '/typing/en/drills' },
  { id: 'word', title: 'MS Word 2013', titleHi: 'एमएस वर्ड 2013', text: 'Every operation in the efficiency syllabus: font, paragraph, page, header/footer, tables, replace.' },
  { id: 'excel', title: 'MS Excel 2013', titleHi: 'एमएस एक्सेल 2013', text: 'Cell formatting, formulas and functions, fill handle, page setup and sheet options.' },
] as const

export function useLessons() {
  return useQuery({ queryKey: ['lessons'], queryFn: ({ signal }) => get<LessonListItem[]>('/lessons', signal) })
}

export default function LearnHome() {
  const lessons = useLessons()
  return (
    <div className="space-y-6">
      <PageHeader title="Learning centre" subtitle="Step-by-step lessons in English and Hindi, each with a short exercise marked like the examination." />
      {lessons.isLoading ? (
        <Loading />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {tracks.map((t) => {
            const list = (lessons.data ?? []).filter((l) => l.track === t.id)
            const done = list.filter((l) => l.status === 'completed').length
            return (
              <Card key={t.id} className="flex flex-col">
                <h2 className="text-lg font-semibold text-ink">{t.title}</h2>
                <p className="font-hindi text-sm text-ink-3" lang="hi">
                  {t.titleHi}
                </p>
                <p className="mt-2 flex-1 text-sm text-ink-2">{t.text}</p>
                <div className="mt-4" aria-label={`${done} of ${list.length} lessons completed`}>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-brand" style={{ width: list.length ? `${(done / list.length) * 100}%` : 0 }} />
                  </div>
                  <p className="mt-1 text-xs text-ink-3">
                    {done} of {list.length} lessons completed
                  </p>
                </div>
                <div className="mt-4 flex gap-3 text-sm">
                  <Link to={`/learn/${t.id}`} className="font-medium text-brand hover:underline">
                    Open lessons →
                  </Link>
                  {'drills' in t && (
                    <Link to={t.drills} className="text-ink-2 hover:underline">
                      Typing drills
                    </Link>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
