/**
 * Shared types for @tolegoai/sdk.
 *
 * Request/response shapes mirror the backend routes under src/routes/v1/*
 * in the Tolego monorepo. If the backend changes a shape, update here too.
 */

// ── Shared ───────────────────────────────────────────────────────────────────

/**
 * Accepted file-input shapes.
 *
 * Node (>=18): pass a `Buffer`, a `Uint8Array`, or a Node `Blob`/`File` (global
 *   since Node 20, via `node:buffer` in 18). You can also pass a raw
 *   { name, data, contentType } object if you need to force a filename.
 * Browser: pass a `File` or `Blob`.
 */
export type FileInput =
  | Blob
  | File
  | Uint8Array
  | Buffer
  | { name: string; data: Uint8Array | Blob; contentType?: string };

// ── /v1/extract-text ─────────────────────────────────────────────────────────

export interface ExtractTextOptions {
  /** Limit extraction to a page range, 1-indexed, e.g. "1-5" or "3". */
  pages?: string;
}

export interface PageText {
  page: number;
  text: string;
}

export interface ExtractTextResponse {
  /** Total pages in the source PDF. */
  pages: number;
  /** How many pages were extracted (respects the `pages` filter). */
  extracted: number;
  pageTexts: PageText[];
}

// ── /v1/qa ───────────────────────────────────────────────────────────────────

export interface QaOptions {
  /** The natural-language question to ask the document. */
  question: string;
}

export interface QaResponse {
  question: string;
  answer: string;
  pages: number;
  tokensUsed: number;
}

// ── /v1/detect-blocks ────────────────────────────────────────────────────────

export interface DetectBlocksOptions {
  /** Optional PDF-unit width of the source page (for downstream coordinate mapping). */
  pageWidth?: number;
  /** Optional PDF-unit height of the source page. */
  pageHeight?: number;
}

export interface DetectedBlock {
  id: string;
  text: string;
  type: 'heading' | 'paragraph' | 'caption' | 'table' | 'list' | 'other';
  bbox: { x: number; y: number; width: number; height: number };
}

export interface DetectBlocksResponse {
  /**
   * The parsed JSON result from the vision model. In the happy path this is
   * `{ blocks: DetectedBlock[] }`; if the model returned unparseable text,
   * this shape is `{ raw: string }` instead. Narrow with `'blocks' in result`.
   */
  result: { blocks: DetectedBlock[] } | { raw: string };
  tokensUsed: number;
  pageWidth: number | null;
  pageHeight: number | null;
}

// ── /v1/route-intent ─────────────────────────────────────────────────────────

export interface RouteIntentTool {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export interface RouteIntentOptions {
  /** Natural-language intent to classify (1-2000 chars). */
  intent: string;
  /**
   * Tools the caller exposes. If omitted, the server uses a default
   * catalogue of Tolego's own endpoints (extract-text / qa / detect-blocks
   * / route-intent) so the call still works without configuration.
   */
  availableTools?: RouteIntentTool[];
}

export interface RouteIntentResult {
  tool: string;
  confidence: number;
  parameters: Record<string, unknown>;
  reasoning: string;
}

export interface RouteIntentResponse {
  intent: string;
  /**
   * Parsed model output. Happy path: `RouteIntentResult`. If the model
   * returned unparseable text, shape is `{ raw: string }` instead.
   */
  result: RouteIntentResult | { raw: string };
  tokensUsed: number;
}

// ── /v1/kb-ingest and /v1/kb-ingest-csv ──────────────────────────────────────

export interface KbIngestOptions {
  /** ID of an existing knowledge base to add the document to. */
  kbId?: string;
  /** Name for a new knowledge base (required if `kbId` is omitted). */
  kbName?: string;
  /** Friendly name for this document (defaults to the uploaded filename). */
  sourceName?: string;
}

export interface KbIngestResponse {
  /** The knowledge base the document was added to (created if needed). */
  kbId: string;
  /** The new document's unique ID. */
  documentId: string;
  /** Number of pages parsed from the source (CSV: always 1). */
  pages: number;
  /** Number of text chunks created and embedded. */
  chunks: number;
}

// ── /v1/kb-query ─────────────────────────────────────────────────────────────

export interface KbQueryOptions {
  /** The natural-language question to ask the KB. */
  question: string;
  /** Top K relevant chunks to retrieve as context (default 5, max 20). */
  topK?: number;
}

export interface KbQuerySource {
  /** Index of the chunk within its document. */
  chunkIndex: number;
  /** Page number in the source PDF (null for non-paged sources). */
  pageNumber: number | null;
  /** The chunk's text content. */
  content: string;
  /** Cosine similarity to the query (0-1, rounded to 3 decimals). */
  similarity: number;
}

export interface KbGuestConfig {
  sessionLimit: number | null;
  limitMessage: string;
  ctaText: string | null;
  ctaUrl: string | null;
}

export interface KbQueryResponse {
  /** The grounded answer. */
  answer: string;
  /** The chunks the model was given as context. Empty if none matched. */
  sources: KbQuerySource[];
  /**
   * Non-null only when the KB has widget guest limits enabled. Most API
   * consumers can ignore this — it's for the embedded widget runtime.
   */
  guestConfig: KbGuestConfig | null;
}
