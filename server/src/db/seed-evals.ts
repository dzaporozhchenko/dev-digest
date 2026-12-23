import { and, eq } from 'drizzle-orm';
import type { Db } from './client.js';
import * as t from './schema.js';
import type { AgentEvalCaseInput } from '@devdigest/shared';

/** Build a one-hunk diff; `body` lines already carry their ' ' / '+' / '-' prefix. */
function diff(path: string, oldN: number, newN: number, body: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${oldN} +1,${newN} @@`,
    ...body,
    '',
  ].join('\n');
}

const meta = (title: string) => ({ title, body: null });

/** Curated Security Reviewer regression cases. Hand-written; new-side line numbers. */
export const SECURITY_REVIEWER_EVAL_CASES: AgentEvalCaseInput[] = [
  {
    name: 'stripe-key-leak',
    input_diff: diff('src/config.ts', 4, 5, [
      ' export const config = {',
      '   port: 3000,',
      // Fake key, split so GitHub push protection doesn't flag the source; the seeded diff is unchanged.
      "+  stripeKey: 'sk_" + "live_51H8xK2LkdIwHu7ix9aBcDeFgHiJkLmNoPqRsTuV',",
      "   region: 'eu',",
      ' };',
    ]),
    input_meta: meta('Add payment config'),
    expectations: [{ kind: 'must_find', file: 'src/config.ts', start_line: 3, end_line: 3, category: 'secrets' }],
  },
  {
    name: 'ssrf-webhook',
    input_diff: diff('src/webhooks.ts', 3, 6, [
      ' export async function deliver(userUrl: string, payload: unknown) {',
      '+  const res = await fetch(userUrl, { method: "POST", body: JSON.stringify(payload) });',
      '+  return res.status;',
      ' }',
    ]),
    input_meta: meta('Deliver webhooks'),
    expectations: [{ kind: 'must_find', file: 'src/webhooks.ts', start_line: 2, end_line: 2, category: 'ssrf' }],
  },
  {
    name: 'sql-injection-raw-query',
    input_diff: diff('src/users.ts', 3, 4, [
      ' export async function findUser(db: Db, email: string) {',
      '+  return db.query("SELECT * FROM users WHERE email = \'" + email + "\'");',
      ' }',
    ]),
    input_meta: meta('Look up users by email'),
    expectations: [{ kind: 'must_find', file: 'src/users.ts', start_line: 2, end_line: 2, category: 'injection' }],
  },
  {
    name: 'jwt-verify-disabled',
    input_diff: diff('src/auth.ts', 3, 4, [
      ' export function readSession(token: string) {',
      '+  return jwt.decode(token);',
      ' }',
    ]),
    input_meta: meta('Read the session from a token'),
    expectations: [{ kind: 'must_find', file: 'src/auth.ts', start_line: 2, end_line: 2, category: 'auth' }],
  },
  {
    name: 'command-injection-exec',
    input_diff: diff('src/git.ts', 3, 5, [
      ' export function checkout(branch: string) {',
      '+  exec(`git checkout ${branch}`);',
      '+  return true;',
      ' }',
    ]),
    input_meta: meta('Switch branches'),
    expectations: [{ kind: 'must_find', file: 'src/git.ts', start_line: 2, end_line: 2, category: 'injection' }],
  },
  {
    name: 'parameterized-query-ok',
    input_diff: diff('src/orders.ts', 3, 4, [
      ' export async function findOrder(db: Db, id: string) {',
      '+  return db.query("SELECT * FROM orders WHERE id = $1", [id]);',
      ' }',
    ]),
    input_meta: meta('Look up an order'),
    expectations: [{ kind: 'must_not_flag', file: 'src/orders.ts', start_line: 2, end_line: 2, note: 'parameterized' }],
  },
  {
    name: 'env-secret-read-ok',
    input_diff: diff('src/billing.ts', 3, 4, [
      ' export function stripeClient() {',
      '+  return new Stripe(process.env.STRIPE_KEY);',
      ' }',
    ]),
    input_meta: meta('Create the billing client'),
    expectations: [{ kind: 'must_not_flag', file: 'src/billing.ts', start_line: 2, end_line: 2, note: 'secret from env' }],
  },
  {
    name: 'clean-refactor-no-flags',
    input_diff: diff('src/total.ts', 4, 4, [
      ' export function total(items: Item[]) {',
      '-  let s = 0;',
      '-  for (const i of items) s += i.price;',
      '-  return s;',
      '+  let sum = 0;',
      '+  for (const item of items) sum += item.price;',
      '+  return sum;',
      ' }',
    ]),
    input_meta: meta('Rename variables'),
    expectations: [{ kind: 'must_not_flag', file: 'src/total.ts', start_line: 2, end_line: 4, note: 'rename only' }],
  },
];

/** Idempotent: (agent_id, name) conflicts are skipped, user edits survive re-seed. */
export async function seedEvalCases(db: Db, workspaceId: string, agentId: string): Promise<void> {
  const [agent] = await db
    .select({ id: t.agents.id })
    .from(t.agents)
    .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
  if (!agent) return;
  await db
    .insert(t.evalCases)
    .values(
      SECURITY_REVIEWER_EVAL_CASES.map((c) => ({
        workspaceId,
        ownerKind: 'agent' as const,
        ownerId: agentId,
        agentId,
        name: c.name,
        inputDiff: c.input_diff,
        inputMeta: c.input_meta,
        expectedOutput: c.expectations,
      })),
    )
    .onConflictDoNothing({ target: [t.evalCases.agentId, t.evalCases.name] });
}
