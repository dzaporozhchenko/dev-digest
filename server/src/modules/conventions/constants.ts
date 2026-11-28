/** Constants for the conventions extractor module. */

/** JobRunner kind for one extraction run (one model call). */
export const EXTRACT_JOB_KIND = 'conventions.extract';

/** Ranked source files taken from `repoIntel.getConventionSamples()`. */
export const SAMPLE_FILE_COUNT = 12;

/**
 * Repo-root config files that state conventions explicitly. Read in this order
 * when present; missing ones are skipped silently.
 */
export const CONFIG_FILES = [
  'tsconfig.json',
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  '.eslintrc',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.yml',
  '.eslintrc.yaml',
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.js',
  '.prettierrc.cjs',
  '.prettierrc.yml',
  '.prettierrc.yaml',
  'prettier.config.js',
  'prettier.config.mjs',
  'prettier.config.cjs',
  'biome.json',
  '.editorconfig',
];

/** Largest file read off the clone for sampling (bigger files are skipped). */
export const SAMPLE_MAX_FILE_BYTES = 256 * 1024;

/** Characters of one file sent to the model (the head of the file). */
export const SAMPLE_MAX_FILE_CHARS = 6_000;

/** Characters of all samples together — keeps the single call cheap. */
export const SAMPLE_TOTAL_CHARS = 60_000;

/** At most this many candidates are kept from one run. */
export const MAX_CANDIDATES = 25;

/**
 * A snippet must have at least this many non-whitespace characters to count as
 * evidence — `}` or `return x;` match almost any file.
 */
export const MIN_SNIPPET_CHARS = 12;

/** Snippets are stored/displayed up to this many lines. */
export const MAX_SNIPPET_LINES = 20;

/** Model call settings. */
export const EXTRACT_TEMPERATURE = 0.2;
export const EXTRACT_TIMEOUT_MS = 90_000;
