import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SimpleGitClient, UnsafeClonePathError } from '../src/adapters/git/simple-git.js';

/**
 * S1 (security hardening) — the adapter's own line of defence:
 * clone paths stay inside cloneDir, and the GitHub token never lands in a
 * clone's `.git/config`.
 */

const GIT = 'git';
const run = (cwd: string, ...args: string[]) =>
  execFileSync(GIT, args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    .toString()
    .trim();

let work: string;
let cloneDir: string;
let upstream: string;

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'dd-git-safety-'));
  cloneDir = join(work, 'clones');
  upstream = join(work, 'upstream');
  await mkdir(upstream);
  run(upstream, 'init', '-q', '-b', 'main');
  run(upstream, 'config', 'user.email', 't@example.com');
  run(upstream, 'config', 'user.name', 't');
  await writeFile(join(upstream, 'README.md'), 'hello\n');
  run(upstream, 'add', '.');
  run(upstream, 'commit', '-q', '-m', 'init');
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

describe('SimpleGitClient.clonePathFor', () => {
  const client = () => new SimpleGitClient('/tmp/dd-clones');

  it('maps owner/name under cloneDir', () => {
    expect(client().clonePathFor({ owner: 'acme', name: 'widgets' })).toBe('/tmp/dd-clones/acme/widgets');
  });

  it.each([
    { owner: '..', name: 'node_modules' },
    { owner: 'acme', name: '..' },
    { owner: '.', name: 'x' },
    { owner: 'a/b', name: 'c' },
    { owner: 'acme', name: '../../etc' },
    { owner: '', name: 'x' },
    { owner: 'acme', name: 'x\0y' },
  ])('throws for %o before touching the filesystem', (ref) => {
    expect(() => client().clonePathFor(ref)).toThrow(UnsafeClonePathError);
  });
});

describe('SimpleGitClient.clone', () => {
  it('clones with a token configured, without writing the token into .git/config', async () => {
    const token = 'ghp_TESTTOKENSHOULDNEVERPERSIST';
    const client = new SimpleGitClient(cloneDir, { getToken: async () => token });
    const { path } = await client.clone({ owner: 'acme', name: 'widgets' }, upstream, { depth: 1 });

    expect(path).toBe(join(cloneDir, 'acme', 'widgets'));
    expect(await readFile(join(path, 'README.md'), 'utf8')).toBe('hello\n');
    const config = await readFile(join(path, '.git', 'config'), 'utf8');
    expect(config).not.toContain(token);
    expect(config).not.toContain('extraHeader');
    expect(config).not.toContain('Authorization');
  });

  it('scrubs a PAT left in origin by a pre-S1 clone on the next fetch', async () => {
    const dest = join(cloneDir, 'legacy', 'repo');
    await mkdir(join(cloneDir, 'legacy'), { recursive: true });
    run(work, 'clone', '-q', upstream, dest);
    run(dest, 'remote', 'set-url', 'origin', 'https://x-access-token:ghp_OLD@github.com/legacy/repo.git');

    const client = new SimpleGitClient(cloneDir);
    // The fetch itself targets github.com and fails offline / without the
    // repo — the scrub must already have happened before that.
    await client.clone({ owner: 'legacy', name: 'repo' }, 'unused').catch(() => undefined);

    expect(run(dest, 'remote', 'get-url', 'origin')).toBe('https://github.com/legacy/repo.git');
  });

  it('never removes anything outside cloneDir for a traversal ref', async () => {
    const sentinel = join(work, 'sentinel');
    await mkdir(sentinel);
    const client = new SimpleGitClient(cloneDir);
    await expect(client.clone({ owner: '..', name: 'sentinel' }, upstream)).rejects.toThrow(UnsafeClonePathError);
    await expect(access(sentinel)).resolves.toBeUndefined();
  });
});

describe('SimpleGitClient.readFileAt', () => {
  let sha: string;
  let client: SimpleGitClient;
  const repo = { owner: 'acme', name: 'readat' };

  beforeAll(async () => {
    const src = join(work, 'readat-src');
    await mkdir(join(src, 'docs'), { recursive: true });
    run(work, 'init', '-q', '-b', 'main', src);
    run(src, 'config', 'user.email', 't@example.com');
    run(src, 'config', 'user.name', 't');
    await writeFile(join(src, 'docs', 'plan.md'), '# Plan\nship it\n');
    await writeFile(join(src, 'big.md'), 'x'.repeat(5000));
    await writeFile(join(src, 'bin.md'), Buffer.from([0x23, 0x00, 0x41]));
    await writeFile(join(src, 'secret.txt'), 'TOP SECRET');
    // a committed symlink pointing outside the repo
    const { symlink } = await import('node:fs/promises');
    await symlink('/etc/hosts', join(src, 'link.md'));
    run(src, 'add', '.');
    run(src, 'commit', '-q', '-m', 'init');
    sha = run(src, 'rev-parse', 'HEAD');
    client = new SimpleGitClient(cloneDir);
    await client.clone(repo, src, { depth: 1 });
  });

  it('reads a regular blob at the given commit', async () => {
    expect(await client.readFileAt(repo, sha, 'docs/plan.md', 1000)).toBe('# Plan\nship it\n');
    expect(await client.readFileAt(repo, sha.slice(0, 8), './docs//plan.md', 1000)).toBe(
      '# Plan\nship it\n',
    );
  });

  it('refuses a symlink blob (mode 120000)', async () => {
    expect(await client.readFileAt(repo, sha, 'link.md', 1000)).toBeNull();
  });

  it('refuses directories, missing files and binary content', async () => {
    expect(await client.readFileAt(repo, sha, 'docs', 1000)).toBeNull();
    expect(await client.readFileAt(repo, sha, 'nope.md', 1000)).toBeNull();
    expect(await client.readFileAt(repo, sha, 'bin.md', 1000)).toBeNull();
  });

  it('enforces the size cap', async () => {
    expect(await client.readFileAt(repo, sha, 'big.md', 4999)).toBeNull();
    expect((await client.readFileAt(repo, sha, 'big.md', 5000))?.length).toBe(5000);
  });

  it.each(['../secret.txt', '/etc/passwd', 'docs/../../x', '.git/config', 'a\\b', ''])(
    'rejects unsafe path %j',
    async (p) => {
      expect(await client.readFileAt(repo, sha, p, 1000)).toBeNull();
    },
  );

  it.each(['main', 'HEAD', `${sha}:docs/plan.md`, '--help', 'zzzzzzz', 'abc'])(
    'rejects non-sha ref %j',
    async (ref) => {
      expect(await client.readFileAt(repo, ref, 'docs/plan.md', 1000)).toBeNull();
    },
  );

  it('returns null (not throws) for an unknown commit', async () => {
    expect(await client.readFileAt(repo, 'deadbeefdeadbeef', 'docs/plan.md', 1000)).toBeNull();
  });
});
