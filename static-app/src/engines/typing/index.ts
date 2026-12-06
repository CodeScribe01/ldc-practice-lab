/**
 * Typing-test evaluator (banded DP word aligner, error classification, marks and metrics).
 * Mirrors the C# implementation in backend/src/LdcApp.Core/Typing; both are verified against
 * shared/test-vectors/typing-cases.json.
 */
export * from './types.ts'
export { tokenize, normalizeDevlys, countExtraSpaces, isWhiteSpace, ordinalEqualsIgnoreCase } from './text.ts'
export { align, BandedAligner, bandFor, substitutionCost, levenshtein, BAND, MAX_MERGE_PARTS } from './aligner.ts'
export { evaluateTyping, classify, classifySubstitution, ENGINE_VERSION } from './evaluator.ts'
export { roundHalfEven } from './rounding.ts'
export { liveWordStates, type LiveWordState } from './live.ts'
