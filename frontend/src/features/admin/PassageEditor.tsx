import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { devlysToUnicode, unicodeToDevlys } from '../../engines/devlys/index.ts'
import { put } from '../../lib/api.ts'
import { Alert, Badge, Button, Card, Field, Input, Select } from '../../ui/primitives.tsx'
import { AUTHENTICITY, authenticityInfo, codepoint, countWords, DIFFICULTIES, needsSource, PRACTICE_AUTHENTICITY, sourceKindLabel } from './adminLib.ts'
import type { AdminPassage, AdminSource, PassageUpsert } from './adminTypes.ts'
import { Checkbox, ErrorAlert, TextArea } from './components.tsx'

const SLUG_RE = /^[a-z0-9-]{3,80}$/
const normalize = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()
/** Same normalisation the server applies before storing. */
const stored = (s: string) => s.replace(/\r\n/g, '\n').trim()

function firstDifference(a: string, b: string): number {
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i
  return a.length === b.length ? -1 : n
}

const snippet = (s: string, at: number) => (at > 20 ? '…' : '') + s.slice(Math.max(0, at - 20), at + 25) + (at + 25 < s.length ? '…' : '')

export function PassageEditor({ passage, sources, onClose, onSaved }: { passage: AdminPassage | null; sources: AdminSource[]; onClose: () => void; onSaved: () => void }) {
  const [savedSlug, setSavedSlug] = useState<string | null>(passage?.slug ?? null)
  const [slug, setSlug] = useState(passage?.slug ?? '')
  const [language, setLanguage] = useState<'hi' | 'en'>(passage?.language ?? 'hi')
  const [title, setTitle] = useState(passage?.title ?? '')
  const [difficulty, setDifficulty] = useState(passage?.difficulty ?? 'intermediate')
  const [topic, setTopic] = useState(passage?.topic ?? '')
  const [authenticity, setAuthenticity] = useState(authenticityInfo(passage?.authenticity ?? PRACTICE_AUTHENTICITY).value)
  const [sourceKey, setSourceKey] = useState(passage?.sourceKey ?? '')
  const [isActive, setIsActive] = useState(passage?.isActive ?? true)
  const [englishText, setEnglishText] = useState(passage?.language === 'en' ? passage.text : '')
  const derivedUnicode = passage?.language === 'hi' && !passage.unicodeText
  const [unicode, setUnicode] = useState(passage?.language === 'hi' ? (passage.unicodeText ?? devlysToUnicode(passage.text)) : '')

  const conv = useMemo(() => (language === 'hi' ? unicodeToDevlys(unicode) : null), [language, unicode])
  const roundTrip = useMemo(() => (conv ? devlysToUnicode(conv.text) : ''), [conv])
  const rtA = normalize(unicode)
  const rtB = normalize(roundTrip)
  const rtDiff = conv ? firstDifference(rtA, rtB) : -1

  const text = language === 'hi' ? (conv?.text ?? '') : englishText
  const words = countWords(text)
  const problems = conv?.problems ?? []
  const nonAscii = language === 'hi' && /[^\x20-\x7E\s]/.test(text)
  const replacesStored = passage?.language === 'hi' && language === 'hi' && stored(text) !== stored(passage.text)
  const slugError = slug && !SLUG_RE.test(slug) ? '3–80 lowercase letters, digits or hyphens.' : null

  const save = useMutation({
    mutationFn: (body: PassageUpsert) => put<{ slug: string; wordCount: number }>(`/admin/passages/${encodeURIComponent(body.slug)}`, body),
    onSuccess: (r) => {
      setSavedSlug(r.slug)
      onSaved()
    },
  })

  const blocked = problems.length > 0 || nonAscii || !text.trim()
  const submit = () =>
    save.mutate({
      slug: slug.trim(),
      language,
      title: title.trim(),
      difficulty: difficulty || null,
      topic: topic.trim() || null,
      text,
      unicodeText: language === 'hi' ? unicode.trim() : null,
      authenticity,
      sourceKey: sourceKey || null,
      isActive,
    })

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">{passage ? 'Edit passage' : 'New passage'}</h2>
          {savedSlug && <p className="font-mono text-sm text-ink-3">{savedSlug}</p>}
        </div>
        <Button variant="ghost" onClick={onClose}>
          Close editor
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Slug" error={slugError} hint={savedSlug ? 'The slug identifies the passage and cannot be changed here.' : 'e.g. hi-int-04'}>
          {(id) => <Input id={id} value={slug} disabled={!!savedSlug} onChange={(e) => setSlug(e.target.value.toLowerCase())} required />}
        </Field>
        <Field label="Language">
          {(id) => (
            <Select id={id} value={language} disabled={!!passage} onChange={(e) => setLanguage(e.target.value as 'hi' | 'en')}>
              <option value="hi">Hindi (DevLys 010)</option>
              <option value="en">English</option>
            </Select>
          )}
        </Field>
        <Field label="Title">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} lang={language} required />}</Field>
        <Field label="Difficulty">
          {(id) => (
            <Select id={id} value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              {[...new Set([...DIFFICULTIES, difficulty])].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Topic (optional)">{(id) => <Input id={id} value={topic} onChange={(e) => setTopic(e.target.value)} />}</Field>
        <div className="flex items-end pb-2">
          <Checkbox checked={isActive} onChange={setIsActive} label="Active" hint="Inactive passages are hidden from candidates." />
        </div>
        <Field label="Authenticity" hint={needsSource(authenticity) ? 'Official or transcribed passages must cite a source.' : undefined}>
          {(id) => (
            <Select id={id} value={authenticity} onChange={(e) => setAuthenticity(e.target.value)}>
              {AUTHENTICITY.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label={needsSource(authenticity) ? 'Source (required)' : 'Source (optional)'}
          hint={passage ? 'Saving with no source clears the link.' : undefined}
        >
          {(id) => (
            <Select id={id} value={sourceKey} onChange={(e) => setSourceKey(e.target.value)}>
              <option value="">No source</option>
              {sources.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.key} — {sourceKindLabel(s.kind)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      {language === 'en' ? (
        <Field label="Passage text" hint={`${words} words (counted as the server counts them: whitespace-separated).`}>
          {(id) => <TextArea id={id} rows={10} value={englishText} onChange={(e) => setEnglishText(e.target.value)} lang="en" spellCheck />}
        </Field>
      ) : (
        <div className="space-y-4">
          {derivedUnicode && (
            <Alert tone="info" title="No Unicode text was stored for this passage">
              The Unicode field below was decoded from the stored keystrokes. Check it before saving.
            </Alert>
          )}
          <Field label="Hindi text (Unicode Devanagari)" hint="Type or paste Unicode Hindi. It is converted to DevLys 010 keystrokes as you type.">
            {(id) => <TextArea id={id} rows={8} value={unicode} onChange={(e) => setUnicode(e.target.value)} lang="hi" className="font-hindi text-base" />}
          </Field>

          <div className="grid gap-4 lg:grid-cols-2">
            <Field label="DevLys 010 keystrokes (stored; what the candidate types)" hint={`${words} words · ${text.length} characters`}>
              {(id) => <TextArea id={id} readOnly rows={8} mono value={text} />}
            </Field>
            <Field label="Round trip: keystrokes decoded back to Unicode" hint="Should read exactly like the Hindi text above.">
              {(id) => <TextArea id={id} readOnly rows={8} value={roundTrip} lang="hi" className="font-hindi text-base" />}
            </Field>
          </div>

          {text && (
            <div className="rounded-lg border border-line bg-surface-2 p-3">
              <p className="mb-1 text-xs font-medium text-ink-3">Rendered in the DevLys 010 font (only if the font is available on this device)</p>
              <p className="font-devlys text-xl leading-relaxed text-ink">{text.slice(0, 600)}</p>
            </div>
          )}

          {problems.length > 0 && (
            <Alert tone="bad" title={`${problems.length} character(s) cannot be typed with DevLys 010 keys — saving is blocked`}>
              <p>Replace or remove these characters in the Unicode text (for example use ं instead of ँ, or rephrase).</p>
              <ul className="mt-1 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5">
                {problems.map((p, i) => (
                  <li key={i}>
                    <span className="font-hindi text-base text-ink" lang="hi">
                      {p.char}
                    </span>{' '}
                    <span className="font-mono text-xs">{codepoint(p.char)}</span> at position {p.index}: {p.message}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          {nonAscii && problems.length === 0 && <Alert tone="bad" title="The converted text still contains non-ASCII characters — saving is blocked." />}
          {conv && conv.approximations.length > 0 && (
            <Alert tone="warn" title={`${conv.approximations.length} approximation(s)`}>
              <p>These clusters are typed with a halant or rakar key where DevLys 010 has an Alt-only ligature. They are typeable but look slightly different.</p>
              <p className="mt-1 font-hindi text-base text-ink" lang="hi">
                {[...new Set(conv.approximations)].join(' · ')}
              </p>
            </Alert>
          )}
          {unicode.trim() &&
            (rtDiff === -1 ? (
              <Badge tone="good">Round trip matches the Unicode text</Badge>
            ) : (
              <Alert tone="warn" title={`Round trip differs from the Unicode text at character ${rtDiff + 1}`}>
                <p className="font-hindi text-base" lang="hi">
                  Input: {snippet(rtA, rtDiff)}
                </p>
                <p className="font-hindi text-base" lang="hi">
                  Decoded: {snippet(rtB, rtDiff)}
                </p>
                <p className="mt-1">Often harmless (equivalent spellings), but check that the keystrokes produce the intended text.</p>
              </Alert>
            ))}
          {replacesStored && <Alert tone="info" title="Saving replaces the stored keystrokes with this conversion." />}
        </div>
      )}

      <ErrorAlert error={save.error} title="The passage was not saved" />
      {save.isSuccess && !save.isPending && <Alert tone="good" title={`Saved "${save.data.slug}" — ${save.data.wordCount} words.`} />}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={submit} busy={save.isPending} disabled={blocked}>
          {savedSlug ? 'Save changes' : 'Create passage'}
        </Button>
        {blocked && <span className="text-xs text-ink-3">{!text.trim() ? 'Enter the passage text.' : 'Resolve the characters listed above first.'}</span>}
      </div>
    </Card>
  )
}
