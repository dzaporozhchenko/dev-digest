/**
 * An expected, user-actionable failure. Handlers throw it; `server.ts` turns it
 * into an `isError: true` tool result whose text is the message — the model can
 * read it and self-correct. Anything else is an unexpected bug and is reported
 * generically (details go to stderr only).
 */
export class ToolError extends Error {
  readonly code: string;
  constructor(message: string, code = 'tool_error') {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}
