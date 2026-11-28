import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSkillUpload, pickSkillEntry, slugify } from '../src/modules/skills/import.js';
import { skillPromptBlock } from '../src/modules/reviews/helpers.js';
import { ValidationError } from '../src/platform/errors.js';
import { IMPORT_MAX_ENTRIES } from '../src/modules/skills/constants.js';
import { SKILL_BODY_MAX, SKILL_DESCRIPTION_MAX } from '@devdigest/shared';
import { decodedBase64Length } from '../src/modules/skills/helpers.js';

const SKILL_MD = `---
name: flaky-guard
description: Flag tests that depend on wall-clock time.
type: rubric
---

# Flaky guard

Use fake timers.`;

const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

describe('parseSkillUpload — markdown', () => {
  it('reads frontmatter name/description/type and strips it from the body', () => {
    const p = parseSkillUpload('whatever.md', strToU8(SKILL_MD));
    expect(p).toMatchObject({
      name: 'flaky-guard',
      description: 'Flag tests that depend on wall-clock time.',
      type: 'rubric',
      source_file: 'whatever.md',
      ignored_files: [],
      warnings: [],
    });
    expect(p.body.startsWith('# Flaky guard')).toBe(true);
    expect(p.body).not.toContain('---');
  });

  it('without frontmatter: name from the H1, description drafted from the body with a warning', () => {
    const p = parseSkillUpload('x.md', strToU8('# PR Quality Rubric\n\nCheck tests exist.\n'));
    expect(p.name).toBe('pr-quality-rubric');
    expect(p.description).toBe('Check tests exist.');
    expect(p.type).toBe('custom');
    expect(p.warnings.join(' ')).toMatch(/directive/);
  });

  it('unknown type falls back to custom with a warning', () => {
    const p = parseSkillUpload('a.md', strToU8('---\nname: a\ndescription: d\ntype: magic\n---\nbody'));
    expect(p.type).toBe('custom');
    expect(p.warnings.join(' ')).toMatch(/magic/);
  });

  it('accepts a body of exactly SKILL_BODY_MAX characters and rejects one longer', () => {
    const md = (body: string) => strToU8(`---\nname: big\ndescription: d\n---\n${body}`);
    expect(parseSkillUpload('a.md', md('x'.repeat(SKILL_BODY_MAX))).body).toHaveLength(SKILL_BODY_MAX);
    expect(() => parseSkillUpload('a.md', md('x'.repeat(SKILL_BODY_MAX + 1)))).toThrow(
      new RegExp(`longer than ${SKILL_BODY_MAX} characters`),
    );
  });

  it('cuts an over-long frontmatter description to SKILL_DESCRIPTION_MAX with a warning', () => {
    const long = 'd'.repeat(SKILL_DESCRIPTION_MAX + 50);
    const p = parseSkillUpload('a.md', strToU8(`---\nname: a\ndescription: ${long}\n---\nbody`));
    expect(p.description).toBe('d'.repeat(SKILL_DESCRIPTION_MAX));
    expect(p.warnings).toContain(`The description was cut to ${SKILL_DESCRIPTION_MAX} characters.`);

    const exact = 'e'.repeat(SKILL_DESCRIPTION_MAX);
    const q = parseSkillUpload('a.md', strToU8(`---\nname: a\ndescription: ${exact}\n---\nbody`));
    expect(q.description).toBe(exact);
    expect(q.warnings.join(' ')).not.toMatch(/was cut/);
  });

  it('rejects unsupported extensions, empty files and empty bodies', () => {
    expect(() => parseSkillUpload('a.txt', strToU8('x'))).toThrow(ValidationError);
    expect(() => parseSkillUpload('a.md', new Uint8Array())).toThrow(/empty/);
    expect(() => parseSkillUpload('a.md', strToU8('---\nname: a\n---\n  \n'))).toThrow(/no body/);
  });
});

describe('parseSkillUpload — zip', () => {
  it('takes SKILL.md from a top-level folder and lists every other file as ignored', () => {
    const data = zip({
      'flaky/SKILL.md': SKILL_MD,
      'flaky/scripts/install.sh': 'rm -rf /',
      'flaky/references/extra.md': '# extra',
      'flaky/bin/tool.exe': 'MZ',
    });
    const p = parseSkillUpload('flaky.zip', data);
    expect(p.name).toBe('flaky-guard');
    expect(p.source_file).toBe('flaky/SKILL.md');
    expect(p.ignored_files).toEqual([
      'flaky/bin/tool.exe',
      'flaky/references/extra.md',
      'flaky/scripts/install.sh',
    ]);
    expect(p.body).not.toContain('rm -rf');
    expect(p.warnings.some((w) => /2 executable file\(s\)/.test(w))).toBe(true);
    expect(p.warnings.some((w) => /other markdown/.test(w))).toBe(true);
  });

  it('names a frontmatter-less SKILL.md from its H1, else its folder', () => {
    expect(parseSkillUpload('z.zip', zip({ 'my-skill/SKILL.md': 'Just a body.' })).name).toBe('my-skill');
  });

  it('rejects path traversal and absolute paths', () => {
    expect(() => parseSkillUpload('e.zip', zip({ '../evil.md': SKILL_MD }))).toThrow(/unsafe path/);
    expect(() => parseSkillUpload('e.zip', zip({ '/etc/evil.md': SKILL_MD }))).toThrow(/unsafe path/);
  });

  it('rejects an archive with more than IMPORT_MAX_ENTRIES files', () => {
    const files: Record<string, string> = { 'SKILL.md': SKILL_MD };
    for (let i = 0; i < IMPORT_MAX_ENTRIES; i++) files[`refs/f${i}.txt`] = 'x';
    expect(() => parseSkillUpload('big.zip', zip(files))).toThrow(
      new RegExp(`more than ${IMPORT_MAX_ENTRIES} files`),
    );
    // exactly at the cap is fine
    delete files[`refs/f${IMPORT_MAX_ENTRIES - 1}.txt`];
    expect(parseSkillUpload('ok.zip', zip(files)).name).toBe('flaky-guard');
  });

  it('rejects an archive that is not a zip', () => {
    expect(() => parseSkillUpload('bad.zip', strToU8('not a zip'))).toThrow(/zip archive/);
  });

  it('parses the shipped sample (docs/skill-samples) and ignores its script', () => {
    const path = fileURLToPath(
      new URL('../../docs/skill-samples/api-versioning-policy.zip', import.meta.url),
    );
    const p = parseSkillUpload('api-versioning-policy.zip', new Uint8Array(readFileSync(path)));
    expect(p.name).toBe('api-versioning-policy');
    expect(p.type).toBe('convention');
    expect(p.ignored_files).toEqual(['api-versioning-policy/scripts/install.sh']);
    expect(p.body).not.toContain('MUST NEVER RUN');
  });
});

describe('decodedBase64Length', () => {
  it('matches the real decoded size for every padding variant', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 1000]) {
      const b64 = Buffer.alloc(n, 7).toString('base64');
      expect(decodedBase64Length(b64)).toBe(n);
    }
  });
});

describe('pickSkillEntry', () => {
  it('prefers the shallowest SKILL.md, else the single markdown file', () => {
    expect(pickSkillEntry(['a/SKILL.md', 'SKILL.md'])).toBe('SKILL.md');
    expect(pickSkillEntry(['notes.md', 'x.sh'])).toBe('notes.md');
  });
  it('errors when ambiguous or empty', () => {
    expect(() => pickSkillEntry(['a.md', 'b.md'])).toThrow(/several markdown/);
    expect(() => pickSkillEntry(['x.sh'])).toThrow(/no markdown/);
  });
});

describe('slugify / skillPromptBlock', () => {
  it('slugifies to kebab-case', () => {
    expect(slugify('  Hello, World! v2 ')).toBe('hello-world-v2');
  });
  it('renders one sub-headed block per skill with the description first', () => {
    expect(skillPromptBlock({ name: 'a', description: ' Do X. ', body: ' body \n' })).toBe(
      '### Skill: a\n> Do X.\n\nbody',
    );
  });
});
