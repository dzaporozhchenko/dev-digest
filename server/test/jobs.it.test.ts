import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { JobRunner } from '../src/platform/jobs.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** JobRunner per-kind overrides: a kind can have its own timeout and retry count. */
d('JobRunner per-kind options (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const jobRow = async (id: string) =>
    (await pg.handle.db.select().from(t.jobs).where(eq(t.jobs.id, id)))[0]!;

  it('a kind timeout overrides the runner default, in both directions', async () => {
    // Runner default is tiny; the "long" kind gets more time and finishes.
    const runner = new JobRunner(pg.handle.db, { timeoutMs: 50, retries: 0 });
    runner.register('long', async () => sleep(150), { timeoutMs: 1_000 });
    runner.register('default', async () => sleep(150));

    const long = await runner.enqueue(workspaceId, 'long', {});
    await long.done;
    expect((await jobRow(long.id)).status).toBe('done');

    const short = await runner.enqueue(workspaceId, 'default', {});
    await expect(short.done).rejects.toThrow('Operation timed out after 50ms');
    expect((await jobRow(short.id)).status).toBe('failed');
  });

  it('a kind with retries: 0 runs its handler once even for a retryable error', async () => {
    const runner = new JobRunner(pg.handle.db, { retries: 2 });
    let calls = 0;
    const fail = async () => {
      calls++;
      throw Object.assign(new Error('upstream 503'), { status: 503 });
    };
    runner.register('once', fail, { retries: 0 });
    const job = await runner.enqueue(workspaceId, 'once', {});
    await expect(job.done).rejects.toThrow('upstream 503');
    expect(calls).toBe(1);
    expect((await jobRow(job.id)).error).toBe('upstream 503');
  });
});
