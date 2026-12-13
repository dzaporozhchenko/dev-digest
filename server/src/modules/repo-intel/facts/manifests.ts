import type { ManifestEcosystem, ManifestFact } from '../types.js';
import { GRADLE_PREFIX, MANIFEST_DEPS_MAX, MANIFEST_NAMES, STACK_MARKERS } from './constants.js';

function basename(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? path : path.slice(i + 1);
}

/** Ecosystem for a manifest file name, or null when it is not an allowlisted manifest. */
export function manifestEcosystem(path: string): ManifestEcosystem | null {
  const base = basename(path);
  if (base in MANIFEST_NAMES) return MANIFEST_NAMES[base] ?? null;
  if (base.startsWith(GRADLE_PREFIX)) return 'java';
  return null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function parseJsonManifest(text: string, scriptsKey: boolean, depKeys: string[]) {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return { name: null, description: null, deps: [] as string[], scripts: {} as Record<string, string> };
  }
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const deps: string[] = [];
  for (const k of depKeys) {
    const d = o[k];
    if (d && typeof d === 'object') deps.push(...Object.keys(d as object));
  }
  const scripts: Record<string, string> = {};
  const sc = o.scripts;
  if (scriptsKey && sc && typeof sc === 'object') {
    for (const [k, v] of Object.entries(sc as Record<string, unknown>)) {
      if (typeof v === 'string') scripts[k] = v;
      else if (Array.isArray(v)) scripts[k] = v.filter((x) => typeof x === 'string').join(' && ');
    }
  }
  return { name: str(o.name), description: str(o.description), deps, scripts };
}

/** Value of the first `key = "value"` line (TOML, best-effort). */
function tomlString(text: string, key: string): string | null {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']*)["']`, 'm').exec(text);
  return m ? str(m[1]) : null;
}

/** Keys under a `[section]` header up to the next header (TOML, best-effort). */
function tomlSectionKeys(text: string, section: string): string[] {
  const re = new RegExp(`^\\[${section.replace(/[.]/g, '\\.')}\\]\\s*$([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm');
  const body = re.exec(text)?.[1] ?? '';
  const keys: string[] = [];
  for (const line of body.split('\n')) {
    const m = /^\s*([A-Za-z0-9_.-]+)\s*=/.exec(line);
    if (m && m[1]) keys.push(m[1]);
  }
  return keys;
}

function parsePyproject(text: string) {
  const name = tomlString(text, 'name');
  const description = tomlString(text, 'description');
  const deps = tomlSectionKeys(text, 'tool.poetry.dependencies').filter((k) => k !== 'python');
  const arr = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(text)?.[1];
  if (arr) {
    for (const m of arr.matchAll(/["']([A-Za-z0-9_.-]+)/g)) if (m[1]) deps.push(m[1]);
  }
  const scripts: Record<string, string> = {};
  for (const k of tomlSectionKeys(text, 'project.scripts')) {
    scripts[k] = tomlString(text, k) ?? k;
  }
  return { name, description, deps, scripts };
}

function parseGoMod(text: string) {
  const name = /^\s*module\s+(\S+)/m.exec(text)?.[1] ?? null;
  const deps: string[] = [];
  const block = /^\s*require\s*\(([\s\S]*?)\)/m.exec(text)?.[1] ?? '';
  for (const line of block.split('\n')) {
    const m = /^\s*(\S+)\s+v\S+/.exec(line);
    if (m && m[1]) deps.push(m[1]);
  }
  for (const m of text.matchAll(/^\s*require\s+(\S+)\s+v\S+/gm)) if (m[1]) deps.push(m[1]);
  return { name, description: null, deps, scripts: {} };
}

function parseCargo(text: string) {
  return {
    name: tomlString(text, 'name'),
    description: tomlString(text, 'description'),
    deps: tomlSectionKeys(text, 'dependencies'),
    scripts: {} as Record<string, string>,
  };
}

function parsePom(text: string) {
  const noParent = text.replace(/<parent>[\s\S]*?<\/parent>/g, '');
  const noDeps = noParent.replace(/<dependencies>[\s\S]*?<\/dependencies>/g, '');
  const name = /<artifactId>([^<]+)<\/artifactId>/.exec(noDeps)?.[1] ?? null;
  const description = /<description>([^<]+)<\/description>/.exec(noDeps)?.[1] ?? null;
  const deps: string[] = [];
  const block = /<dependencies>([\s\S]*?)<\/dependencies>/.exec(noParent)?.[1] ?? '';
  for (const m of block.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)) if (m[1]) deps.push(m[1].trim());
  return { name: str(name), description: str(description), deps, scripts: {} as Record<string, string> };
}

function parseGradle(text: string) {
  const deps: string[] = [];
  for (const m of text.matchAll(
    /^\s*(?:implementation|api|compileOnly|runtimeOnly|testImplementation|kapt|classpath)\s*\(?\s*["']([^"':]+:[^"':]+)(?::[^"']*)?["']/gm,
  )) {
    if (m[1]) deps.push(m[1]);
  }
  return { name: null, description: null, deps, scripts: {} as Record<string, string> };
}

function parseGemfile(text: string) {
  const deps: string[] = [];
  for (const m of text.matchAll(/^\s*gem\s+["']([^"']+)["']/gm)) if (m[1]) deps.push(m[1]);
  return { name: null, description: null, deps, scripts: {} as Record<string, string> };
}

/**
 * Parse one allowlisted manifest (best-effort; never throws). `text` may be a
 * byte-capped head, so a truncated JSON simply yields empty fields.
 */
export function parseManifest(path: string, text: string): ManifestFact | null {
  const ecosystem = manifestEcosystem(path);
  if (!ecosystem) return null;
  const base = basename(path);
  let r: { name: string | null; description: string | null; deps: string[]; scripts: Record<string, string> };
  try {
    if (base === 'package.json') {
      r = parseJsonManifest(text, true, ['dependencies', 'devDependencies']);
    } else if (base === 'composer.json') {
      r = parseJsonManifest(text, true, ['require', 'require-dev']);
    } else if (base === 'pyproject.toml') r = parsePyproject(text);
    else if (base === 'go.mod') r = parseGoMod(text);
    else if (base === 'Cargo.toml') r = parseCargo(text);
    else if (base === 'pom.xml') r = parsePom(text);
    else if (base === 'Gemfile') r = parseGemfile(text);
    else r = parseGradle(text);
  } catch {
    r = { name: null, description: null, deps: [], scripts: {} };
  }
  return {
    path,
    ecosystem,
    name: r.name,
    description: r.description,
    deps: [...new Set(r.deps)].slice(0, MANIFEST_DEPS_MAX),
    scripts: r.scripts,
  };
}

/** Union stack labels across manifests: ecosystem language first, then frameworks. */
export function stackFrom(manifests: ManifestFact[]): string[] {
  const out: string[] = [];
  const add = (s: string | undefined) => {
    if (s && !out.includes(s)) out.push(s);
  };
  for (const m of manifests) add(STACK_MARKERS.ecosystems[m.ecosystem]);
  for (const m of manifests) {
    for (const d of m.deps) {
      const label = Object.hasOwn(STACK_MARKERS.deps, d) ? STACK_MARKERS.deps[d] : undefined;
      add(label);
    }
  }
  return out;
}

/**
 * Variable NAMES from a `.env.example`-style file. Trims, accepts an optional
 * `export `, names `[A-Za-z_]\w*`, tolerates `FOO = x`; skips comments/blank
 * lines. Values are never returned (AC-16).
 */
export function envKeysFrom(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_]\w*)\s*=/.exec(line);
    if (m && m[1] && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}
