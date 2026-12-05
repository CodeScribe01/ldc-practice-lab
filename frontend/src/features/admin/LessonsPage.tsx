import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { get, put } from '../../lib/api.ts'
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Loading, PageHeader, Select, Tabs } from '../../ui/primitives.tsx'
import { isPlainObject, LESSON_TRACKS, parseJson, pretty, qk } from './adminLib.ts'
import type { AdminLesson, LessonUpsert } from './adminTypes.ts'
import { Checkbox, ErrorAlert, TableWrap, td, TextArea, th } from './components.tsx'

const EXPECTED_KEYS: Array<[string, 'string' | 'array']> = [
  ['titleEn', 'string'],
  ['titleHi', 'string'],
  ['whatEn', 'string'],
  ['whatHi', 'string'],
  ['stepsEn', 'array'],
  ['stepsHi', 'array'],
]

const NEW_CONTENT = {
  code: '',
  track: 'word',
  titleEn: '',
  titleHi: '',
  whatEn: '',
  whatHi: '',
  ribbonEn: '',
  ribbonHi: '',
  stepsEn: [''],
  stepsHi: [''],
  tipEn: '',
  tipHi: '',
}

function prettyContent(raw: string): string {
  const p = parseJson(raw)
  return p.ok ? pretty(p.value) : raw
}

type Track = 'all' | 'typing-hi' | 'typing-en' | 'word' | 'excel'

export function LessonsPage() {
  const qc = useQueryClient()
  const [track, setTrack] = useState<Track>('all')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<{ lesson: AdminLesson | null; nonce: number } | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const list = useQuery({ queryKey: qk.lessons, queryFn: ({ signal }) => get<AdminLesson[]>('/admin/lessons', signal) })

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (list.data ?? []).filter(
      (l) => (track === 'all' || l.track === track) && (!needle || [l.slug, l.title, l.titleHi ?? '', l.skillCode ?? ''].some((s) => s.toLowerCase().includes(needle))),
    )
  }, [list.data, track, q])

  const open = (lesson: AdminLesson | null) => {
    setEditing({ lesson, nonce: Date.now() })
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Lessons" subtitle="Step-by-step lessons for the Learn section (Word, Excel and typing tracks)." actions={<Button onClick={() => open(null)}>New lesson</Button>} />

      <div ref={editorRef} className="scroll-mt-20">
        {editing && (
          <LessonEditor
            key={editing.nonce}
            lesson={editing.lesson}
            nextOrder={Math.max(0, ...(list.data ?? []).map((l) => l.order)) + 1}
            onClose={() => setEditing(null)}
            onSaved={() => {
              void qc.invalidateQueries({ queryKey: qk.lessons })
              void qc.invalidateQueries({ queryKey: qk.stats })
            }}
          />
        )}
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <Tabs<Track> value={track} onChange={setTrack} items={[{ value: 'all', label: 'All' }, ...LESSON_TRACKS.map((t) => ({ value: t.value as Track, label: t.label }))]} />
        <div className="w-full max-w-xs">
          <Field label="Filter lessons">{(id) => <Input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Slug, title or skill" />}</Field>
        </div>
      </div>

      {list.isPending ? (
        <Loading />
      ) : list.error ? (
        <ErrorAlert error={list.error} title="Lessons could not be loaded" />
      ) : rows.length === 0 ? (
        <EmptyState title="No lessons found" />
      ) : (
        <TableWrap label="Lessons">
          <thead>
            <tr>
              <th className={th}>Track</th>
              <th className={th}>#</th>
              <th className={th}>Lesson</th>
              <th className={th}>Skill</th>
              <th className={th}>Status</th>
              <th className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.slug}>
                <td className={`${td} whitespace-nowrap`}>{LESSON_TRACKS.find((t) => t.value === l.track)?.label ?? l.track}</td>
                <td className={`${td} tabular-nums`}>{l.order}</td>
                <td className={td}>
                  <p className="font-medium text-ink">{l.title}</p>
                  {l.titleHi && (
                    <p className="text-xs text-ink-2" lang="hi">
                      {l.titleHi}
                    </p>
                  )}
                  <p className="font-mono text-xs text-ink-3">{l.slug}</p>
                </td>
                <td className={`${td} font-mono text-xs`}>{l.skillCode ?? '—'}</td>
                <td className={td}>
                  <Badge tone={l.isPublished ? 'good' : 'neutral'}>{l.isPublished ? 'Published' : 'Draft'}</Badge>
                </td>
                <td className={`${td} text-right`}>
                  <Button size="sm" variant="secondary" onClick={() => open(l)}>
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </div>
  )
}

function LessonEditor({ lesson, nextOrder, onClose, onSaved }: { lesson: AdminLesson | null; nextOrder: number; onClose: () => void; onSaved: () => void }) {
  const [savedSlug, setSavedSlug] = useState<string | null>(lesson?.slug ?? null)
  const [slug, setSlug] = useState(lesson?.slug ?? '')
  const [track, setTrack] = useState(lesson?.track ?? 'word')
  const [order, setOrder] = useState(String(lesson?.order ?? nextOrder))
  const [title, setTitle] = useState(lesson?.title ?? '')
  const [titleHi, setTitleHi] = useState(lesson?.titleHi ?? '')
  const [skillCode, setSkillCode] = useState(lesson?.skillCode ?? '')
  const [isPublished, setIsPublished] = useState(lesson?.isPublished ?? false)
  const [content, setContent] = useState(() => (lesson ? prettyContent(lesson.content) : pretty(NEW_CONTENT)))

  const parsed = useMemo(() => parseJson(content), [content])
  const isObject = parsed.ok && isPlainObject(parsed.value)
  const warnings = useMemo(() => {
    if (!parsed.ok || !isPlainObject(parsed.value)) return []
    const v = parsed.value
    return EXPECTED_KEYS.filter(([k, t]) => (t === 'array' ? !Array.isArray(v[k]) || (v[k] as unknown[]).length === 0 : typeof v[k] !== 'string' || !(v[k] as string).trim())).map(
      ([k, t]) => `"${k}" ${t === 'array' ? 'should be a non-empty list of steps' : 'is missing or empty'}.`,
    )
  }, [parsed])

  const save = useMutation({
    mutationFn: (body: LessonUpsert) => put<{ slug: string }>(`/admin/lessons/${encodeURIComponent(body.slug)}`, body),
    onSuccess: (r) => {
      setSavedSlug(r.slug)
      onSaved()
    },
  })

  const orderNum = Number.parseInt(order, 10)
  // Existing slugs are kept as they are; new ones follow the usual slug rule.
  const slugOk = !!savedSlug || /^[a-z0-9-]{3,100}$/.test(slug)
  const canSave = isObject && slugOk && title.trim() !== '' && Number.isFinite(orderNum)

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">{lesson ? 'Edit lesson' : 'New lesson'}</h2>
          {savedSlug && <p className="font-mono text-sm text-ink-3">{savedSlug}</p>}
        </div>
        <Button variant="ghost" onClick={onClose}>
          Close editor
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Slug" error={slug && !slugOk ? '3–100 lowercase letters, digits or hyphens.' : null} hint={savedSlug ? 'Cannot be changed here.' : 'e.g. word-header-footer'}>
          {(id) => <Input id={id} value={slug} disabled={!!savedSlug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />}
        </Field>
        <Field label="Track">
          {(id) => (
            <Select id={id} value={track} onChange={(e) => setTrack(e.target.value)}>
              {LESSON_TRACKS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label} ({t.value})
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Order" hint="Position within the track.">
          {(id) => <Input id={id} type="number" inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value)} />}
        </Field>
        <Field label="Title (English)">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Title (Hindi, optional)">{(id) => <Input id={id} lang="hi" value={titleHi} onChange={(e) => setTitleHi(e.target.value)} />}</Field>
        <Field label="Skill code (optional)" hint="e.g. word.font.bold — links the lesson to analytics.">
          {(id) => <Input id={id} value={skillCode} onChange={(e) => setSkillCode(e.target.value)} />}
        </Field>
      </div>
      <Checkbox checked={isPublished} onChange={setIsPublished} label="Published" hint="Unpublished lessons are hidden from candidates." />

      <Field label="Content JSON" hint="Keys used by the lesson page: titleEn/Hi, whatEn/Hi, ribbonEn/Hi, stepsEn/Hi (lists), tipEn/Hi.">
        {(id) => <TextArea id={id} mono rows={18} value={content} onChange={(e) => setContent(e.target.value)} />}
      </Field>
      <div className="flex flex-wrap items-center gap-3 text-xs" aria-live="polite">
        {!parsed.ok ? (
          <span className="text-bad">Invalid JSON: {parsed.error}</span>
        ) : !isObject ? (
          <span className="text-bad">The content must be a JSON object.</span>
        ) : (
          <span className="text-good">Valid JSON object</span>
        )}
        <Button size="sm" variant="ghost" disabled={!parsed.ok} onClick={() => parsed.ok && setContent(pretty(parsed.value))}>
          Format
        </Button>
      </div>
      {warnings.length > 0 && (
        <Alert tone="warn" title="The lesson page may show gaps">
          <ul className="list-disc space-y-0.5 pl-5">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      )}

      <ErrorAlert error={save.error} title="The lesson was not saved" />
      {save.isSuccess && !save.isPending && <Alert tone="good" title={`Saved "${save.data.slug}".`} />}
      <Button
        disabled={!canSave}
        busy={save.isPending}
        onClick={() =>
          parsed.ok &&
          save.mutate({
            slug: slug.trim(),
            track,
            order: orderNum,
            title: title.trim(),
            titleHi: titleHi.trim() || null,
            skillCode: skillCode.trim() || null,
            content: parsed.value,
            isPublished,
          })
        }
      >
        {savedSlug ? 'Save changes' : 'Create lesson'}
      </Button>
    </Card>
  )
}
