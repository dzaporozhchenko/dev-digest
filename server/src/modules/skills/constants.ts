/** Constants for the skills module. */

/** Version recorded for a newly-created skill (also its first skill_versions row). */
export const INITIAL_SKILL_VERSION = 1;

/** Largest decoded upload accepted by the import preview (a .md or a .zip). */
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Route-level body limit for the import preview: base64 inflates by 4/3, plus
 * JSON envelope slack. The global limit (app.ts) stays at 1 MB.
 */
export const IMPORT_BODY_LIMIT = Math.ceil((IMPORT_MAX_BYTES * 4) / 3) + 64 * 1024;

/** Per-client cap on POST /skills/import/preview (decode + unzip + YAML per call). */
export const IMPORT_RATE_LIMIT_PER_MINUTE = 10;

/** Zip guards — the archive is read in memory only, never extracted to disk. */
export const IMPORT_MAX_ENTRIES = 200;
export const IMPORT_MAX_UNCOMPRESSED_BYTES = 5 * 1024 * 1024;

/** Preferred skill file inside an archive (case-insensitive basename). */
export const SKILL_ENTRY_FILE = 'skill.md';

/** File extensions treated as executable — listed as ignored, never run or stored. */
export const EXECUTABLE_EXTENSIONS = [
  'sh', 'bash', 'zsh', 'py', 'js', 'mjs', 'cjs', 'ts', 'rb', 'pl', 'php',
  'ps1', 'bat', 'cmd', 'exe', 'bin', 'so', 'dylib', 'dll', 'jar',
];

/** Description fallback length when an import has no frontmatter description. */
export const IMPORT_DESCRIPTION_FALLBACK_CHARS = 240;
