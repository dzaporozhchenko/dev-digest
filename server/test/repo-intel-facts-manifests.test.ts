import { describe, it, expect } from 'vitest';
import { envKeysFrom, parseManifest, stackFrom } from '../src/modules/repo-intel/facts/manifests.js';

describe('envKeysFrom (AC-16)', () => {
  it('returns names only, never values', () => {
    const keys = envKeysFrom('SECRET=abc123\nexport SECRET2 = abc456\n# C=1\n\n  PADDED = x  \n1BAD=2\nnoequals\n');
    expect(keys).toEqual(['SECRET', 'SECRET2', 'PADDED']);
    expect(JSON.stringify(keys)).not.toContain('abc');
  });
  it('dedupes', () => {
    expect(envKeysFrom('A=1\nA=2')).toEqual(['A']);
  });
});

describe('parseManifest', () => {
  it('package.json: name, deps, scripts', () => {
    const m = parseManifest(
      'package.json',
      JSON.stringify({ name: 'x', description: 'd', dependencies: { next: '1' }, devDependencies: { typescript: '5' }, scripts: { dev: 'next dev' } }),
    );
    expect(m).toMatchObject({ ecosystem: 'node', name: 'x', description: 'd', deps: ['next', 'typescript'], scripts: { dev: 'next dev' } });
    expect(stackFrom([m!])).toEqual(['Node.js', 'Next.js', 'TypeScript']);
  });
  it('truncated JSON degrades to empty fields instead of throwing', () => {
    expect(parseManifest('package.json', '{"name": "x", "dep')).toMatchObject({ name: null, deps: [], scripts: {} });
  });
  it('pyproject (PEP 621 + poetry)', () => {
    const m = parseManifest('pyproject.toml', '[project]\nname = "svc"\ndescription = "d"\ndependencies = ["fastapi>=0.1", "httpx"]\n\n[project.scripts]\nrun = "svc:main"\n');
    expect(m).toMatchObject({ ecosystem: 'python', name: 'svc', deps: ['fastapi', 'httpx'], scripts: { run: 'svc:main' } });
    const p = parseManifest('pyproject.toml', '[tool.poetry]\nname = "p"\n\n[tool.poetry.dependencies]\npython = "^3.11"\ndjango = "^5"\n');
    expect(p?.deps).toEqual(['django']);
  });
  it('go.mod, Cargo.toml, pom.xml, gradle, Gemfile, composer.json', () => {
    expect(parseManifest('go.mod', 'module example.com/m\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.0\n)\n')).toMatchObject({ ecosystem: 'go', name: 'example.com/m', deps: ['github.com/gin-gonic/gin'] });
    expect(parseManifest('Cargo.toml', '[package]\nname = "c"\n\n[dependencies]\ntokio = "1"\n')).toMatchObject({ ecosystem: 'rust', name: 'c', deps: ['tokio'] });
    expect(parseManifest('pom.xml', '<project><parent><artifactId>p</artifactId></parent><artifactId>app</artifactId><dependencies><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>')).toMatchObject({ ecosystem: 'java', name: 'app', deps: ['spring-boot-starter-web'] });
    expect(parseManifest('app/build.gradle.kts', 'dependencies {\n  implementation("org.x:lib:1.0")\n}\n')).toMatchObject({ ecosystem: 'java', deps: ['org.x:lib'] });
    expect(parseManifest('Gemfile', "gem 'rails'\ngem \"pg\"\n")).toMatchObject({ ecosystem: 'ruby', deps: ['rails', 'pg'] });
    expect(parseManifest('composer.json', '{"name":"a/b","require":{"laravel/framework":"1"},"scripts":{"test":"phpunit"}}')).toMatchObject({ ecosystem: 'php', deps: ['laravel/framework'], scripts: { test: 'phpunit' } });
  });
  it('rejects non-allowlisted names', () => {
    expect(parseManifest('.env', 'A=1')).toBeNull();
    expect(parseManifest('src/foo.ts', '')).toBeNull();
  });
});
