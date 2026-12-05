/**
 * RAG types — переиспользуются в chunker, serializer и indexer.
 */

export interface IndexedChunk {
  idx: number
  startLine: number
  endLine: number
  content: string
}

export interface IndexedFile {
  path: string
  mtime: number
  size: number
  hash: string
  chunks: IndexedChunk[]
}

export interface IndexSnapshot {
  version: 1
  files: IndexedFile[]
}
