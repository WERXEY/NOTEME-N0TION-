export { SemanticSearchModal } from './SemanticSearchModal';
export {
  buildRagPrompt,
  chunkPagesForIndex,
  cosineSimilarity,
  normalizeTextForSearch,
  rankHybridSearch,
  tokenize,
  type IndexedNoteChunk,
  type SearchHit,
} from './engine';
export {
  buildLocalVectorIndex,
  clearIndexedChunks,
  fetchLocalEmbedding,
  loadIndexedChunks,
  saveIndexedChunks,
} from './vectorStore';
