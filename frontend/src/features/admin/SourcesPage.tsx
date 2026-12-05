import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { del, get, put } from '../../lib/api.ts'
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Loading, PageHeader, Select } from '../../ui/primitives.tsx'
import { qk, SOURCE_KINDS, sourceKindLabel } from './adminLib.ts'
import type { AdminSource, SourceUpsert } from './adminTypes.ts'
import { ConfirmModal, ErrorAlert, TableWrap, td, TextArea, th } from './components.tsx'

const KEY_RE = /^[a-z0-9-]{3,60}$/

export function SourcesPage() {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: qk.sources, queryFn: ({ signal }) => get<AdminSource[]>('/admin/sources', signal) })
  const [editing, setEditing] = useState<{ source: AdminSource | null; nonce: number } | null>(null)
  const [toDelete, setToDelete] = useState<AdminSource | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)

  const remove = useMutation({
    mutationFn: (key: string) => del<{ deleted: boolean }>(`/admin/sources/${encodeURIComponent(key)}`),
    onSuccess: (_r, key) => {
      setToDelete(null)
      setFlash(`Source "${key}" was deleted.`)
      if (editing?.source?.key === key) setEditing(null)
      void qc.invalidateQueries({ queryKey: qk.sources })
    },
  })

  const open = (source: AdminSource | null) => {
    setFlash(null)
    setEditing({ source, nonce: Date.now() })
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sources"
        subtitle="References cited by papers and passages: official notices and papers, official samples, independent transcriptions and original content."
        actions={<Button onClick={() => open(null)}>New source</Button>}
      />

      <div ref={editorRef} className="scroll-mt-20">
        {editing && (
          <SourceEditor key={editing.nonce} source={editing.source} onClose={() => setEditing(null)} onSaved={() => void qc.invalidateQueries({ queryKey: qk.sources })} />
        )}
      </div>

      {flash && <Alert tone="good" title={flash} />}

      {list.isPending ? (
        <Loading />
      ) : list.error ? (
        <ErrorAlert error={list.error} title="Sources could not be loaded" />
      ) : list.data.length === 0 ? (
        <EmptyState title="No sources yet" />
      ) : (
        <TableWrap label="Sources">
          <thead>
            <tr>
              <th className={th}>Source</th>
              <th className={th}>Kind</th>
              <th className={th}>Publisher</th>
              <th className={th}>Cited by</th>
              <th className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((s) => (
              <tr key={s.key}>
                <td className={td}>
                  <p className="font-medium text-ink">
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noreferrer noopener" className="text-brand underline-offset-2 hover:underline">
                        {s.title}
                      </a>
                    ) : (
                      s.title
                    )}
                  </p>
                  <p className="font-mono text-xs text-ink-3">{s.key}</p>
                  {s.notes && <p className="mt-1 max-w-xl text-xs text-ink-2">{s.notes}</p>}
                </td>
                <td className={td}>
                  <Badge tone={s.kind.startsWith('Official') ? 'info' : 'neutral'}>{sourceKindLabel(s.kind)}</Badge>
                </td>
                <td className={`${td} text-ink-2`}>{s.publisher ?? '—'}</td>
                <td className={`${td} tabular-nums`}>{s.papers + (s.passages ?? 0)}</td>
                <td className={td}>
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="secondary" onClick={() => open(s)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-bad"
                      onClick={() => {
                        remove.reset()
                        setToDelete(s)
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}

      <ConfirmModal
        open={toDelete !== null}
        title="Delete source?"
        confirmLabel="Delete source"
        danger
        busy={remove.isPending}
        error={remove.error}
        onClose={() => setToDelete(null)}
        onConfirm={() => toDelete && remove.mutate(toDelete.key)}
      >
        <p>
          <span className="font-medium text-ink">{toDelete?.title}</span> <span className="font-mono text-xs">({toDelete?.key})</span>
        </p>
        <p>A source that papers or passages cite cannot be deleted; the server refuses and explains why.</p>
        {toDelete && toDelete.papers + (toDelete.passages ?? 0) > 0 && <p className="text-warn">{toDelete.papers} paper(s) and {toDelete.passages ?? 0} passage(s) cite this source.</p>}
      </ConfirmModal>
    </div>
  )
}

function SourceEditor({ source, onClose, onSaved }: { source: AdminSource | null; onClose: () => void; onSaved: () => void }) {
  const [savedKey, setSavedKey] = useState<string | null>(source?.key ?? null)
  const [key, setKey] = useState(source?.key ?? '')
  const [title, setTitle] = useState(source?.title ?? '')
  const [url, setUrl] = useState(source?.url ?? '')
  const [publisher, setPublisher] = useState(source?.publisher ?? '')
  const [kind, setKind] = useState(source?.kind ?? 'Other')
  const [notes, setNotes] = useState(source?.notes ?? '')

  const save = useMutation({
    mutationFn: (body: SourceUpsert) => put<{ key: string }>(`/admin/sources/${encodeURIComponent(body.key)}`, body),
    onSuccess: (r) => {
      setSavedKey(r.key)
      onSaved()
    },
  })

  const keyError = key && !KEY_RE.test(key) ? '3–60 lowercase letters, digits or hyphens.' : null

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">{source ? 'Edit source' : 'New source'}</h2>
        <Button variant="ghost" onClick={onClose}>
          Close editor
        </Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Key" error={keyError} hint={savedKey ? 'Papers cite the source by this key; it cannot be changed here.' : 'e.g. rssb-2027-p2-notice'}>
          {(id) => <Input id={id} value={key} disabled={!!savedKey} onChange={(e) => setKey(e.target.value.toLowerCase())} />}
        </Field>
        <Field label="Kind" hint="Official kinds are for documents issued by the board itself.">
          {(id) => (
            <Select id={id} value={kind} onChange={(e) => setKind(e.target.value)}>
              {SOURCE_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="md:col-span-2">
          <Field label="Title">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        </div>
        <Field label="URL (optional)" hint="http(s) address of the document.">
          {(id) => <Input id={id} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />}
        </Field>
        <Field label="Publisher (optional)">{(id) => <Input id={id} value={publisher} onChange={(e) => setPublisher(e.target.value)} />}</Field>
        <div className="md:col-span-2">
          <Field label="Notes (optional)" hint="What the document contains and how it is used here.">
            {(id) => <TextArea id={id} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
        </div>
      </div>
      <ErrorAlert error={save.error} title="The source was not saved" />
      {save.isSuccess && !save.isPending && <Alert tone="good" title={`Saved "${save.data.key}".`} />}
      <Button
        busy={save.isPending}
        disabled={!key || !title.trim()}
        onClick={() =>
          save.mutate({ key: key.trim(), title: title.trim(), url: url.trim() || null, publisher: publisher.trim() || null, kind, notes: notes.trim() || null })
        }
      >
        {savedKey ? 'Save changes' : 'Create source'}
      </Button>
    </Card>
  )
}
