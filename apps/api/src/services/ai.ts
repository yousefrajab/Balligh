/**
 * Everything the platform asks Gemini, in one place (the modules live in ./ai/):
 * - classify:   report classification from photo(s) and/or description (and the research experiment)
 * - draft:      image-first reporting, a draft report before submitting
 * - chat:       a drafted reply and a thread summary for reviewers
 * - similarity: text similarity for duplicate detection
 * - mock:       the offline stand-in used when AI_MODE=mock (tests, demos without a key)
 */
export * from './ai/classify.ts';
export * from './ai/draft.ts';
export * from './ai/voice.ts';
export * from './ai/chat.ts';
export * from './ai/similarity.ts';
export { mockAnalysis } from './ai/mock.ts';
