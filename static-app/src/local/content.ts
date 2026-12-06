/**
 * The bundled content (static-app/content/, exported from the full application by scripts/export-content.mjs):
 * papers with their tasks and templates, typing passages, the active exam cycle, skills and sources.
 * This module is loaded on first use, so the JSON stays out of the initial page load.
 */
import type { ExamCycleResponse, PassageDto, Skill } from '../lib/types.ts'
import type { EfficiencyTaskSpec } from '../engines/efficiency/index.ts'
import { tokenize } from '../engines/typing/index.ts'

export interface PaperJson {
  slug: string
  title: string
  examCycle: string | null
  year: number | null
  setCode: string | null
  shift: string | null
  examDate: string | null
  paperNumber: number
  language: 'hi' | 'en'
  kind: 'typing' | 'efficiency'
  application: 'none' | 'word' | 'excel'
  difficulty: string | null
  paperType: 'PreviousYear' | 'OfficialSample' | 'Model' | 'Practice'
  authenticity: 'OfficialOriginal' | 'VerifiedTranscription' | 'ModelPaper' | 'PracticeExercise'
  authenticityNotes: string | null
  durationSeconds: number
  maxMarks: number
  qualifyingMarks: number
  source: string | null
  published?: boolean
  active?: boolean
  passage?: { slug: string; title: string; difficulty: string | null; topic: string | null; text: string; unicodeText: string | null }
  document?: unknown
  spreadsheet?: unknown
  tasks?: Array<EfficiencyTaskSpec & { instructionEn?: string | null }>
}

export interface SourceRef {
  key: string
  title: string
  url: string | null
  publisher: string | null
  kind: string
  notes: string | null
}

export interface Paper {
  json: PaperJson
  isGenerated: boolean
  /** Passage words (typing papers). */
  wordCount: number | null
  source: SourceRef | null
}

export interface Content {
  papers: Paper[]
  paper(slug: string): Paper | undefined
  passages: PassageDto[]
  passage(slug: string): PassageDto | undefined
  cycle: ExamCycleResponse
  skills: Skill[]
  sources: SourceRef[]
}

const paperFiles = import.meta.glob<PaperJson>('../../content/papers/*.json', { eager: true, import: 'default' })
const modelFiles = import.meta.glob<PaperJson>('../../content/model-papers/*.json', { eager: true, import: 'default' })
import passagesJson from '../../content/passages.json'
import cycleJson from '../../content/exam-cycle.json'
import skillsJson from '../../content/skills.json'
import sourcesJson from '../../content/sources.json'

function build(): Content {
  const sources = sourcesJson as unknown as SourceRef[]
  const sourceByKey = new Map(sources.map((s) => [s.key, s]))
  const toPaper = (json: PaperJson, isGenerated: boolean): Paper => ({
    json,
    isGenerated,
    wordCount: json.passage ? tokenize(json.passage.text).length : null,
    source: json.source ? (sourceByKey.get(json.source) ?? null) : null,
  })
  const papers = [
    ...Object.values(paperFiles).map((p) => toPaper(p, false)),
    ...Object.values(modelFiles).map((p) => toPaper(p, true)),
    // A generated model paper is unpublished in the full application (only the candidate it was generated for sees
    // it); here every bundled model paper belongs to the one local candidate.
  ].filter((p) => p.json.active !== false && (p.isGenerated || p.json.published !== false))
  const bySlug = new Map(papers.map((p) => [p.json.slug, p]))

  const passages = passagesJson as unknown as PassageDto[]
  const passageBySlug = new Map(passages.map((p) => [p.slug, p]))

  // There are no user accounts here, so the per-paper confirmation cannot ask for a password (the full application
  // re-checks the candidate's password, as the RSSB software does). Everything else is the cycle's configuration.
  const cycle = structuredClone(cycleJson) as unknown as ExamCycleResponse
  cycle.config.rules.workflow.requirePassword = false

  return {
    papers,
    paper: (slug) => bySlug.get(slug),
    passages,
    passage: (slug) => passageBySlug.get(slug),
    cycle,
    skills: (skillsJson as unknown as Array<Skill & { id?: number }>).map(({ code, application, name, nameHi }) => ({ code, application, name, nameHi })),
    sources,
  }
}

export const content: Content = build()

/** The passage a typing paper is typed from, as the API returns it. */
export function paperPassage(p: Paper): PassageDto {
  const pp = p.json.passage
  if (!pp) throw new Error(`Paper ${p.json.slug} has no passage.`)
  return (
    content.passage(pp.slug) ?? {
      slug: pp.slug,
      language: p.json.language,
      title: pp.title,
      difficulty: pp.difficulty ?? 'standard',
      topic: pp.topic,
      text: pp.text,
      unicodeText: pp.unicodeText,
      wordCount: tokenize(pp.text).length,
      authenticity: p.json.authenticity,
    }
  )
}

export const paperSpec = (number: number) => {
  const spec = content.cycle.config.papers.find((p) => p.number === number)
  if (!spec) throw new Error(`Paper ${number} is not configured.`)
  return spec
}
