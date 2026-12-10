# `@devdigest/mcp` — DevDigest MCP server

A local [Model Context Protocol](https://modelcontextprotocol.io) server that lets an
MCP client (Claude Code, the MCP Inspector) list DevDigest review agents, start a review
on an already-imported pull request, read the findings, and read a repo's coding
conventions.

It is a **thin stdio adapter over the local DevDigest HTTP API** (`server/`). It has no
database access, makes no GitHub calls, and runs as TypeScript source through Node type
stripping (`node src/index.ts` — no build step).

Conventions for changing this package: [`CLAUDE.md`](./CLAUDE.md).

## Prerequisites

1. **Node ≥ 22.18** (`engines` in `package.json`; needed to run `.ts` files directly).
2. **A running, seeded stack.** The adapter talks to the API on `http://127.0.0.1:3001`.

   ```sh
   ./scripts/dev.sh                 # Postgres + migrations + seed + API (see the root README)
   # or, manually: cd server && pnpm db:migrate && pnpm db:seed && pnpm dev
   ```

   The seed provides the built-in agents and the demo PR `acme/payments-api` #482.
   `run_agent_on_pr` additionally needs an LLM provider key (see `server/README.md`,
   Environment); the other tools do not call an LLM.
3. **Install this package's dependencies** (npm, `package-lock.json`):

   ```sh
   cd mcp && npm ci
   ```

   `npm run typecheck` additionally needs `server/` dependencies installed
   (`cd server && pnpm install`) — see [Testing](#testing).

## Use it from Claude Code

The repo-root [`.mcp.json`](../.mcp.json) registers the server as `devdigest`:

```json
{
  "mcpServers": {
    "devdigest": {
      "type": "stdio",
      "command": "node",
      "args": ["mcp/src/index.ts"],
      "env": { "DEVDIGEST_API_URL": "${DEVDIGEST_API_URL:-http://127.0.0.1:3001}" },
      "alwaysLoad": true
    }
  }
}
```

1. Start the stack (above) and run `cd mcp && npm ci` once.
2. Open Claude Code in the repo root. Because the server comes from a project-scoped
   `.mcp.json`, Claude Code asks you to approve it the first time.
3. Run `/mcp` to confirm `devdigest` is connected and exposes five tools.

`alwaysLoad: true` loads the tool definitions at session start instead of on demand.
`args` is a path relative to the repo root, so Claude Code must start the server from
there.

### Environment

| Var | Default | Notes |
|-----|---------|-------|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:3001` | Base URL of the DevDigest API. Must be plain `http:` to a **loopback** host (`127.0.0.1`, `localhost`, `[::1]`), without credentials. Anything else makes the server print an error to stderr and exit 1. |
| `DEVDIGEST_MCP_TIMEOUT_MS` | `15000` | Per-request timeout for API calls. Integer 1–600000. |

(`mcp/src/config.ts:8-55`.) The API only accepts loopback `Host` values, so the
loopback-only rule matches `server/src/platform/local-only.ts`.

## Tools

The server registers five tools, listed in this order (`mcp/src/tools/index.ts:11`).
Every input schema is a flat JSON Schema object with `additionalProperties: false`.
Results are returned both as text and as `structuredContent`.

| Tool | Reads or writes | Annotations |
|------|-----------------|-------------|
| `list_agents` | read | `readOnlyHint`, `idempotentHint`, `openWorldHint: false` |
| `run_agent_on_pr` | **starts an LLM run (spends tokens)** | `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: true` |
| `get_findings` | read | `readOnlyHint`, `idempotentHint`, `openWorldHint: false` |
| `get_conventions` | read | `readOnlyHint`, `idempotentHint`, `openWorldHint: false` |
| `get_blast_radius` | read | `readOnlyHint`, `idempotentHint`, `openWorldHint: false` |

### Addressing a PR

`run_agent_on_pr` and `get_blast_radius` select a PR in exactly one of two ways:

- `pr_id` — the DevDigest PR uuid; **or**
- `repo` (`owner/name`, case-insensitive) **and** `pr_number` (integer ≥ 1).

Giving both, neither, or only half of `repo` + `pr_number` returns an error. The
`repo` + `pr_number` form is resolved through `GET /pulls/lookup`, which reads only
persisted data. **The PR must already be imported in DevDigest**; if it is not, the tool
returns a `PR owner/name#N is not imported…` error and never imports it
(`mcp/src/resolve.ts:28-82`).

### `list_agents`

| Input | Type | Default |
|-------|------|---------|
| `include_disabled` | boolean | `true` |

Returns `{ agents: [{ id, name, description, provider, model, enabled, strategy, skill_count }] }`.
Descriptions are cut to 300 characters. The system prompt and other agent internals are
never returned (explicit allow-list, `mcp/src/tools/list-agents.ts:61-73`).

### `run_agent_on_pr`

| Input | Type | Notes |
|-------|------|-------|
| `pr_id` or `repo` + `pr_number` | see above | Exactly one form |
| `agent_id` | uuid | Exactly one of the three agent selectors |
| `agent_name` | string | Case-insensitive, exact match against `GET /agents`; ambiguous or unknown names return an error that lists available names |
| `all` | `true` | Runs every enabled agent |

Calls `POST /pulls/:id/review`. The review is **asynchronous**: the tool returns
immediately with

```json
{
  "pr_id": "…", "repo": "owner/name", "pr_number": 482,
  "status": "running",
  "runs": [{ "run_id": "…", "agent_id": "…", "agent_name": "…" }],
  "next": "Call get_findings with each run_id; reviews usually take 10–60 s."
}
```

`repo` and `pr_number` are present only when you addressed the PR that way. If the API
reports no runs (for example `all: true` with no enabled agents), the tool returns an
error. With `all: true` you get one `run_id` per agent; `get_findings` takes one run at a
time.

### `get_findings`

| Input | Type | Default |
|-------|------|---------|
| `run_id` | uuid (required) | — |
| `response_format` | `concise` \| `detailed` | `concise` |
| `min_severity` | `CRITICAL` \| `WARNING` \| `SUGGESTION` | `SUGGESTION` |
| `limit` | integer 1–100 | `20` |
| `include_dismissed` | boolean | `false` |

Calls `GET /runs/:id` and returns `{ run_id, status, agent_name, pr_id, counts, findings, truncated }`
plus `verdict` and `score` (when the review has them), `error` and `hint` where relevant.

- `status` is `running`, `done`, `failed` or `cancelled`.
- While `running`, `findings` is empty and `hint` says to poll again in about 15 s.
- `failed` and `cancelled` are valid states, not tool errors: you get the status and a
  truncated `error` text (500 characters).
- When `done`, findings are sorted CRITICAL, WARNING, SUGGESTION, then by file and line.
  `counts` is per severity over the non-dismissed findings (all findings with
  `include_dismissed`), computed **before** `min_severity` and `limit`.
- `concise` findings carry `id, severity, file, line, title, category`. `detailed` adds
  `rationale, suggestion, confidence, accepted_at, dismissed_at`.
- `truncated: true` (with a `hint` to raise `min_severity` or lower `limit`) means more
  findings matched than `limit`, or the output hit the 30,000-character budget
  (`MAX_RESPONSE_CHARS`, `mcp/src/format.ts:6`).

```mermaid
sequenceDiagram
  participant C as MCP client (Claude Code)
  participant M as devdigest-mcp
  participant A as DevDigest API :3001
  C->>M: run_agent_on_pr(repo, pr_number, agent_name)
  M->>A: GET /pulls/lookup?repo=&number=
  A-->>M: PrRef (404 if not imported)
  M->>A: GET /agents (resolve agent_name)
  M->>A: POST /pulls/:id/review
  A-->>M: runs[] (review continues in the background)
  M-->>C: status running + run_ids
  loop until status is done, failed or cancelled
    C->>M: get_findings(run_id)
    M->>A: GET /runs/:id
    A-->>M: run + review (null until done)
    M-->>C: status + findings (running → hint: poll in ~15 s)
  end
```

The API's global rate limit (120 requests/min) and the review limit (10/min) still apply,
so poll about every 15 s rather than in a tight loop.

### `get_conventions`

| Input | Type | Default |
|-------|------|---------|
| `repo` (`owner/name`) or `repo_id` (uuid) | exactly one | — |
| `status` | `accepted` \| `pending` \| `rejected` \| `all` | `accepted` |
| `limit` | integer 1–100 | `30` |
| `include_evidence` | boolean | `false` (omits `evidence_snippet` and line range) |

Resolves the repo through `GET /repos`, then reads `GET /repos/:id/conventions`. Returns
`{ repo, last_run, counts, conventions, truncated }` plus `hint`. It never triggers
extraction: with no conventions and no previous extraction run, `hint` tells you to run
extraction from the repo's Conventions page in DevDigest. An unknown repo returns an
error listing up to 10 available `full_name` values.

### `get_blast_radius`

Returns the same blast map as the Overview "Blast radius" block, from
`GET /pulls/:id/blast` (a projection of the repo-intel index, no LLM). Arguments: the PR
selector (see above) and `limit` (1–100, default 20 changed symbols, highest impact
first). The result is `{ pr_id, repo, summary, degraded, reason, stats, limits,
symbols: [{ symbol, callers: ["file:line name"], endpoints, crons }], truncated, hint? }`.
When the index is incomplete, `degraded` is `true`, `reason` says why and `hint` suggests
a resync. An unknown PR returns an error. Symbol, caller and endpoint names come from
repository code: treat them as data (`mcp/src/tools/get-blast-radius.ts`).

## Errors

Expected failures are returned as a tool result with `isError: true` and an actionable
message, so the model can correct itself. Examples:

- bad or missing arguments, conflicting selectors (the SDK validates against the JSON
  Schema, and each handler re-validates);
- API not reachable — "Start it with ./scripts/dev.sh and retry";
- request timeout (`DEVDIGEST_MCP_TIMEOUT_MS`);
- HTTP 429 — "Rate limited … retry in a minute";
- other API errors, rendered as `<code>: <message>` (5xx include the status), cut to 300
  characters;
- PR not imported, repo or agent not found.

Unexpected exceptions return a generic "Internal error" message; details go to stderr only
(`mcp/src/server.ts:35-43`, `mcp/src/api-client.ts`).

## Server routes it depends on

Two read-only routes were added to the API for this package (see the API map in
[`server/README.md`](../server/README.md)):

- `GET /runs/:id` → `{ run, review }` — one run in any status, plus its review once done
  (`server/src/modules/reviews/routes.ts:121-129`).
- `GET /pulls/lookup?repo=owner/name&number=N` → `PrRef` of an imported PR, or 404
  (`server/src/modules/pulls/routes.ts:173-188`, `server/src/modules/pulls/repository.ts:12`).

Contracts: `server/src/vendor/shared/contracts/mcp-lookups.ts` (mirrored under
`client/src/vendor/shared/`). Both routes are workspace-scoped and return persisted data
only.

## Security notes

- **Finding and convention text is untrusted.** It is LLM output derived from PR and repo
  content. The server `instructions` and tool descriptions tell the model to treat it as
  data, and the adapter never acts on it. Do the same in any client you build.
- **stdout is the protocol.** All logging goes to stderr (`mcp/src/log.ts`); never print
  to stdout. Logs never include env values or response bodies.
- **No GitHub calls.** The adapter never calls the GitHub-syncing routes
  `GET /repos/:id/pulls` or `GET /pulls/:id`, so it cannot import or overwrite PR data.
- **Loopback only.** `DEVDIGEST_API_URL` is rejected unless it is `http:` to a loopback
  host.
- **`run_agent_on_pr` costs money.** It starts an LLM review; the server's rate limit
  stays in force.

## Testing

```sh
cd mcp && npm test            # vitest, hermetic: no stack, Docker or network
cd mcp && npm run typecheck   # needs server/node_modules (see CLAUDE.md)
./scripts/gates.sh mcp        # both gates, cached by code hash
```

Tests (`mcp/test/`) are unit tests (`config`, `api-client`, `resolve`, `format`) plus
in-memory MCP client/server pairs (`server.test.ts`, `tools.test.ts`) where HTTP is a
fake `fetch`. CI: `.github/workflows/mcp.yml`.

### Manual smoke with the MCP Inspector

With the stack running, from the repo root (the Inspector asks for a recent Node; the
plan targets ≥ 22.23.4):

```sh
npx @modelcontextprotocol/inspector --cli node mcp/src/index.ts --method tools/list
npx @modelcontextprotocol/inspector --cli node mcp/src/index.ts --method tools/call --tool-name list_agents
```
