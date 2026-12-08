# Content format

Papers, passages, lessons and sources are JSON documents. Files in `content/` are loaded when the API starts. Administrators can also import papers under **Admin → Papers → Import JSON**, which validates a paper and shows its marking before it is saved. Every paper exported from the admin panel can be imported again unchanged.

## Common paper fields

| Field | Required | Notes |
|-------|----------|-------|
| `slug` | yes | Lowercase letters, digits and hyphens. Unique. |
| `title` | yes | Shown in the library. |
| `examCycle` | no | Exam-cycle code, e.g. `RSSB-LDC-2026-P2`. |
| `year`, `setCode`, `shift`, `examDate` | no | Fill these in only from the genuine document. |
| `paperNumber` | yes | `1` Hindi typing, `2` English typing, `3` Hindi Word, `4` English Excel. |
| `language` | yes | `hi` or `en`. |
| `kind` | yes | `typing` or `efficiency`. |
| `application` | efficiency | `word` or `excel` (`none` for typing). |
| `difficulty` | no | Free text, e.g. `beginner`, `standard`, `advanced`. |
| `paperType` | yes | `PreviousYear`, `OfficialSample`, `Model` or `Practice`. |
| `authenticity` | yes | `OfficialOriginal`, `VerifiedTranscription`, `ModelPaper` or `PracticeExercise` (shown as "Independent practice"). |
| `source` | for official and transcribed papers | Key of a source in `content/sources.json` or **Admin → Sources**. |
| `authenticityNotes` | recommended | How the paper was obtained or checked. |
| `durationSeconds` | no | Default 600. Must be between 10 and 3600; any value other than 600 gives a warning. |
| `maxMarks`, `qualifyingMarks` | no | Default 25 and 9. A short practice set can be worth fewer marks; its qualifying mark is then scaled from 9/25. |
| `questions` | no | Expected number of tasks (checked). |
| `published`, `active` | no | Unpublished papers are visible only to administrators. |

### Authenticity rules (enforced on import)

- `PreviousYear` papers must be `OfficialOriginal` or `VerifiedTranscription`, and must cite a `source`.
- `Model` papers must be `ModelPaper`. Generated papers are always `ModelPaper` and are labelled MODEL PAPER in the app.
- A transcription is `VerifiedTranscription` only after it has been checked word for word against the official document. It is never presented as the board's own PDF.

## Typing papers

```json
{
  "slug": "practice-en-exam-01",
  "kind": "typing", "paperNumber": 2, "language": "en", "application": "none",
  "paperType": "Practice", "authenticity": "PracticeExercise",
  "passage": {
    "slug": "en-exam-01",
    "title": "…",
    "difficulty": "advanced",
    "topic": "…",
    "text": "The passage exactly as it must be typed…"
  }
}
```

- **English:** `text` is the passage as it must be typed. Line breaks are allowed.
- **Hindi:** `text` must be the **DevLys 010 keystroke text**, printable ASCII only (for example `dsoy` for केवल). The official exam compares these keystrokes. Add `unicodeText` with the Unicode reading, which is shown to candidates who do not have the font. Use the converter in **Admin → Passages** to produce DevLys text from Unicode, then check it.
- Standalone passages (for practice) go in `content/passages/{en,hi}/*.json` and use the same `passage` fields plus `language` and `authenticity`.

## Efficiency papers

An efficiency paper has a starting file and a list of tasks. Each task has one or more checks; the evaluator marks the saved document or workbook against them.

```json
{
  "kind": "efficiency", "application": "word", "paperNumber": 3, "language": "hi",
  "document": { "settings": { … }, "doc": { "type": "doc", "content": [ … ] } },
  "tasks": [
    {
      "code": "1", "order": 1, "marks": 1,
      "instruction": "पहले पैराग्राफ को अंडरलाइन करे ।",
      "instructionEn": "Underline the first paragraph.",
      "skill": "word.font.underline",
      "checks": [
        { "kind": "run", "target": { "block": "p1" }, "prop": "underline",
          "value": { "anyOf": ["single", "double"] }, "label": "Paragraph 1 underlined" }
      ]
    }
  ]
}
```

### Word (`document`)

- `settings` covers page size, orientation, margins (in points), page colour and border, header, footer, page number, and the default font and size.
- `doc` is a ProseMirror document:
  - Node types: `paragraph`, `table`, `tableRow`, `tableCell`, `text`.
  - Marks: `bold`, `italic`, `underline`, `strike`, `subscript`, `superscript`, `highlight`, `shadow` and `textStyle` (`fontSize`, `fontFamily`, `color`).
- Every top-level paragraph and table that a task refers to needs `attrs.blockId` (`p1`, `t1`, …).
  - If the text of a block changes, every task on that block gets no marks (stated in the RSSB directions).
  - Formatting that no task asks for also voids that block's tasks under the default strict policy. Administrators can change this policy in the exam rules.

**Check kinds (Word):**

| Kind | What it checks |
|------|----------------|
| `run` | Character formatting of the text in a block. Can be limited to a word or phrase (`target.text`, `target.occurrence`) or to the whole document (`target.scope: "document"`). |
| `para` | Paragraph properties: alignment, indents, spacing, line spacing, shading. |
| `cell`, `table` | Table cell shading, vertical alignment, borders; table alignment and border style. `target.rows` and `target.cols` are 0-based. |
| `page` | Page size, orientation, margins, colour, border. |
| `header`, `footer` | Header or footer text and alignment. |
| `pageNumber` | Page number position and alignment. |
| `replace` | Find-and-replace: `find` no longer present, `replace` present. |

`prop` names the property and `value` gives the expected value. A value can be a literal, `{ "anyOf": [...] }`, or a number with an optional `tolerance`.

### Excel (`spreadsheet`)

- `sheets[]`: `name`, `cells`, `colWidths`, `rowHeights`, `showGridlines`, `zoom` and `page`.
- `cells` is keyed by A1 address. Each cell holds `{ "v": constant }` or `{ "f": "=FORMULA" }`, plus an optional style `s`.
- Column widths are in characters, row heights in points and page margins in inches.

**Check kinds (Excel):**

| Kind | What it checks |
|------|----------------|
| `formula` | Each cell in `range` contains a formula that matches one of `patterns` (references are compared after normalisation, so a pattern written for the first cell also covers the cells filled down from it). With no `patterns`, the formula must use all of `functions`. A typed constant never passes. Optional `answer`: the model formula for the first cell, shown in the result; it is not used for marking. |
| `value` | The computed values in `range` equal `values` (with `tolerance`). |
| `cellStyle` | A style property (`bold`, `underline`, `fill`, `numFmt`, `borders`, `hAlign`, …) on every cell in `range`. |
| `cellText` | The text of cells, for example a renamed heading. |
| `colWidth`, `rowHeight` | Sizes, with tolerance. |
| `sheet` | Sheet name, gridlines, orientation, paper size, margins, header and footer. |

A task's `scoring` is `perCheck`, `proportional`, or all-or-nothing by default. With `perCheck`, each check carries its own `marks`, which lets formula marks be awarded separately from value marks.

## Sources (`content/sources.json`)

```json
{ "key": "rssb-2026-sample-efficiency", "title": "…", "url": "https://rssb.rajasthan.gov.in/…", "publisher": "RSSB", "note": "…" }
```

## Lessons (`content/lessons/*.json`)

Each lesson has:
- a `code`, for example `word.select.text`. The lesson's URL slug is the code in lowercase with dots replaced by hyphens (`word-select-text`).
- a `track`, such as `word`, `excel` or a typing track.
- English and Hindi text in pairs of fields: `titleEn`/`titleHi`, `whatEn`/`whatHi` (what the skill is), `ribbonEn`/`ribbonHi` (where it is in the ribbon), `stepsEn`/`stepsHi` (a list of steps) and `tipEn`/`tipHi`.

Word and Excel lessons get a practice exercise generated for the lesson's skill and marked by the same evaluator as the papers. Typing lessons link to the matching drill.
