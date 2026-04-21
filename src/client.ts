import {
  fromResponse,
  TolegoError,
  TolegoNetworkError,
  TolegoRateLimitError,
  TolegoServerError,
} from './errors.js';
import { toBlobWithName } from './utils/file.js';
import type {
  DetectBlocksOptions,
  DetectBlocksResponse,
  ExtractTextOptions,
  ExtractTextResponse,
  FileInput,
  KbIngestOptions,
  KbIngestResponse,
  KbQueryOptions,
  KbQueryResponse,
  QaOptions,
  QaResponse,
  RouteIntentOptions,
  RouteIntentResponse,
} from './types.js';

/**
 * Options for constructing a `Tolego` client.
 *
 * Only `apiKey` is required. Everything else has production-sensible defaults.
 */
export interface TolegoOptions {
  /** Your API key — either a secret key (`tolego_sk_...`) or a publishable key (`tolego_pub_...`). */
  apiKey: string;
  /** API base URL. Defaults to `https://api.tolegoai.com`. Override for self-host or staging. */
  baseUrl?: string;
  /** Per-request timeout in milliseconds. Defaults to 120s (file uploads + AI calls can be slow). */
  timeoutMs?: number;
  /** Max automatic retries on 429 / 5xx / network errors. Defaults to 2. */
  maxRetries?: number;
  /** Custom fetch implementation. Defaults to global `fetch` (Node 18+, all browsers). */
  fetch?: typeof fetch;
}

const DEFAULT_BASE_URL = 'https://api.tolegoai.com';
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_RETRIES = 2;
// UA string shows up in your usage logs — handy for debugging which client called.
const USER_AGENT = `tolegoai-sdk-js/0.1.0`;

/**
 * Main entry point for the Tolego AI API.
 *
 * ```ts
 * const tolego = new Tolego({ apiKey: process.env.TOLEGO_API_KEY! });
 * const { pageTexts } = await tolego.extractText(pdfBuffer);
 * ```
 */
export class Tolego {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #fetch: typeof fetch;

  /** Knowledge-base operations namespace: `.kb.ingest`, `.kb.ingestCsv`, `.kb.query`. */
  readonly kb: KnowledgeBaseAPI;

  constructor(options: TolegoOptions) {
    if (!options.apiKey) {
      throw new Error('Tolego: `apiKey` is required.');
    }
    this.#apiKey = options.apiKey;
    this.#baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.#fetch = options.fetch ?? globalThis.fetch?.bind(globalThis);

    if (!this.#fetch) {
      throw new Error(
        'Tolego: global fetch not found. Upgrade to Node 18+, or pass `fetch` in options.',
      );
    }

    this.kb = new KnowledgeBaseAPI(this);
  }

  // ── Public endpoint methods ────────────────────────────────────────────────

  /**
   * Extract per-page text from a PDF.
   *
   * @param file  PDF as Buffer / Uint8Array / Blob / File / { name, data }
   * @param options.pages  Optional page range "1-5" or single page "3"
   */
  async extractText(file: FileInput, options: ExtractTextOptions = {}): Promise<ExtractTextResponse> {
    const form = new FormData();
    const { blob, filename } = toBlobWithName(file, 'document.pdf', 'application/pdf');
    form.append('file', blob, filename);
    const query = options.pages ? `?pages=${encodeURIComponent(options.pages)}` : '';
    return this.#request<ExtractTextResponse>('POST', `/v1/extract-text${query}`, form);
  }

  /**
   * Ask a question about a PDF — full-document context, no vector DB required.
   */
  async qa(file: FileInput, options: QaOptions): Promise<QaResponse> {
    if (!options.question?.trim()) {
      throw new Error('Tolego.qa: `question` is required.');
    }
    const form = new FormData();
    const { blob, filename } = toBlobWithName(file, 'document.pdf', 'application/pdf');
    form.append('file', blob, filename);
    form.append('question', options.question);
    return this.#request<QaResponse>('POST', '/v1/qa', form);
  }

  /**
   * Detect text-block bounding boxes on a page image (PNG / JPEG / WebP).
   * Returns percentage-based coordinates, useful for visual editors.
   */
  async detectBlocks(
    image: FileInput,
    options: DetectBlocksOptions = {},
  ): Promise<DetectBlocksResponse> {
    const form = new FormData();
    // Default to PNG content type — the server validates the mime and rejects non-image uploads
    const { blob, filename } = toBlobWithName(image, 'page.png', 'image/png');
    form.append('file', blob, filename);
    if (options.pageWidth !== undefined) form.append('pageWidth', String(options.pageWidth));
    if (options.pageHeight !== undefined) form.append('pageHeight', String(options.pageHeight));
    return this.#request<DetectBlocksResponse>('POST', '/v1/detect-blocks', form);
  }

  /**
   * Classify a natural-language intent into a structured tool call.
   */
  async routeIntent(options: RouteIntentOptions): Promise<RouteIntentResponse> {
    if (!options.intent?.trim()) {
      throw new Error('Tolego.routeIntent: `intent` is required.');
    }
    return this.#request<RouteIntentResponse>('POST', '/v1/route-intent', {
      intent: options.intent,
      ...(options.availableTools ? { availableTools: options.availableTools } : {}),
    });
  }

  // ── Internal: HTTP plumbing ────────────────────────────────────────────────

  /**
   * Low-level request helper. Handles:
   *  - auth header
   *  - JSON vs FormData body encoding
   *  - timeout via AbortController
   *  - retry with exponential backoff on 429 / 5xx / network error
   *  - typed error translation on non-2xx
   *
   * @internal
   */
  async _request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: Record<string, unknown> | FormData,
  ): Promise<T> {
    return this.#request<T>(method, path, body);
  }

  async #request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: Record<string, unknown> | FormData,
  ): Promise<T> {
    const url = `${this.#baseUrl}${path}`;
    const isFormData = body instanceof FormData;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#apiKey}`,
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    };
    if (!isFormData && body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const requestBody: BodyInit | undefined =
      body === undefined ? undefined : isFormData ? body : JSON.stringify(body);

    let attempt = 0;
    let lastError: unknown;

    while (attempt <= this.#maxRetries) {
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), this.#timeoutMs);

      try {
        const response = await this.#fetch(url, {
          method,
          headers,
          body: requestBody,
          signal: controller.signal,
        });
        clearTimeout(timeoutHandle);

        if (response.ok) {
          return (await response.json()) as T;
        }

        // Non-2xx — translate to typed error
        const parsed = await safeParseJson(response);
        const err = fromResponse(response.status, parsed, response.headers);

        // Decide whether to retry
        if (attempt < this.#maxRetries && isRetryable(err)) {
          await backoff(attempt, err);
          attempt++;
          continue;
        }
        throw err;
      } catch (err) {
        clearTimeout(timeoutHandle);

        // Our own typed error — propagate
        if (err instanceof TolegoError) {
          lastError = err;
          if (attempt < this.#maxRetries && isRetryable(err)) {
            await backoff(attempt, err);
            attempt++;
            continue;
          }
          throw err;
        }

        // Abort (timeout) or network failure
        const message =
          err instanceof Error && err.name === 'AbortError'
            ? `Tolego: request timed out after ${this.#timeoutMs}ms`
            : `Tolego: network error — ${err instanceof Error ? err.message : String(err)}`;
        const netErr = new TolegoNetworkError(message, err);
        lastError = netErr;

        if (attempt < this.#maxRetries) {
          await backoff(attempt, netErr);
          attempt++;
          continue;
        }
        throw netErr;
      }
    }

    // We should never reach here — the loop always either returns or throws —
    // but TypeScript can't prove it.
    throw lastError instanceof Error ? lastError : new Error('Tolego: request failed after retries');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Knowledge base namespace — exposed as `client.kb`
// ─────────────────────────────────────────────────────────────────────────────

class KnowledgeBaseAPI {
  readonly #client: Tolego;

  constructor(client: Tolego) {
    this.#client = client;
  }

  /**
   * Ingest a PDF into a knowledge base. Creates a KB if `kbId` is omitted
   * (requires `kbName`); otherwise appends to an existing KB.
   */
  async ingest(file: FileInput, options: KbIngestOptions = {}): Promise<KbIngestResponse> {
    if (!options.kbId && !options.kbName) {
      throw new Error('Tolego.kb.ingest: provide `kbId` (existing) or `kbName` (new).');
    }
    const form = new FormData();
    const { blob, filename } = toBlobWithName(file, 'document.pdf', 'application/pdf');
    form.append('file', blob, filename);
    if (options.kbId) form.append('kb_id', options.kbId);
    if (options.kbName) form.append('kb_name', options.kbName);
    if (options.sourceName) form.append('source_name', options.sourceName);
    // Backend uses snake_case in the response; normalise to camelCase here
    const raw = await this.#client._request<{
      kb_id: string;
      document_id: string;
      pages: number;
      chunks: number;
    }>('POST', '/v1/kb-ingest', form);
    return {
      kbId: raw.kb_id,
      documentId: raw.document_id,
      pages: raw.pages,
      chunks: raw.chunks,
    };
  }

  /**
   * Ingest a CSV (e.g. product catalogue) into a knowledge base. One row
   * becomes one retrievable chunk. Same shape-rules as `ingest`.
   */
  async ingestCsv(file: FileInput, options: KbIngestOptions = {}): Promise<KbIngestResponse> {
    if (!options.kbId && !options.kbName) {
      throw new Error('Tolego.kb.ingestCsv: provide `kbId` (existing) or `kbName` (new).');
    }
    const form = new FormData();
    const { blob, filename } = toBlobWithName(file, 'data.csv', 'text/csv');
    form.append('file', blob, filename);
    if (options.kbId) form.append('kb_id', options.kbId);
    if (options.kbName) form.append('kb_name', options.kbName);
    if (options.sourceName) form.append('source_name', options.sourceName);
    const raw = await this.#client._request<{
      kb_id: string;
      document_id: string;
      pages: number;
      chunks: number;
    }>('POST', '/v1/kb-ingest-csv', form);
    return {
      kbId: raw.kb_id,
      documentId: raw.document_id,
      pages: raw.pages,
      chunks: raw.chunks,
    };
  }

  /**
   * Ask a question against a knowledge base. Returns a grounded answer
   * plus the source chunks the answer is based on.
   */
  async query(kbId: string, options: KbQueryOptions): Promise<KbQueryResponse> {
    if (!kbId) throw new Error('Tolego.kb.query: `kbId` is required.');
    if (!options.question?.trim()) throw new Error('Tolego.kb.query: `question` is required.');
    const raw = await this.#client._request<{
      answer: string;
      sources: Array<{
        chunk_index: number;
        page_number: number | null;
        content: string;
        similarity: number;
      }>;
      guestConfig: KbQueryResponse['guestConfig'];
    }>('POST', '/v1/kb-query', {
      kb_id: kbId,
      question: options.question,
      ...(options.topK !== undefined ? { top_k: options.topK } : {}),
    });
    return {
      answer: raw.answer,
      sources: raw.sources.map((s) => ({
        chunkIndex: s.chunk_index,
        pageNumber: s.page_number,
        content: s.content,
        similarity: s.similarity,
      })),
      guestConfig: raw.guestConfig,
    };
  }
}

// ── Retry helpers ──────────────────────────────────────────────────────────

function isRetryable(err: TolegoError): boolean {
  if (err instanceof TolegoRateLimitError) return true;
  if (err instanceof TolegoServerError) return true;
  if (err instanceof TolegoNetworkError) return true;
  return false;
}

/**
 * Compute and sleep for the appropriate backoff. Honours server-sent
 * Retry-After when present; otherwise exponential (1s, 2s, 4s, 8s...)
 * capped at 30s. Adds up to 500ms jitter to avoid thundering herds.
 */
async function backoff(attempt: number, err: TolegoError): Promise<void> {
  let ms: number;
  if (err instanceof TolegoRateLimitError && err.retryAfterSeconds !== null) {
    ms = err.retryAfterSeconds * 1000;
  } else {
    ms = Math.min(30_000, 1000 * Math.pow(2, attempt));
  }
  ms += Math.random() * 500;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function safeParseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
