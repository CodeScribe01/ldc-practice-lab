import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { get, post } from '../../lib/api.ts'
import { useMe } from '../../lib/auth.tsx'
import { fmtDateTime } from '../../lib/format.ts'
import { Alert, Badge, Button, EmptyState, Field, Input, Loading, PageHeader } from '../../ui/primitives.tsx'
import { qk, useDebounced } from './adminLib.ts'
import type { AdminUser, UsersPage as UsersPageData } from './adminTypes.ts'
import { ConfirmModal, ErrorAlert, TableWrap, td, th } from './components.tsx'

const PAGE_SIZE = 50

type Action = { kind: 'role'; user: AdminUser; administrator: boolean } | { kind: 'reset'; user: AdminUser }

export function UsersPage() {
  const qc = useQueryClient()
  const { data: me } = useMe()
  const myId = me?.authenticated ? me.id : null
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q.trim())
  const [action, setAction] = useState<Action | null>(null)
  const [flash, setFlash] = useState<string | null>(null)

  const users = useQuery({
    queryKey: qk.userPage(dq, page),
    queryFn: ({ signal }) => get<UsersPageData>(`/admin/users?page=${page}${dq ? `&q=${encodeURIComponent(dq)}` : ''}`, signal),
    placeholderData: keepPreviousData,
  })

  const run = useMutation({
    mutationFn: async (a: Action) => {
      if (a.kind === 'role') await post(`/admin/users/${a.user.id}/roles`, { administrator: a.administrator })
      else await post(`/admin/users/${a.user.id}/reset-link`)
      return a
    },
    onSuccess: (a) => {
      setAction(null)
      setFlash(
        a.kind === 'reset'
          ? `A password-reset link was emailed to ${a.user.email}.`
          : a.administrator
            ? `${a.user.displayName || a.user.email} is now an administrator.`
            : `${a.user.displayName || a.user.email} is no longer an administrator.`,
      )
      void qc.invalidateQueries({ queryKey: qk.users })
    },
  })

  const data = users.data
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1

  const ask = (a: Action) => {
    run.reset()
    setFlash(null)
    setAction(a)
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Users" subtitle="Accounts, administrator role and password-reset links. Administrators never see or set a candidate’s password." />

      <div className="w-full max-w-sm">
        <Field label="Search users" hint="Matches email or display name.">
          {(id) => (
            <Input
              id={id}
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setPage(1)
              }}
              placeholder="name or email"
            />
          )}
        </Field>
      </div>

      {flash && <Alert tone="good" title={flash} />}

      {users.isPending ? (
        <Loading />
      ) : users.error ? (
        <ErrorAlert error={users.error} title="Users could not be loaded" />
      ) : !data || data.users.length === 0 ? (
        <EmptyState title="No users found" />
      ) : (
        <>
          <TableWrap label="Users" minWidth="min-w-200">
            <thead>
              <tr>
                <th className={th}>User</th>
                <th className={th}>Joined</th>
                <th className={th}>Last sign-in</th>
                <th className={th}>Attempts</th>
                <th className={th}>Status</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td className={td}>
                    <p className="font-medium text-ink">
                      {u.displayName || '—'} {u.id === myId && <span className="text-xs font-normal text-ink-3">(you)</span>}
                    </p>
                    <p className="text-xs break-all text-ink-2">{u.email}</p>
                  </td>
                  <td className={`${td} whitespace-nowrap text-ink-2`}>{fmtDateTime(u.createdAt)}</td>
                  <td className={`${td} whitespace-nowrap text-ink-2`}>{fmtDateTime(u.lastLoginAt)}</td>
                  <td className={`${td} tabular-nums`}>{u.attempts}</td>
                  <td className={td}>
                    <div className="flex flex-col items-start gap-1">
                      {u.isAdmin ? <Badge tone="brand">Administrator</Badge> : <Badge>Candidate</Badge>}
                      {u.lockedOut && <Badge tone="bad">Locked out</Badge>}
                    </div>
                  </td>
                  <td className={td}>
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button size="sm" variant="secondary" onClick={() => ask({ kind: 'role', user: u, administrator: !u.isAdmin })}>
                        {u.isAdmin ? 'Remove administrator' : 'Make administrator'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => ask({ kind: 'reset', user: u })}>
                        Send reset link
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-2">
            <span>
              {data.total} user(s) · page {data.page} of {pages}
              {users.isFetching && ' · updating…'}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </nav>
        </>
      )}

      <ConfirmModal
        open={action !== null}
        title={action?.kind === 'reset' ? 'Send a password-reset link?' : action?.administrator ? 'Grant the administrator role?' : 'Remove the administrator role?'}
        confirmLabel={action?.kind === 'reset' ? 'Send link' : action?.administrator ? 'Make administrator' : 'Remove role'}
        danger={action?.kind === 'role' && !action.administrator}
        busy={run.isPending}
        error={run.error}
        onClose={() => setAction(null)}
        onConfirm={() => action && run.mutate(action)}
      >
        <p>
          <span className="font-medium text-ink">{action?.user.displayName}</span> <span className="break-all">({action?.user.email})</span>
        </p>
        {action?.kind === 'reset' ? (
          <p>The user receives an email with a link to choose a new password. Their current password keeps working until they do.</p>
        ) : action?.administrator ? (
          <p>Administrators can change papers, passages, exam rules and other users’ roles.</p>
        ) : (
          <p>The user keeps their account and results but loses access to the administration pages.</p>
        )}
      </ConfirmModal>
    </div>
  )
}
