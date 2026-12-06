import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createApiClient } from './api-client.ts';
import { ConfigError, loadConfig } from './config.ts';
import { log } from './log.ts';
import { createServer } from './server.ts';

// Entry point (`node mcp/src/index.ts`). stdout is reserved for the MCP protocol.
let config;
try {
  config = loadConfig();
} catch (err) {
  log('error', err instanceof ConfigError ? err.message : 'invalid configuration');
  process.exit(1);
}

const api = createApiClient({ baseUrl: config.apiUrl, timeoutMs: config.timeoutMs });
const server = createServer(api);
const transport = new StdioServerTransport();

let closing = false;
async function shutdown(code: number): Promise<void> {
  if (closing) return;
  closing = true;
  try {
    await server.close();
  } catch {
    /* already closed */
  }
  process.exit(code);
}

// The client closed its end of the pipe → exit promptly (stdio binding guidance).
process.stdin.on('end', () => void shutdown(0));
process.stdin.on('close', () => void shutdown(0));
process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));
transport.onerror = (err) => log('error', `transport error: ${err.message}`);

await server.connect(transport);
log('info', `ready (API ${config.apiUrl})`);
