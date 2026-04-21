import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Tolego,
  TolegoAuthError,
  TolegoBillingError,
  TolegoError,
  TolegoNetworkError,
  TolegoRateLimitError,
  TolegoServerError,
  TolegoValidationError,
} from '../src/index.js';

// Helper to build a minimal Response shim for the mock fetch.
function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === null ? '' : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('Tolego constructor', () => {
  it('requires an apiKey', () => {
    expect(() => new Tolego({ apiKey: '' })).toThrow(/apiKey/);
  });

  it('accepts a custom fetch implementation', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { ok: true }));
    const tolego = new Tolego({
      apiKey: 'tolego_sk_test',
      fetch: fetchMock as unknown as typeof fetch,
    });
    // trigger any request to verify wiring
    await tolego.routeIntent({ intent: 'hello' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('strips trailing slash from baseUrl', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { intent: 'x', result: {}, tokensUsed: 0 }));
    const tolego = new Tolego({
      apiKey: 'tolego_sk_test',
      baseUrl: 'https://api.example.com/',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 0,
    });
    await tolego.routeIntent({ intent: 'hello' });
    const url = (fetchMock.mock.calls[0] as [string, RequestInit])[0];
    expect(url).toBe('https://api.example.com/v1/route-intent');
  });
});

describe('Auth header', () => {
  it('sends Bearer token on every request', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, {}));
    const tolego = new Tolego({
      apiKey: 'tolego_sk_abc123',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 0,
    });
    await tolego.routeIntent({ intent: 'hello' });
    const init = (fetchMock.mock.calls[0] as [string, RequestInit])[1];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tolego_sk_abc123');
  });
});

describe('Error translation', () => {
  const fixtures: Array<[number, string, typeof TolegoError]> = [
    [401, 'Invalid API key', TolegoAuthError],
    [402, 'Insufficient credits', TolegoBillingError],
    [400, 'Missing field', TolegoValidationError],
    [403, 'Forbidden', TolegoValidationError],
    [500, 'Internal error', TolegoServerError],
    [502, 'Bad gateway', TolegoServerError],
    [504, 'Timeout upstream', TolegoServerError],
  ];

  for (const [status, message, ErrorClass] of fixtures) {
    it(`maps ${status} to ${ErrorClass.name}`, async () => {
      const fetchMock = vi.fn(async () => jsonResponse(status, { error: message }));
      const tolego = new Tolego({
        apiKey: 'k',
        fetch: fetchMock as unknown as typeof fetch,
        maxRetries: 0,
      });
      await expect(tolego.routeIntent({ intent: 'x' })).rejects.toBeInstanceOf(ErrorClass);
    });
  }

  it('extracts message from { error: string } body', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(401, { error: 'Nope' }));
    const tolego = new Tolego({ apiKey: 'k', fetch: fetchMock as unknown as typeof fetch, maxRetries: 0 });
    await expect(tolego.routeIntent({ intent: 'x' })).rejects.toMatchObject({ message: 'Nope', status: 401 });
  });

  it('falls back to "HTTP N" when body has no message', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(500, null));
    const tolego = new Tolego({ apiKey: 'k', fetch: fetchMock as unknown as typeof fetch, maxRetries: 0 });
    await expect(tolego.routeIntent({ intent: 'x' })).rejects.toMatchObject({ message: 'HTTP 500' });
  });
});

describe('Rate-limit handling', () => {
  it('surfaces Retry-After as retryAfterSeconds', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(429, { error: 'Slow down' }, { 'retry-after': '12' }),
    );
    const tolego = new Tolego({ apiKey: 'k', fetch: fetchMock as unknown as typeof fetch, maxRetries: 0 });
    try {
      await tolego.routeIntent({ intent: 'x' });
      expect.fail('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(TolegoRateLimitError);
      expect((err as TolegoRateLimitError).retryAfterSeconds).toBe(12);
    }
  });
});

describe('Retry behaviour', () => {
  beforeEach(() => {
    // Speed up backoff without breaking the AbortController timeout.
    // Short delays (< 60s) are backoff — resolve immediately.
    // The 120s abort timer passes through to the real setTimeout.
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', ((fn: () => void, ms?: number) => {
      if (ms !== undefined && ms < 60_000) {
        fn();
        return 0 as unknown as NodeJS.Timeout;
      }
      return realSetTimeout(fn, ms);
    }) as unknown as typeof setTimeout);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('retries on 429 and eventually succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, { error: 'slow' }))
      .mockResolvedValueOnce(jsonResponse(200, { intent: 'x', result: {}, tokensUsed: 0 }));
    const tolego = new Tolego({
      apiKey: 'k',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 2,
    });
    const res = await tolego.routeIntent({ intent: 'x' });
    expect(res.intent).toBe('x');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries on 500 once, throws on second 500', async () => {
    // Use mockImplementation (not mockResolvedValue) so each call gets a
    // fresh Response — Response bodies can only be consumed once.
    const fetchMock = vi.fn(async () => jsonResponse(500, { error: 'down' }));
    const tolego = new Tolego({
      apiKey: 'k',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 1,
    });
    await expect(tolego.routeIntent({ intent: 'x' })).rejects.toBeInstanceOf(TolegoServerError);
    expect(fetchMock).toHaveBeenCalledTimes(2); // initial + 1 retry
  });

  it('does NOT retry on 400', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(400, { error: 'bad request' }));
    const tolego = new Tolego({
      apiKey: 'k',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 3,
    });
    await expect(tolego.routeIntent({ intent: 'x' })).rejects.toBeInstanceOf(TolegoValidationError);
    expect(fetchMock).toHaveBeenCalledTimes(1); // no retries
  });

  it('retries on network failure', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(jsonResponse(200, { intent: 'x', result: {}, tokensUsed: 0 }));
    const tolego = new Tolego({
      apiKey: 'k',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 2,
    });
    const res = await tolego.routeIntent({ intent: 'x' });
    expect(res.intent).toBe('x');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws TolegoNetworkError after retries exhausted', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('offline');
    });
    const tolego = new Tolego({
      apiKey: 'k',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 1,
    });
    await expect(tolego.routeIntent({ intent: 'x' })).rejects.toBeInstanceOf(TolegoNetworkError);
    expect(fetchMock).toHaveBeenCalledTimes(2); // initial + 1 retry
  });
});
