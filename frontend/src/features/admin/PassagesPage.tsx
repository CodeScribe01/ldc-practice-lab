import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { get } from '../../lib/api.ts'
import { Badge, Button, EmptyState, Field, Input, Loading, PageHeader, Tabs } from '../../ui/primitives.tsx'
import { qk } from './adminLib.ts'
import type { AdminPassage, AdminSource } from './adminTypes.ts'
import { AuthenticityBadge, ErrorAlert, TableWrap, td, th } from './components.tsx'
import { PassageEditor } from './PassageEditor.tsx'

type Lang = 'all' | 'hi' | 'en'

export function PassagesPage() {
  const qc = useQueryClient()
  const [lang, setLang] = useState<Lang>('all')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<{ passage: AdminPassage | null; nonce: number } | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)

  const list = useQuery({
    queryKey: [...qk.passages, lang],
    queryFn: ({ signal }) => get<AdminPassage[]>(`/admin/passages${lang === 'all' ? '' : `?language=${lang}`}`, signal),
  })
  const sources = useQuery({ queryKey: qk.sources, queryFn: ({ signal }) => get<AdminSource[]>('/admin/sources', signal) })

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const all = list.data ?? []
    return needle ? all.filter((p) => [p.slug, p.title, p.topic ?? '', p.unicodeText ?? ''].some((s) => s.toLowerCase().includes(needle))) : all
  }, [list.data, q])

  const open = (passage: AdminPassage | null) => {
    setEditing({ passage, nonce: Date.now() })
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Typing passages"
        subtitle="Passages for typing practice. Hindi passages are stored as DevLys 010 keystrokes — the exact keys a candidate presses — converted here from Unicode Devanagari."
        actions={<Button onClick={() => open(null)}>New passage</Button>}
      />

      <div ref={editorRef} className="scroll-mt-20">
        {editing && (
          <PassageEditor
            key={editing.nonce}
            passage={editing.passage}
            sources={sources.data ?? []}
            onClose={() => setEditing(null)}
            onSaved={() => {
              void qc.invalidateQueries({ queryKey: qk.passages })
              void qc.invalidateQueries({ queryKey: qk.stats })
            }}
          />
        )}
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <Tabs<Lang>
          value={lang}
          onChange={setLang}
          items={[
            { value: 'all', label: 'All' },
            { value: 'hi', label: 'Hindi' },
            { value: 'en', label: 'English' },
          ]}
        />
        <div className="w-full max-w-xs">
          <Field label="Filter passages">{(id) => <Input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Slug, title or topic" />}</Field>
        </div>
      </div>

      {list.isPending ? (
        <Loading />
      ) : list.error ? (
        <ErrorAlert error={list.error} title="Passages could not be loaded" />
      ) : rows.length === 0 ? (
        <EmptyState title="No passages found" />
      ) : (
        <TableWrap label="Passages">
          <thead>
            <tr>
              <th className={th}>Passage</th>
              <th className={th}>Language</th>
              <th className={th}>Difficulty</th>
              <th className={th}>Words</th>
              <th className={th}>Authenticity</th>
              <th className={th}>Status</th>
              <th className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.slug} className={p.isActive ? '' : 'opacity-70'}>
                <td className={td}>
                  <p className="font-medium text-ink" lang={p.language}>
                    {p.title}
                  </p>
                  <p className="font-mono text-xs text-ink-3">{p.slug}</p>
                  {p.topic && <p className="text-xs text-ink-3">{p.topic}</p>}
                </td>
                <td className={td}>{p.language === 'hi' ? 'Hindi' : 'English'}</td>
                <td className={td}>{p.difficulty}</td>
                <td className={`${td} tabular-nums`}>{p.wordCount}</td>
                <td className={td}>
                  <AuthenticityBadge value={p.authenticity} />
                </td>
                <td className={td}>
                  <Badge tone={p.isActive ? 'good' : 'neutral'}>{p.isActive ? 'Active' : 'Inactive'}</Badge>
                </td>
                <td className={`${td} text-right`}>
                  <Button size="sm" variant="secondary" onClick={() => open(p)}>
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
