import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { del, get, post } from '../../lib/api.ts'
import { fmtDateTime } from '../../lib/format.ts'
import { Alert, Badge, Button, EmptyState, Field, Input, Loading, PageHeader } from '../../ui/primitives.tsx'
import { downloadText, pretty, qk, useDebounced } from './adminLib.ts'
import type { AdminPaper, DeleteResult, FlagResult, PaperJson } from './adminTypes.ts'
import { AuthenticityBadge, Checkbox, ConfirmModal, ErrorAlert, PaperTypeBadge, Switch, TableWrap, td, th } from './components.tsx'
import { PaperJsonEditor } from './PaperJsonEditor.tsx'
import { PreviewEvaluation } from './PreviewEvaluation.tsx'

type Flag = 'publish' | 'activate'

export function PapersPage() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [generated, setGenerated] = useState(false)
  const dq = useDebounced(q.trim())
  const [editor, setEditor] = useState<{ text: string; origin: string | null; nonce: number } | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<AdminPaper | null>(null)
  const [flash, setFlash] = useState<{ tone: 'good' | 'warn'; text: string } | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)

  const list = useQuery({
    queryKey: qk.paperList(generated, dq),
    queryFn: ({ signal }) => get<AdminPaper[]>(`/admin/papers?generated=${generated}${dq ? `&q=${encodeURIComponent(dq)}` : ''}`, signal),
  })

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: qk.papers })
    void qc.invalidateQueries({ queryKey: qk.stats })
  }

  const flag = useMutation({
    mutationFn: (v: { slug: string; flag: Flag; value: boolean }) => post<FlagResult>(`/admin/papers/${encodeURIComponent(v.slug)}/${v.flag}`, { value: v.value }),
    onSuccess: invalidate,
  })

  const fetchJson = useMutation({
    mutationFn: async (v: { slug: string; purpose: 'edit' | 'export' }) => ({ ...v, json: await get<PaperJson>(`/admin/papers/${encodeURIComponent(v.slug)}`) }),
    onSuccess: ({ slug, purpose, json }) => {
      if (purpose === 'export') {
        downloadText(`${slug}.json`, pretty(json) + '\n')
      } else {
        setEditor({ text: pretty(json), origin: slug, nonce: Date.now() })
        setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
      }
    },
  })

  const remove = useMutation({
    mutationFn: (slug: string) => del<DeleteResult>(`/admin/papers/${encodeURIComponent(slug)}`),
    onSuccess: (r, slug) => {
      setToDelete(null)
      setFlash(r.deleted ? { tone: 'good', text: `Paper "${slug}" was deleted.` } : { tone: 'warn', text: r.message ?? `Paper "${slug}" was deactivated instead of deleted.` })
      if (preview === slug) setPreview(null)
      invalidate()
    },
  })

  const openEditor = () => {
    setEditor((e) => e ?? { text: '', origin: null, nonce: Date.now() })
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const openPreview = (slug: string) => {
    setPreview(slug)
    setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const rows = list.data ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Papers"
        subtitle="Import, check, publish and retire exam papers. Every paper carries a paper type and an authenticity label that candidates see."
        actions={<Button onClick={openEditor}>Import or edit JSON</Button>}
      />

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full max-w-sm">
          <Field label="Search papers" hint="Matches title or slug.">
            {(id) => <Input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. excel, 2026, model" />}
          </Field>
        </div>
        <div className="pb-6">
          <Checkbox checked={generated} onChange={setGenerated} label="Show generated papers" hint="Per-user model papers created by the generator." />
        </div>
      </div>

      {flash && (
        <Alert tone={flash.tone} title={flash.text}>
          <button type="button" className="text-xs underline" onClick={() => setFlash(null)}>
            Dismiss
          </button>
        </Alert>
      )}
      <ErrorAlert error={flag.error} title="The flag could not be changed" />
      <ErrorAlert error={fetchJson.error} title="The paper JSON could not be loaded" />

      {list.isPending ? (
        <Loading />
      ) : list.error ? (
        <ErrorAlert error={list.error} title="Papers could not be loaded" />
      ) : rows.length === 0 ? (
        <EmptyState title={dq ? 'No paper matches the search' : generated ? 'No generated papers' : 'No papers yet'}>Import a paper from JSON to get started.</EmptyState>
      ) : (
        <TableWrap label="Papers" minWidth="min-w-256">
          <thead>
            <tr>
              <th className={th}>Paper</th>
              <th className={th}>Paper type</th>
              <th className={th}>Authenticity</th>
              <th className={th}>Source</th>
              <th className={th}>Tasks / attempts</th>
              <th className={th}>Published</th>
              <th className={th}>Active</th>
              <th className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const busy = (f: Flag) => flag.isPending && flag.variables?.slug === p.slug && flag.variables.flag === f
              const loading = fetchJson.isPending && fetchJson.variables?.slug === p.slug
              return (
                <tr key={p.slug} className={p.isActive ? '' : 'opacity-70'}>
                  <td className={td}>
                    <p className="font-medium text-ink">{p.title}</p>
                    <p className="font-mono text-xs text-ink-3">{p.slug}</p>
                    <p className="text-xs text-ink-3">Updated {fmtDateTime(p.updatedAt)}</p>
                  </td>
                  <td className={td}>
                    <p className="whitespace-nowrap">Paper {p.paperNumber}</p>
                    <p className="text-xs whitespace-nowrap text-ink-3">
                      {p.kind === 'typing' ? 'Typing' : p.application === 'word' ? 'Word' : p.application === 'excel' ? 'Excel' : p.kind} · {p.language === 'hi' ? 'Hindi' : 'English'}
                      {p.year ? ` · ${p.year}` : ''}
                    </p>
                    <div className="mt-1">
                      <PaperTypeBadge value={p.paperType} />
                    </div>
                  </td>
                  <td className={td}>
                    <div className="flex flex-col items-start gap-1">
                      <AuthenticityBadge value={p.authenticity} />
                      {p.isGenerated && <Badge tone="neutral">Generated</Badge>}
                    </div>
                  </td>
                  <td className={td}>{p.source ? <span className="font-mono text-xs">{p.source}</span> : <span className="text-ink-3">—</span>}</td>
                  <td className={td}>
                    <span className="tabular-nums">
                      {p.kind === 'typing' ? '—' : p.tasks} / {p.attempts}
                    </span>
                  </td>
                  <td className={td}>
                    <Switch checked={p.isPublished} busy={busy('publish')} label={`Published: ${p.slug}`} onChange={(v) => flag.mutate({ slug: p.slug, flag: 'publish', value: v })} />
                  </td>
                  <td className={td}>
                    <Switch checked={p.isActive} busy={busy('activate')} label={`Active: ${p.slug}`} onChange={(v) => flag.mutate({ slug: p.slug, flag: 'activate', value: v })} />
                  </td>
                  <td className={td}>
                    <div className="ml-auto grid w-max grid-cols-2 gap-1">
                      <Button size="sm" variant="secondary" busy={loading && fetchJson.variables?.purpose === 'edit'} onClick={() => fetchJson.mutate({ slug: p.slug, purpose: 'edit' })}>
                        Edit JSON
                      </Button>
                      <Button size="sm" variant="ghost" busy={loading && fetchJson.variables?.purpose === 'export'} onClick={() => fetchJson.mutate({ slug: p.slug, purpose: 'export' })}>
                        Export
                      </Button>
                      {p.kind === 'efficiency' && (
                        <Button size="sm" variant="ghost" aria-label="Preview evaluation" title="Preview evaluation" onClick={() => openPreview(p.slug)}>
                          Preview
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-bad"
                        onClick={() => {
                          remove.reset()
                          setToDelete(p)
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </TableWrap>
      )}
      {rows.length >= 500 && <p className="text-xs text-ink-3">Showing the first 500 papers; refine the search to see others.</p>}

      <div ref={editorRef} className="scroll-mt-20">
        {editor && (
          <PaperJsonEditor
            key={editor.nonce}
            initialText={editor.text}
            origin={editor.origin}
            onClose={() => setEditor(null)}
            onSaved={() => {
              invalidate()
            }}
          />
        )}
      </div>

      <div ref={previewRef} className="scroll-mt-20">
        {preview && <PreviewEvaluation key={preview} slug={preview} onClose={() => setPreview(null)} />}
      </div>

      <ConfirmModal
        open={toDelete !== null}
        title="Delete paper?"
        confirmLabel="Delete paper"
        danger
        busy={remove.isPending}
        error={remove.error}
        onClose={() => setToDelete(null)}
        onConfirm={() => toDelete && remove.mutate(toDelete.slug)}
      >
        <p>
          <span className="font-medium text-ink">{toDelete?.title}</span> <span className="font-mono text-xs">({toDelete?.slug})</span>
        </p>
        <p>
          {toDelete && toDelete.attempts > 0
            ? `Candidates have ${toDelete.attempts} attempt(s) on this paper, so the server will deactivate and unpublish it instead of deleting it — their results stay readable.`
            : 'The paper and its tasks are removed permanently. If any attempt exists the server deactivates and unpublishes it instead.'}
        </p>
        <p>Export the JSON first if you may need it again.</p>
      </ConfirmModal>
    </div>
  )
}
