export interface McpConfig {
  /** Base URL of the local DevDigest API, without a trailing slash. */
  apiUrl: string;
  /** Per-request timeout for calls to the API. */
  timeoutMs: number;
}

export const DEFAULT_API_URL = 'http://127.0.0.1:3001';
export const DEFAULT_TIMEOUT_MS = 15_000;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Validate the environment. The API is local-only by design, so only plain `http:`
 * to a loopback host is accepted — this adapter must never forward anything to a
 * remote host. Throws `ConfigError` (caller prints it to stderr and exits 1).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): McpConfig {
  const rawUrl = (env.DEVDIGEST_API_URL ?? '').trim() || DEFAULT_API_URL;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ConfigError('DEVDIGEST_API_URL is not a valid URL (expected e.g. http://127.0.0.1:3001)');
  }
  if (url.protocol !== 'http:') {
    throw new ConfigError('DEVDIGEST_API_URL must use http: (the DevDigest API is local-only)');
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new ConfigError(
      'DEVDIGEST_API_URL must point at a loopback host (127.0.0.1, localhost or [::1])',
    );
  }
  if (url.username || url.password) {
    throw new ConfigError('DEVDIGEST_API_URL must not contain credentials');
  }

  const rawTimeout = (env.DEVDIGEST_MCP_TIMEOUT_MS ?? '').trim();
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (rawTimeout) {
    const n = Number(rawTimeout);
    if (!Number.isInteger(n) || n < 1 || n > 600_000) {
      throw new ConfigError('DEVDIGEST_MCP_TIMEOUT_MS must be an integer between 1 and 600000');
    }
    timeoutMs = n;
  }

  return { apiUrl: url.origin, timeoutMs };
}
