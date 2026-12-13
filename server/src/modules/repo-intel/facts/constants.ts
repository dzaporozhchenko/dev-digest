/** Caps and allowlists for the deterministic onboarding fact collectors (D13/D14). */
import type { ManifestEcosystem } from '../types.js';

// --- Result caps (D13) ------------------------------------------------------
export const READING_PATH_MAX = 8;
export const CRITICAL_PATHS_MAX = 6;
export const STRUCTURE_MAX_ENTRIES = 25;
export const MANIFESTS_MAX = 10;
export const MODULE_GRAPH_MAX_NODES = 12;
export const MODULE_GRAPH_MAX_EDGES = 20;
/** Critical-chain seeds / hop depth (mirror of the legacy `getCriticalPaths`). */
export const CRITICAL_CHAIN_ROOTS = 5;
export const CRITICAL_CHAIN_DEPTH = 2;
/** Max dependency names kept per manifest. */
export const MANIFEST_DEPS_MAX = 30;

// --- Directory listing budget (names only; notes A1) -----------------------
export const LISTING_MAX_DEPTH = 4;
export const LISTING_MAX_ENTRIES = 20_000;
export const LISTING_BUDGET_MS = 1_000;

// --- Key-file read caps (D14) ----------------------------------------------
export const MANIFEST_MAX_BYTES = 8 * 1024;
export const README_MAX_BYTES = 4 * 1024;
export const ENV_EXAMPLE_MAX_BYTES = 4 * 1024;
export const COMPOSE_MAX_BYTES = 4 * 1024;
export const MAKEFILE_MAX_BYTES = 4 * 1024;
export const CI_MAX_BYTES = 4 * 1024;
export const CI_MAX_FILES = 3;
export const KEY_FILES_TOTAL_MAX_BYTES = 64 * 1024;

// --- Allowlisted names ------------------------------------------------------
export const MANIFEST_NAMES: Record<string, ManifestEcosystem> = {
  'package.json': 'node',
  'pyproject.toml': 'python',
  'go.mod': 'go',
  'Cargo.toml': 'rust',
  'pom.xml': 'java',
  Gemfile: 'ruby',
  'composer.json': 'php',
};
/** `build.gradle`, `build.gradle.kts`. */
export const GRADLE_PREFIX = 'build.gradle';

export const LOCKFILE_NAMES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'poetry.lock',
  'uv.lock',
  'Cargo.lock',
  'go.sum',
  'Gemfile.lock',
  'composer.lock',
] as const;

/** Only these env files are ever candidates. `.env` itself never is. */
export const ENV_EXAMPLE_NAMES = ['.env.example', '.env.sample'] as const;
export const COMPOSE_NAMES = [
  'docker-compose.yml',
  'docker-compose.yaml',
  'compose.yml',
  'compose.yaml',
] as const;
export const MAKEFILE_NAME = 'Makefile';
export const CI_DIR = '.github/workflows';

/** Dirs never listed (superset of the indexer's EXCLUDED_DIRS). */
export const EXCLUDED_DIRS = [
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  'out',
  'vendor',
  '.git',
  '.venv',
  'venv',
  '__pycache__',
  'target',
] as const;

// --- Stack detection --------------------------------------------------------
export const STACK_MARKERS = {
  ecosystems: {
    node: 'Node.js',
    python: 'Python',
    go: 'Go',
    rust: 'Rust',
    java: 'Java/JVM',
    ruby: 'Ruby',
    php: 'PHP',
  } satisfies Record<ManifestEcosystem, string>,
  /** dependency name -> framework label. */
  deps: {
    typescript: 'TypeScript',
    next: 'Next.js',
    react: 'React',
    vue: 'Vue',
    svelte: 'Svelte',
    fastify: 'Fastify',
    express: 'Express',
    '@nestjs/core': 'NestJS',
    'drizzle-orm': 'Drizzle',
    prisma: 'Prisma',
    django: 'Django',
    flask: 'Flask',
    fastapi: 'FastAPI',
    rails: 'Rails',
    'spring-boot-starter-web': 'Spring Boot',
    laravel: 'Laravel',
    'laravel/framework': 'Laravel',
    'github.com/gin-gonic/gin': 'Gin',
    axum: 'Axum',
    tokio: 'Tokio',
  } as Record<string, string>,
};
