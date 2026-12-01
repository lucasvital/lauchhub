/**
 * Shared error types for all integrations.
 *
 * - `FatalError`: do NOT retry (auth, invalid template, contact blocked, etc.)
 * - `TransientError`: retry per BullMQ policy (5xx, 429, network, etc.)
 *
 * Workers translate API responses into these. BullMQ retries TransientError
 * up to the configured attempts; FatalError is moved straight to failed state.
 */
export class FatalError extends Error {
  readonly fatal = true;
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'FatalError';
  }
}

export class TransientError extends Error {
  readonly fatal = false;
  constructor(
    message: string,
    readonly code?: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'TransientError';
  }
}

/**
 * Pull a human-readable message out of an HTTP error. Google/axios errors carry
 * the useful text at `response.data.error.message` (e.g. "Unable to parse range:
 * vendas!A1:AG1"), while `JSON.stringify(err)` serializes only the `config`
 * object and buries it. Falls back to the Error's own message, then a short
 * JSON dump.
 */
export function describeHttpError(body?: unknown): string {
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    const resp = b.response as { data?: { error?: unknown } } | undefined;
    const gerr = resp?.data?.error;
    if (gerr && typeof gerr === 'object' && typeof (gerr as { message?: unknown }).message === 'string') {
      return (gerr as { message: string }).message;
    }
    if (typeof gerr === 'string' && gerr) return gerr;
    if (typeof b.message === 'string' && b.message) return b.message;
  }
  try {
    return JSON.stringify(body ?? '').slice(0, 300);
  } catch {
    return String(body);
  }
}

export function classifyHttpError(status: number, body?: unknown): FatalError | TransientError {
  if (status === 401 || status === 403) {
    return new FatalError(`HTTP ${status} auth failed`, `http_${status}`);
  }
  if (status === 429) {
    return new TransientError(`HTTP 429 rate limited`, 'rate_limited');
  }
  if (status >= 500) {
    return new TransientError(`HTTP ${status} upstream error`, `http_${status}`);
  }
  // 400-class non-auth: usually validation — fatal (won't fix on retry)
  return new FatalError(`HTTP ${status}: ${describeHttpError(body)}`, `http_${status}`);
}
