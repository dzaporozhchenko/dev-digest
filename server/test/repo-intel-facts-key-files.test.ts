import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listLayout } from '../src/modules/repo-intel/facts/layout.js';
import type { Layout, ListerFs } from '../src/modules/repo-intel/facts/layout.js';
import { readKeyFiles } from '../src/modules/repo-intel/facts/key-files.js';
import type { HeadReader } from '../src/modules/repo-intel/facts/key-files.js';
import { readContainedFileHead } from '../src/platform/contained-read.js';

function layoutOf(over: Partial<Layout['candidates']>): Layout {
  return {
    structure: [],
    structureTotal: 0,
    packageRoots: [],
    candidates: { manifests: [], lockfiles: [], readme: [], envExample: [], compose: [], makefile: [], ci: [], ...over },
    listing: { entries: 0, truncated: false },
  };
}

describe('readKeyFiles (fake reader / FS-spy)', () => {
  it('reads only allowlisted paths within caps; lockfiles and .env are never read', async () => {
    const reads: Array<{ rel: string; cap: number }> = [];
    const reader: HeadReader = async (_r, rel, cap) => {
      reads.push({ rel, cap });
      return rel.endsWith('package.json') ? '{"name":"x"}' : 'A=1\nB=2';
    };
    const layout = layoutOf({
      manifests: ['package.json'],
      lockfiles: ['pnpm-lock.yaml'],
      readme: ['README.md'],
      envExample: ['.env.example', '.env'],
      compose: ['compose.yaml'],
      makefile: ['Makefile'],
      ci: ['.github/workflows/a.yml', '.github/workflows/b.yml', '.github/workflows/c.yml', '.github/workflows/d.yml'],
    });
    const kf = await readKeyFiles('/r', layout, reader);
    const allow = new Set(['package.json', 'README.md', '.env.example', 'compose.yaml', 'Makefile', '.github/workflows/a.yml', '.github/workflows/b.yml', '.github/workflows/c.yml']);
    expect(reads.every((r) => allow.has(r.rel))).toBe(true);
    expect(reads.find((r) => r.rel === 'package.json')?.cap).toBe(8 * 1024);
    expect(reads.filter((r) => r.rel !== 'package.json').every((r) => r.cap <= 4 * 1024)).toBe(true);
    expect(kf.lockfiles).toEqual(['pnpm-lock.yaml']);
    expect(kf.envKeys).toEqual(['A', 'B']);
    expect(kf.ci).toHaveLength(3);
    expect(kf.truncated).toBe(true); // 4 CI files, 3 read
  });

  it('manifests: 14 -> 10 (root first, then shallowest), truncated, total recorded', async () => {
    const paths = ['package.json'];
    for (let i = 0; i < 13; i++) paths.push(i % 2 ? `pkgs/p${i}/package.json` : `apps/deep/a${i}/package.json`);
    const reads: string[] = [];
    const kf = await readKeyFiles('/r', layoutOf({ manifests: paths }), async (_r, rel) => {
      reads.push(rel);
      return '{"name":"n"}';
    });
    expect(kf.manifests).toHaveLength(10);
    expect(kf.manifestsTotal).toBe(14);
    expect(kf.truncated).toBe(true);
    expect(reads[0]).toBe('package.json');
    const depths = reads.map((p) => p.split('/').length);
    expect(depths).toEqual([...depths].sort((a, b) => a - b));
  });

  it('total read budget is 64 KB', async () => {
    const manifests = Array.from({ length: 10 }, (_, i) => `d${i}/package.json`);
    const kf = await readKeyFiles('/r', layoutOf({ manifests, readme: ['README.md'] }), async (_r, _rel, cap) => 'x'.repeat(cap));
    expect(kf.bytesRead).toBeLessThanOrEqual(64 * 1024);
  });

  it('listing and content reads are separate: listing never reads content', async () => {
    const lister: string[] = [];
    const fs: ListerFs = {
      async readdir(p) {
        lister.push(p);
        return p === '/r' ? [{ name: 'README.md', isDirectory: false, isSymbolicLink: false }, { name: 'src', isDirectory: true, isSymbolicLink: false }] : [{ name: 'big.ts', isDirectory: false, isSymbolicLink: false }];
      },
    };
    const layout = await listLayout('/r', { fs });
    const contentReads: string[] = [];
    await readKeyFiles('/r', layout, async (_r, rel) => {
      contentReads.push(rel);
      return '# hi';
    });
    expect(lister).toEqual(['/r', '/r/src']);
    expect(contentReads).toEqual(['README.md']); // src/big.ts is never read
  });
});

describe('readKeyFiles (real FS)', () => {
  let base: string;
  let clone: string;
  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-keyfiles-'));
    clone = join(base, 'clone');
    await mkdir(clone, { recursive: true });
    await writeFile(join(base, 'passwd'), 'root:x:0:0\n');
    await symlink(join(base, 'passwd'), join(clone, 'README.md'));
    await writeFile(join(clone, 'package.json'), '{"name":"real"}');
    await writeFile(join(clone, '.env.example'), 'SECRET=abc123\nexport OTHER = zzz\n');
    await writeFile(join(clone, '.env'), 'REAL=topsecret\n');
  });
  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('skips a symlinked README escaping the clone (AC-17); env gives names only (AC-16)', async () => {
    const layout = await listLayout(clone);
    expect(layout.candidates.readme).toEqual([]); // symlink never listed as a file
    const kf = await readKeyFiles(clone, { ...layout, candidates: { ...layout.candidates, readme: ['README.md'] } });
    expect(kf.readmeHead).toBeNull();
    expect(kf.keyFiles).not.toContain('README.md');
    expect(kf.envKeys).toEqual(['SECRET', 'OTHER']);
    expect(JSON.stringify(kf)).not.toMatch(/abc123|zzz|topsecret|root:x/);
    expect(kf.keyFiles).not.toContain('.env');
    expect(kf.manifests[0]?.name).toBe('real');
  });

  it('5 MB README -> head <= 4 KB', async () => {
    await writeFile(join(clone, 'README.md.big'), 'a'.repeat(5 * 1024 * 1024));
    const head = await readContainedFileHead(clone, 'README.md.big', 4 * 1024);
    expect(head).toHaveLength(4 * 1024);
    const kf = await readKeyFiles(clone, layoutOf({ readme: ['README.md.big'] }));
    expect(kf.readmeHead).toHaveLength(4 * 1024);
    expect(kf.bytesRead).toBe(4 * 1024);
  });

  it('readContainedFileHead refuses escapes, dirs, missing', async () => {
    expect(await readContainedFileHead(clone, 'README.md', 100)).toBeNull();
    expect(await readContainedFileHead(clone, '../passwd', 100)).toBeNull();
    expect(await readContainedFileHead(clone, '/etc/passwd', 100)).toBeNull();
    expect(await readContainedFileHead(clone, 'nope', 100)).toBeNull();
  });
});
