import { unzipSync } from 'fflate';
import { parse as parseYaml } from 'yaml';
import {
  SKILL_BODY_MAX,
  SKILL_DESCRIPTION_MAX,
  SKILL_NAME_MAX,
  SkillType,
  type SkillImportPreview,
} from '@devdigest/shared';
import { ValidationError } from '../../platform/errors.js';
import {
  EXECUTABLE_EXTENSIONS,
  IMPORT_DESCRIPTION_FALLBACK_CHARS,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ENTRIES,
  IMPORT_MAX_UNCOMPRESSED_BYTES,
  SKILL_ENTRY_FILE,
} from './constants.js';

/**
 * Skill import parser — pure (no I/O, no DB). Turns an uploaded `.md` or `.zip`
 * into a SkillImportPreview for the user to review.
 *
 * Trust model: an imported skill is somebody else's instructions that will land
 * in an agent's prompt. So the parser only ever extracts the markdown core
 * (frontmatter + body). Everything else in an archive — scripts, binaries,
 * extra references — is listed in `ignored_files` and never decompressed,
 * written to disk, stored, or executed. Nothing is persisted here.
 */

interface Frontmatter {
  name?: unknown;
  description?: unknown;
  type?: unknown;
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export function parseSkillUpload(filename: string, bytes: Uint8Array): SkillImportPreview {
  if (bytes.byteLength === 0) throw new ValidationError('The uploaded file is empty');
  if (bytes.byteLength > IMPORT_MAX_BYTES) {
    throw new ValidationError(`The upload is larger than ${IMPORT_MAX_BYTES / 1024 / 1024} MB`);
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return parseMarkdown(baseName(filename), decodeUtf8(bytes), [], []);
  }
  if (lower.endsWith('.zip')) return parseZip(filename, bytes);
  throw new ValidationError('Upload a .md file or a .zip archive');
}

function parseZip(filename: string, bytes: Uint8Array): SkillImportPreview {
  const entries: { name: string; size: number }[] = [];
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    // The filter sees every entry BEFORE inflation; only markdown files under the
    // size cap are inflated at all. Everything else is just a name in a list.
    files = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith('/')) return false; // directory entry
        assertSafePath(f.name);
        entries.push({ name: f.name, size: f.originalSize });
        total += f.originalSize;
        if (entries.length > IMPORT_MAX_ENTRIES) {
          throw new ValidationError(`The archive has more than ${IMPORT_MAX_ENTRIES} files`);
        }
        if (total > IMPORT_MAX_UNCOMPRESSED_BYTES) {
          throw new ValidationError('The archive is too large once uncompressed');
        }
        return isMarkdown(f.name) && f.originalSize <= SKILL_BODY_MAX * 4;
      },
    });
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError(`Could not read ${filename} as a zip archive`);
  }

  const entry = pickSkillEntry(entries.map((e) => e.name));
  const ignored = entries.map((e) => e.name).filter((n) => n !== entry).sort();
  const warnings: string[] = [];
  const executables = ignored.filter(isExecutable);
  if (executables.length > 0) {
    warnings.push(
      `${executables.length} executable file(s) in the archive were ignored — they are never run or stored.`,
    );
  }
  const otherMd = ignored.filter(isMarkdown);
  if (otherMd.length > 0) {
    warnings.push(
      `${otherMd.length} other markdown file(s) were not imported; only ${entry} becomes the skill body.`,
    );
  }
  const data = files[entry];
  if (!data) throw new ValidationError(`${entry} is too large to import`);
  return parseMarkdown(fallbackNameFor(entry, filename), decodeUtf8(data), ignored, warnings, entry);
}

/**
 * Choose the skill file: a `SKILL.md` at the root or one directory down
 * (shallowest wins), else the only markdown file in the archive.
 */
export function pickSkillEntry(names: string[]): string {
  const skillFiles = names
    .filter((n) => baseName(n).toLowerCase() === SKILL_ENTRY_FILE && depth(n) <= 1)
    .sort((a, b) => depth(a) - depth(b));
  if (skillFiles[0]) return skillFiles[0];
  const md = names.filter(isMarkdown);
  if (md.length === 1 && md[0]) return md[0];
  if (md.length === 0) throw new ValidationError('The archive contains no markdown skill file');
  throw new ValidationError(
    'The archive has several markdown files and no SKILL.md — add a SKILL.md to mark the skill',
  );
}

function parseMarkdown(
  fallbackName: string,
  text: string,
  ignored: string[],
  warnings: string[],
  sourceFile = fallbackName,
): SkillImportPreview {
  const raw = text.replace(/^﻿/, '');
  let fm: Frontmatter = {};
  let body = raw;
  const m = FRONTMATTER_RE.exec(raw);
  if (m) {
    try {
      const parsed: unknown = parseYaml(m[1] ?? '');
      if (parsed && typeof parsed === 'object') fm = parsed as Frontmatter;
    } catch {
      warnings.push('The frontmatter is not valid YAML and was ignored.');
    }
    body = raw.slice(m[0].length);
  }
  body = body.trim();
  if (body.length === 0) throw new ValidationError('The skill file has no body');
  if (body.length > SKILL_BODY_MAX) {
    throw new ValidationError(`The skill body is longer than ${SKILL_BODY_MAX} characters`);
  }

  const heading = /^#\s+(.+)$/m.exec(body)?.[1];
  const name = slugify(asString(fm.name) ?? heading ?? stripExt(fallbackName));
  if (!name) throw new ValidationError('Could not derive a skill name — add `name:` frontmatter');

  let description = asString(fm.description)?.trim() ?? '';
  if (!description) {
    description = firstParagraph(body).slice(0, IMPORT_DESCRIPTION_FALLBACK_CHARS);
    warnings.push(
      'No description in frontmatter — one was drafted from the body. Rewrite it as a directive: when to apply the skill and what to flag.',
    );
  }
  if (description.length > SKILL_DESCRIPTION_MAX) {
    description = description.slice(0, SKILL_DESCRIPTION_MAX);
    warnings.push(`The description was cut to ${SKILL_DESCRIPTION_MAX} characters.`);
  }

  const typeParsed = SkillType.safeParse(fm.type);
  if (fm.type !== undefined && !typeParsed.success) {
    warnings.push(`Unknown type "${String(fm.type)}" — defaulted to custom.`);
  }

  return {
    name,
    description,
    type: typeParsed.success ? typeParsed.data : 'custom',
    body,
    source_file: sourceFile,
    ignored_files: ignored,
    warnings,
  };
}

// ---- small pure helpers ----------------------------------------------------

/** Reject absolute paths and `..` segments (zip-slip), even though we never extract. */
function assertSafePath(name: string): void {
  if (name.startsWith('/') || name.includes('\\') || /^[a-zA-Z]:/.test(name)) {
    throw new ValidationError(`The archive contains an unsafe path: ${name}`);
  }
  if (name.split('/').some((seg) => seg === '..')) {
    throw new ValidationError(`The archive contains an unsafe path: ${name}`);
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SKILL_NAME_MAX)
    .replace(/-+$/g, '');
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v : undefined;
}

function firstParagraph(body: string): string {
  const para = body
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .find((p) => p.length > 0 && !p.startsWith('#'));
  return (para ?? body).replace(/\s+/g, ' ').trim();
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ValidationError('The skill file is not valid UTF-8 text');
  }
}

function baseName(p: string): string {
  return p.split('/').pop() ?? p;
}

function stripExt(p: string): string {
  return p.replace(/\.[^.]+$/, '');
}

function depth(p: string): number {
  return p.split('/').length - 1;
}

function isMarkdown(p: string): boolean {
  return /\.(md|markdown)$/i.test(p);
}

function isExecutable(p: string): boolean {
  const ext = p.split('.').pop()?.toLowerCase() ?? '';
  return p.split('/').includes('scripts') || EXECUTABLE_EXTENSIONS.includes(ext);
}

/** For `my-skill/SKILL.md` the skill is named after its folder, else the zip. */
function fallbackNameFor(entry: string, zipName: string): string {
  const parts = entry.split('/');
  if (parts.length > 1 && parts[0]) return parts[0];
  return stripExt(baseName(zipName));
}
