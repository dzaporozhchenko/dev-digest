import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_API_URL, DEFAULT_TIMEOUT_MS, loadConfig } from '../src/config.ts';

describe('loadConfig', () => {
  it('defaults to the local API and a 15 s timeout', () => {
    expect(loadConfig({})).toEqual({ apiUrl: DEFAULT_API_URL, timeoutMs: DEFAULT_TIMEOUT_MS });
  });

  it('treats an empty DEVDIGEST_API_URL as unset (unexpanded .mcp.json default)', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: '' }).apiUrl).toBe(DEFAULT_API_URL);
  });

  it.each(['http://127.0.0.1:3001', 'http://localhost:3001/', 'http://[::1]:3001'])('accepts loopback %s', (u) => {
    expect(loadConfig({ DEVDIGEST_API_URL: u }).apiUrl).toMatch(/^http:\/\//);
  });

  it('strips a trailing slash / path to the origin', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: 'http://localhost:3001/' }).apiUrl).toBe('http://localhost:3001');
  });

  it.each([
    ['https://127.0.0.1:3001', /http:/],
    ['http://example.com', /loopback/],
    ['http://0.0.0.0:3001', /loopback/],
    ['http://user:pw@127.0.0.1:3001', /credentials/],
    ['not a url', /valid URL/],
  ])('rejects %s', (u, msg) => {
    expect(() => loadConfig({ DEVDIGEST_API_URL: u })).toThrow(ConfigError);
    expect(() => loadConfig({ DEVDIGEST_API_URL: u })).toThrow(msg);
  });

  it('parses and validates the timeout', () => {
    expect(loadConfig({ DEVDIGEST_MCP_TIMEOUT_MS: '5000' }).timeoutMs).toBe(5000);
    expect(() => loadConfig({ DEVDIGEST_MCP_TIMEOUT_MS: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({ DEVDIGEST_MCP_TIMEOUT_MS: '0' })).toThrow(ConfigError);
  });

  it('never echoes credentials from the URL in the error', () => {
    try {
      loadConfig({ DEVDIGEST_API_URL: 'http://user:topsecret@127.0.0.1:3001' });
    } catch (e) {
      expect((e as Error).message).not.toContain('topsecret');
    }
  });
});
