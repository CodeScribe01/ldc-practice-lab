/** Word 2013-like simulator for the Hindi efficiency test. */
export { WordSimulator, type WordSimulatorProps } from './WordSimulator.tsx'
export { WordSimulator as default } from './WordSimulator.tsx'
export { DEFAULT_SETTINGS, normalizeColor, normalizeDocJson, normalizeSettings, normalizeWordState } from './normalize.ts'
export { createEditorState, docFromWordState, getWordState, serializeDoc } from './editorState.ts'
export { wordSchema, type CellAttrs, type ParaAttrs, type TableAttrs, type TextStyleAttrs } from './schema.ts'
export { countWords, findMatches, looksHindi, replaceAllTr } from './commands.ts'
export { installRestrictions } from './restrictions.ts'
export { cmToPt, pageDimensions, ptToCm, PAGE_SIZES } from './units.ts'
