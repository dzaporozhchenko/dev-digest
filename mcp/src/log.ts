/**
 * stdout carries ONLY the MCP protocol, so every log line goes to stderr.
 * Never pass env values, tokens or response bodies here.
 */
export function log(level: 'info' | 'warn' | 'error', message: string): void {
  process.stderr.write(`[devdigest-mcp] ${level}: ${message}\n`);
}
