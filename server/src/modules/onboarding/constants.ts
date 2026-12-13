/** Tunables for the Onboarding Tour generator (spec D12/D13/D21). */

export const GENERATE_JOB_KIND = 'onboarding.generate';

// --- Time budgets (D12) -----------------------------------------------------
export const MODEL_TIMEOUT_MS = 90_000;
export const JOB_TIMEOUT_MS = 150_000;
// Reasoning models (e.g. the default deepseek-v4-flash) spend most of max_tokens on hidden
// reasoning: at 2,500 a real run used 1,964 reasoning tokens and the JSON was cut off
// (finish_reason "length" -> llm_invalid). 8,000 leaves room for reasoning + the JSON.
export const MAX_OUTPUT_TOKENS = 8000;

// --- Facts caps (D13) -------------------------------------------------------
export const READING_PATH_MAX = 8;
export const CRITICAL_PATHS_MAX = 6;
export const RUN_STEPS_MAX = 8;
export const ROUTES_LISTED_MAX = 40;
export const SCRIPTS_LISTED_MAX = 30;
export const FACTS_BLOCK_MAX_CHARS = 16_000;
/** How many ranked rows `getGraphFacts` is asked for (the index caps at 5,000 files). */
export const RANK_POOL = 5000;

// --- Model-output caps (D21) ------------------------------------------------
export const ARCHITECTURE_MAX_CHARS = 4_000;
export const ITEM_TEXT_MAX_CHARS = 240;
export const INTRO_MAX_CHARS = 600;
export const TASK_TITLE_MAX_CHARS = 120;
export const TASKS_MAX = 3;

/** Persisted tour must stay below this (serialised UTF-8 bytes). */
export const TOUR_MAX_BYTES = 64 * 1024;

/** Text for the `{{caps}}` placeholder of `onboarding.system.md`. */
export const CAPS_TEXT =
  `architecture_md at most ${ARCHITECTURE_MAX_CHARS} characters; ` +
  `each description, why or note at most ${ITEM_TEXT_MAX_CHARS} characters; ` +
  `intro_md at most ${INTRO_MAX_CHARS} characters; ` +
  `each task title at most ${TASK_TITLE_MAX_CHARS} characters; ` +
  `at most ${TASKS_MAX} first tasks.`;

export const SECTION_TITLES = {
  architecture: 'Architecture overview',
  criticalPaths: 'Critical paths',
  howToRun: 'How to run',
  guidedReading: 'Guided reading',
  firstTasks: 'First tasks',
} as const;
