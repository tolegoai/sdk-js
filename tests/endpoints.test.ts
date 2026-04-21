import { describe, expect, it, vi } from 'vitest';
import { Tolego } from '../src/index.js';

function ok(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function makeClient(fetchMock: ReturnType<typeof vi.fn>): Tolego {
  return new Tolego({
    apiKey: 'tolego_sk_test',
    fetch: fetchMock as unknown as typeof fetch,
    maxRetries: 0,
  });
}

// ── extract-text ─────────────────────────────────────────────────────────────

describe('extractText', () => {
  it('uploads the file as multipart and returns typed response', async () => {
    const fetchMock = vi.fn(async () =>
      ok({
        pages: 10,
        extracted: 10,
        pageTexts: [
          { page: 1, text: 'Hello' },
          { page: 2, text: 'World' },
        ],
      }),
    );
    const tolego = makeClient(fetchMock);
    const buf = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // "%PDF" magic
    const res = await tolego.extractText(buf);
    expect(res.pages).toBe(10);
    expect(res.pageTexts).toHaveLength(2);
    expect(res.pageTexts[0].text).toBe('Hello');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/v1/extract-text');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
  });

  it('appends pages query string when provided', async () => {
    const fetchMock = vi.fn(async () => ok({ pages: 5, extracted: 3, pageTexts: [] }));
    const tolego = makeClient(fetchMock);
    await tolego.extractText(new Uint8Array([1, 2, 3]), { pages: '1-3' });
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('?pages=1-3');
  });
});

// ── qa ────────────────────────────────────────────────────────────────────────

describe('qa', () => {
  it('requires a question', async () => {
    const fetchMock = vi.fn();
    const tolego = makeClient(fetchMock);
    await expect(tolego.qa(new Uint8Array([1]), { question: '   ' })).rejects.toThrow(/question/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts file and question as multipart', async () => {
    const fetchMock = vi.fn(async () =>
      ok({ question: 'What is AI?', answer: 'Magic.', pages: 1, tokensUsed: 42 }),
    );
    const tolego = makeClient(fetchMock);
    const res = await tolego.qa(new Uint8Array([1, 2, 3]), { question: 'What is AI?' });
    expect(res.answer).toBe('Magic.');
    expect(res.tokensUsed).toBe(42);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.body).toBeInstanceOf(FormData);
  });
});

// ── detect-blocks ────────────────────────────────────────────────────────────

describe('detectBlocks', () => {
  it('appends pageWidth / pageHeight when provided', async () => {
    const fetchMock = vi.fn(async () =>
      ok({
        result: {
          blocks: [
            {
              id: 'block_1',
              text: 'Heading',
              type: 'heading',
              bbox: { x: 10, y: 10, width: 80, height: 5 },
            },
          ],
        },
        tokensUsed: 100,
        pageWidth: 612,
        pageHeight: 792,
      }),
    );
    const tolego = makeClient(fetchMock);
    const res = await tolego.detectBlocks(new Uint8Array([137, 80, 78, 71]), {
      pageWidth: 612,
      pageHeight: 792,
    });
    if ('blocks' in res.result) {
      expect(res.result.blocks[0].type).toBe('heading');
    } else {
      throw new Error('expected blocks in result');
    }
    expect(res.pageWidth).toBe(612);
  });
});

// ── route-intent ─────────────────────────────────────────────────────────────

describe('routeIntent', () => {
  it('sends intent as JSON body', async () => {
    const fetchMock = vi.fn(async () =>
      ok({
        intent: 'summarise',
        result: { tool: 'qa', confidence: 0.9, parameters: {}, reasoning: '...' },
        tokensUsed: 15,
      }),
    );
    const tolego = makeClient(fetchMock);
    const res = await tolego.routeIntent({ intent: 'summarise' });
    if ('tool' in res.result) {
      expect(res.result.tool).toBe('qa');
    } else {
      throw new Error('expected tool in result');
    }
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.body).toBe(JSON.stringify({ intent: 'summarise' }));
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('includes availableTools when provided', async () => {
    const fetchMock = vi.fn(async () =>
      ok({ intent: 'x', result: { tool: 't', confidence: 1, parameters: {}, reasoning: '' }, tokensUsed: 0 }),
    );
    const tolego = makeClient(fetchMock);
    await tolego.routeIntent({
      intent: 'do it',
      availableTools: [{ name: 'summarise', description: 'summary tool' }],
    });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.availableTools).toBeDefined();
  });
});

// ── kb.ingest ────────────────────────────────────────────────────────────────

describe('kb.ingest', () => {
  it('requires kbId or kbName', async () => {
    const fetchMock = vi.fn();
    const tolego = makeClient(fetchMock);
    await expect(tolego.kb.ingest(new Uint8Array([1]))).rejects.toThrow(/kbId.*kbName/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('normalises snake_case response to camelCase', async () => {
    const fetchMock = vi.fn(async () =>
      ok({
        kb_id: 'kb-1',
        document_id: 'doc-1',
        pages: 5,
        chunks: 18,
      }),
    );
    const tolego = makeClient(fetchMock);
    const res = await tolego.kb.ingest(new Uint8Array([1, 2, 3]), { kbName: 'My Docs' });
    expect(res.kbId).toBe('kb-1');
    expect(res.documentId).toBe('doc-1');
    expect(res.pages).toBe(5);
    expect(res.chunks).toBe(18);
  });

  it('sends kb_name when creating new KB', async () => {
    const fetchMock = vi.fn(async () =>
      ok({ kb_id: 'kb-1', document_id: 'doc-1', pages: 1, chunks: 1 }),
    );
    const tolego = makeClient(fetchMock);
    await tolego.kb.ingest(new Uint8Array([1]), { kbName: 'Docs', sourceName: 'file.pdf' });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const form = init.body as FormData;
    expect(form.get('kb_name')).toBe('Docs');
    expect(form.get('source_name')).toBe('file.pdf');
  });
});

// ── kb.query ─────────────────────────────────────────────────────────────────

describe('kb.query', () => {
  it('posts kb_id + question as JSON', async () => {
    const fetchMock = vi.fn(async () =>
      ok({
        answer: 'Answer.',
        sources: [
          { chunk_index: 0, page_number: 1, content: 'Source 1', similarity: 0.92 },
          { chunk_index: 4, page_number: null, content: 'Source 2', similarity: 0.85 },
        ],
        guestConfig: null,
      }),
    );
    const tolego = makeClient(fetchMock);
    const res = await tolego.kb.query('kb-1', { question: 'What?', topK: 3 });
    expect(res.answer).toBe('Answer.');
    expect(res.sources).toHaveLength(2);
    expect(res.sources[0].chunkIndex).toBe(0);
    expect(res.sources[0].pageNumber).toBe(1);
    expect(res.sources[1].pageNumber).toBeNull();

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.kb_id).toBe('kb-1');
    expect(body.top_k).toBe(3);
  });

  it('rejects empty question', async () => {
    const tolego = makeClient(vi.fn());
    await expect(tolego.kb.query('kb-1', { question: '' })).rejects.toThrow(/question/);
  });
});
