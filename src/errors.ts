/**
 * Typed error hierarchy for @tolegoai/sdk.
 *
 * Every SDK method throws one of these on failure. Catch the base
 * `TolegoError` to handle all, or narrow to a specific subclass when
 * you want different UX for different failure modes (e.g. show a
 * top-up banner on `TolegoBillingError`, back off on `TolegoRateLimitError`).
 */

export class TolegoError extends Error {
  /** HTTP status code if the failure came from a response. 0 for network errors. */
  readonly status: number;
  /** Parsed response body (JSON if parseable, raw string otherwise, null for network errors). */
  readonly body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'TolegoError';
    this.status = status;
    this.body = body;
    // Preserve the prototype chain when transpiled to ES5 (see TS FAQ)
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** 401 — API key is missing, invalid, revoked, or expired. */
export class TolegoAuthError extends TolegoError {
  constructor(message: string, body: unknown) {
    super(message, 401, body);
    this.name = 'TolegoAuthError';
  }
}

/** 402 — Not enough credits on the workspace's balance. Top up to continue. */
export class TolegoBillingError extends TolegoError {
  constructor(message: string, body: unknown) {
    super(message, 402, body);
    this.name = 'TolegoBillingError';
  }
}

/**
 * 429 — Rate-limited. Can come from per-key rate limits, daily caps, or
 * monthly caps. Inspect `body` for a server-provided reason.
 */
export class TolegoRateLimitError extends TolegoError {
  /** Seconds the server asked us to wait before retrying (from Retry-After header). */
  readonly retryAfterSeconds: number | null;

  constructor(message: string, body: unknown, retryAfterSeconds: number | null) {
    super(message, 429, body);
    this.name = 'TolegoRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** 400 — Request malformed: missing field, bad file, wrong mime-type, etc. */
export class TolegoValidationError extends TolegoError {
  constructor(message: string, body: unknown) {
    super(message, 400, body);
    this.name = 'TolegoValidationError';
  }
}

/** 5xx — Server-side failure. Retried automatically once; re-thrown on 2nd fail. */
export class TolegoServerError extends TolegoError {
  constructor(message: string, status: number, body: unknown) {
    super(message, status, body);
    this.name = 'TolegoServerError';
  }
}

/** fetch() itself rejected — network down, DNS failure, CORS, TLS, etc. */
export class TolegoNetworkError extends TolegoError {
  constructor(message: string, cause: unknown) {
    super(message, 0, null);
    this.name = 'TolegoNetworkError';
    this.cause = cause;
  }
}

/**
 * Translate a parsed HTTP response into the right error subclass.
 * Used internally by the client after a non-2xx response.
 */
export function fromResponse(status: number, body: unknown, headers: Headers): TolegoError {
  const message = extractMessage(body, `HTTP ${status}`);
  if (status === 401) return new TolegoAuthError(message, body);
  if (status === 402) return new TolegoBillingError(message, body);
  if (status === 429) {
    const retryAfter = headers.get('retry-after');
    const seconds = retryAfter ? parseFloat(retryAfter) : null;
    return new TolegoRateLimitError(message, body, Number.isFinite(seconds) ? seconds : null);
  }
  if (status >= 400 && status < 500) return new TolegoValidationError(message, body);
  if (status >= 500) return new TolegoServerError(message, status, body);
  return new TolegoError(message, status, body);
}

function extractMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'error' in body) {
    const err = (body as { error: unknown }).error;
    if (typeof err === 'string') return err;
  }
  if (body && typeof body === 'object' && 'message' in body) {
    const msg = (body as { message: unknown }).message;
    if (typeof msg === 'string') return msg;
  }
  return fallback;
}
