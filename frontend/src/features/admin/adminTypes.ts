/**
 * Response shapes of the administrator API (backend/src/LdcApp.Api/Endpoints/AdminEndpoints.cs, group /api/admin).
 * The API omits null properties, so nullable fields are optional here.
 */

export interface AdminStats {
  users: number
  papers: number
  generatedPapers: number
  passages: number
  lessons: number
  typingAttempts: number
  efficiencyAttempts: number
  examAttempts: number
  byAuthenticity: Array<{ authenticity: string; count: number }>
}

export interface AdminPaper {
  slug: string
  title: string
  year?: number | null
  paperNumber: number
  language: string
  kind: 'typing' | 'efficiency' | string
  application: 'none' | 'word' | 'excel' | string
  difficulty?: string | null
  paperType: string
  authenticity: string
  isPublished: boolean
  isActive: boolean
  isGenerated: boolean
  source?: string | null
  tasks: number
  attempts: number
  updatedAt: string
}

/** Paper in the import/export JSON format (PaperImportService). Only the fields the UI reads are typed. */
export interface PaperJson {
  slug?: string
  title?: string
  kind?: string
  application?: string
  document?: unknown
  spreadsheet?: unknown
  [key: string]: unknown
}

export interface ValidationReport {
  errors: string[]
  warnings: string[]
  isValid: boolean
}

export interface ImportResult {
  slug?: string | null
  imported: boolean
  errors: string[]
  warnings: string[]
}

export interface UpdateResult {
  slug: string
  warnings: string[]
}

export interface DeleteResult {
  deleted: boolean
  deactivated?: boolean
  message?: string
}

export interface FlagResult {
  slug: string
  isPublished: boolean
  isActive: boolean
}

export interface PdfPageText {
  number: number
  text: string
  words: number
}

export interface PdfExtract {
  fileId: number
  sha256: string
  pages: PdfPageText[]
  note: string
}

export interface AdminPassage {
  slug: string
  language: 'hi' | 'en'
  title: string
  difficulty: string
  topic?: string | null
  wordCount: number
  authenticity: string
  isActive: boolean
  /** English: plain text. Hindi: DevLys 010 keystrokes (printable ASCII). */
  text: string
  /** Hindi only: the Unicode Devanagari reading. */
  unicodeText?: string | null
  /** Key of the cited source, if any. */
  sourceKey?: string | null
}

export interface PassageUpsert {
  slug: string
  language: 'hi' | 'en'
  title: string
  difficulty: string | null
  topic: string | null
  text: string
  unicodeText: string | null
  authenticity: string
  sourceKey: string | null
  isActive: boolean
}

export interface AdminLesson {
  slug: string
  track: string
  order: number
  title: string
  titleHi?: string | null
  skillCode?: string | null
  isPublished: boolean
  /** Lesson content as a JSON string. */
  content: string
}

export interface LessonUpsert {
  slug: string
  track: string
  order: number
  title: string
  titleHi: string | null
  skillCode: string | null
  content: unknown
  isPublished: boolean
}

export interface AdminSource {
  key: string
  title: string
  url?: string | null
  publisher?: string | null
  kind: string
  notes?: string | null
  /** Number of exam papers citing the source. */
  papers: number
  /** Number of typing passages citing the source. */
  passages?: number
}

export interface SourceUpsert {
  key: string
  title: string
  url: string | null
  publisher: string | null
  kind: string
  notes: string | null
}

export interface AdminCycle {
  code: string
  name: string
  isActive: boolean
  noticeReference?: string | null
  noticeUrl?: string | null
  /** The configuration as a JSON string. */
  config: string
}

export interface AdminUser {
  id: string
  email: string
  displayName: string
  createdAt: string
  lastLoginAt?: string | null
  isAdmin: boolean
  lockedOut: boolean
  attempts: number
}

export interface UsersPage {
  total: number
  page: number
  users: AdminUser[]
}
