import { ToolError } from './errors.ts';

export interface RequestOptions {
  /** The MCP request's abort signal — cancels the in-flight HTTP call. */
  signal?: AbortSignal | undefined;
  query?: Record<string, string | number> | undefined;
}

export interface ApiClient {
  readonly baseUrl: string;
  get<T>(path: string, opts?: RequestOptions): Promise<T>;
  post<T>(path: string, body: unknown, opts?: RequestOptions): Promise<T>;
}

export interface ApiClientOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs: number;
}

const MAX_ERROR_CHARS = 300;

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function errorCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const c = e?.cause?.code ?? e?.code;
  return typeof c === 'string' ? c : undefined;
}

/** Thin JSON client over the local API. Maps every failure to a `ToolError`. */
export function createApiClient(opts: ApiClientOptions): ApiClient {
  const doFetch = opts.fetch ?? globalThis.fetch;
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');

  async function request<T>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    ro: RequestOptions | undefined,
  ): Promise<T> {
    const url = new URL(baseUrl + path);
    for (const [k, v] of Object.entries(ro?.query ?? {})) url.searchParams.set(k, String(v));

    const timeout = AbortSignal.timeout(opts.timeoutMs);
    const signal = ro?.signal ? AbortSignal.any([ro.signal, timeout]) : timeout;

    let res: Response;
    try {
      res = await doFetch(url, {
        method,
        signal,
        headers: {
          accept: 'application/json',
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (err) {
      if (ro?.signal?.aborted) throw new ToolError('Request was cancelled.', 'cancelled');
      if (timeout.aborted) {
        throw new ToolError(
          `DevDigest API did not answer within ${opts.timeoutMs} ms (${baseUrl}).`,
          'timeout',
        );
      }
      const code = errorCode(err);
      if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'UND_ERR_CONNECT_TIMEOUT') {
        throw new ToolError(
          `DevDigest API is not reachable at ${baseUrl}. Start it with ./scripts/dev.sh and retry.`,
          'api_unreachable',
        );
      }
      throw new ToolError(`Request to the DevDigest API failed (${code ?? 'network error'}).`, 'network');
    }

    if (res.ok) {
      try {
        return (await res.json()) as T;
      } catch {
        throw new ToolError('DevDigest API returned a non-JSON response.', 'bad_response');
      }
    }

    // Error envelope: { error: { code, message, details } }
    let code = `http_${res.status}`;
    let message = res.statusText || 'request failed';
    try {
      const j = (await res.json()) as { error?: { code?: unknown; message?: unknown } };
      if (typeof j.error?.code === 'string') code = j.error.code;
      if (typeof j.error?.message === 'string') message = j.error.message;
    } catch {
      /* non-JSON error body: keep the status text */
    }
    if (res.status === 429) {
      throw new ToolError('Rate limited by the DevDigest API (10 reviews/min); retry in a minute.', 'rate_limited');
    }
    if (res.status >= 500) {
      throw new ToolError(
        truncate(`DevDigest API error (${res.status} ${code}): ${message}`, MAX_ERROR_CHARS),
        code,
      );
    }
    throw new ToolError(truncate(`${code}: ${message}`, MAX_ERROR_CHARS), code);
  }

  return {
    baseUrl,
    get: (path, ro) => request('GET', path, undefined, ro),
    post: (path, body, ro) => request('POST', path, body ?? {}, ro),
  };
}
