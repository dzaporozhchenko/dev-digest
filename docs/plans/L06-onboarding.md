# Implementation Plan: Onboarding Generator (Onboarding Tour, M5)

Branch: L06-onboarding · Date: 2026-12-13 · Packages: server, client (+ shared, обидві копії)
Spec: `specs/2026-12-13-onboarding-generator.md` (SPEC-2026-12-13-onboarding-generator, AC-1…AC-50, D1–D21 — авторитетні)
Execution mode: multi-agent (паралельно) — 4 фази, у межах фази файли кроків не перетинаються
Status: затверджено після cross-model review (Claude Sonnet 5.5, APPROVE WITH CHANGES → усі 3 MAJOR + 10 MINOR закрито, див. notes §9) · Notes: `docs/plans/L06-onboarding.notes.md`

## Мета і критерії готовності
Сторінка `/repos/:repoId/onboarding` показує згенерований read-only тур із п'яти секцій. Факти збирає `repoIntel.*` детерміновано, без LLM. Далі рівно один structured-виклик моделі (рівно один HTTP-запит) пише лише прозу й анотації. Коли індекс деградований, LLM недоступна, запис туру пошкоджений або job завис, користувач отримує детермінований скелет чи чесний стан із `reasons` і ніколи не бачить сторінку помилки.

- [ ] P1: AC-1–7, AC-9–17, AC-19–25, AC-28–33, AC-39–41, AC-47–50 (дослівно — у spec)
- [ ] P2: AC-8, AC-18, AC-26, AC-27, AC-34–38, AC-43, AC-46
- [ ] P3: AC-42, AC-44, AC-45 (жоден AC не відкладено)

## Вимоги (перевірені)
- R1 Життєвий цикл: явний старт, 202 ≤ 500 мс, один in-flight job, polling 2 с, replace/keep-good, orphaned/failed job → retry → AC-1–9 (D1, D2, D12)
- R2 Детерміновані bounded-факти, читання вмісту лише з allowlist → AC-10–19 (D5, D7–D10, D13, D14)
- R3 Один виклик моделі, grounding і caps → AC-20–28 (D6, D11, D21)
- R4 Скелет і деградований індекс → AC-29–34 (D3, D4, D8)
- R5 Персистентність, staleness, вартість → AC-35–38 (D18, D20)
- R6 UX сторінки → AC-39–46 (D15–D17)
- R7 Безпека й tenancy → AC-47–50 (D19)

## Поза обсягом
- Wizard `/onboarding` (`client/src/app/onboarding/**`) — не змінюється. Немає checklist, історії, ручного редагування, публічного share, автогенерації. Mermaid не використовуємо.
- Зміна схеми БД і міграцій (D1: таблиця `onboarding` як є). Зміни LLM-адаптерів обмежені S12 (лише гілка `maxRetries === 0`).
- Незакомічені `client/package.json`, `server/package.json`, `client/src/lib/hooks/reviews.ts`, `*/pnpm-workspace.yaml`, `docs/demos/*`, `docs/plans/L03-lab.md` не чіпати й не відкочувати. Коміти й INSIGHTS робить основна сесія.

## Ключові місця
| Місце | Що там / навіщо |
|---|---|
| `server/src/modules/conventions/service.ts:46-162` | Еталон: job `retries:0` + власний timeout, `ExtractionError`, `ExtractTiming` (60-72), deadline перед записом, `getFeatureModelOverride ?? defaultFeatureModel` |
| `server/src/modules/conventions/service.ts:92-107,222-226` | In-flight job (racy — не копіювати as is); `loadRepo` → однаковий `NotFoundError('Repo not found')` |
| `server/src/modules/conventions/repository.ts:121-144` | `latestRun` (jobs за kind + `payload->>'repoId'`), `recordStats` (merge payload) |
| `server/src/modules/conventions/helpers.ts:59-65` | `isTimeoutError` (повторити локально) |
| `server/src/platform/jobs.ts:47-118` | PQueue concurrency 3, спільна з clone/index; `queued` може чекати довго; `withTimeout` не скасовує handler |
| `server/src/platform/resilience.ts:13,46-60` | `withTimeout`; `withRetry` (3 повтори на 429/≥500) |
| `server/src/adapters/llm/openai.ts:88-140`, `anthropic.ts:88-148` | `withRetry` навколо кожного HTTP-виклику в `completeStructured` → S12 |
| `reviewer-core/src/llm/openrouter.ts:61-121` | `timeoutMs` → SDK `maxRetries:0`; помилка «…failed schema validation» |
| `server/src/modules/repo-intel/types.ts:25-172` | `IndexStatus`, `IndexState`, інтерфейс `RepoIntel` |
| `server/src/modules/repo-intel/service.ts:189-206,639-704,713-734` | `getIndexState` (синтез `no_data`, `lastIndexedSha:''`); `getTopFilesByRank`/`getCriticalPaths`; `isJunkPath` (private) |
| `server/src/modules/repo-intel/pipeline/{incremental.ts:65,88,full.ts:87,337}` | Persisted `status:'degraded'` — існує (m1) |
| `server/src/modules/repo-intel/repository.ts:136-149,205-243,432-460,534-550` | `getRepoBasics`, `tryGetIndexState`, `getEdges`, `getRankedPaths`, `getFileFacts` |
| `server/src/db/schema/{repo-intel.ts:75-121,context.ts:120-126}` | `file_facts`, `file_rank{pagerank,hotness}`; таблиця `onboarding` (PK `repo_id`, FK cascade) |
| `server/src/platform/contained-read.ts:18-38` | `readContainedFile` → `null`, якщо файл > maxBytes (не head) |
| `server/src/platform/{structured,prompt,prompts}.ts` | `parseWithRepair`, `wrapUntrusted`, `renderPrompt` (невідомі `{{x}}` лишає як є) |
| `server/src/platform/container.ts:172-221` | `container.llm(id)` кидає `ConfigError` без ключа → `llm_unconfigured` |
| `server/src/vendor/shared/contracts/knowledge.ts:28-47` | Наявні `Onboarding*` імена — не колізувати |
| `server/test/conventions.it.test.ts:62-80`, `server/test/routes-smoke.test.ts:94-110` | Fake-LLM класи, шаблони it- і 422-тестів |
| `client/src/components/app-shell/helpers.ts:26-40` | `activeKeyFor`: `includes("/onboarding")` спрацьовує і на wizard — баг |
| `client/src/vendor/ui/nav.ts:21-32` · `primitives/Markdown.tsx:29-70` | `NAV` (+1 рядок, D15) · `Markdown` рендерить `<a>` → не для туру (D19) |
| `client/src/app/repos/[repoId]/conventions/_components/ConventionsView/ConventionsView.tsx` | Каркас сторінки: `AppShell`, `RepoNotFound`, `ErrorState`/`EmptyState`, банери |
| `client/src/lib/hooks/{conventions,repo-intel}.ts` · `client/src/lib/github-urls.ts:24-37` | Polling, `useResyncRepoIntel` · `githubBlobUrl(full_name, ref, path)` |
| `client/messages/en/onboarding.json` | Наявний (невикористаний) namespace туру — розширюємо |
| Дизайн: `/Users/Dmytro.z/Downloads/DevDigest Design (standalone).html` | Екрани «Onboarding Tour (N5)» і «· empty» (gzip+base64 bundle, root `INSIGHTS.md`) |

## Обмеження, що впливають на кроки
- Модуль = `routes/service/repository/constants` + pure-файли; реєстрація в `modules/index.ts`; schema-first routes; `getContext` + workspace-фільтр у кожному запиті; помилки кидаються — `server/CLAUDE.md`.
- Onboarding імпортує з repo-intel лише `types.ts`/`constants.ts` і ходить через `container.repoIntel`. Фасад tenant-agnostic, тому `loadRepo(workspaceId)` іде **до** будь-якого виклику фасаду, і в GET, і в POST.
- Читання вмісту клону — лише через `platform/contained-read.ts` — `server/CLAUDE.md`.
- Job із платним API: `retries:0` + plain `Error` — `server/INSIGHTS.md` 2026-11-28. Jobs-рядки **не** reap-ляться на boot (`app.ts:82` reap-ить лише `agent_runs`). Тому `running` після рестарту лишається назавжди, і сирітство визначає onboarding (S9).
- Client: з `@devdigest/shared` лише `import type`; mock-хуки зі стабільним `data`; `<button type="button">`; без `borderColor` разом із `borderLeft*` — `client/INSIGHTS.md`.
- Vendored UI: лише один рядок у `nav.ts` (D15). Розмітку брати з декодованого дизайну — root `INSIGHTS.md` (L04).
- Скіли vs CLAUDE.md: `fastify-best-practices` (JSON Schema) → Zod type provider; `drizzle-orm-patterns` (міграції) → схема не змінюється. Виграє CLAUDE.md.

## Контракти і дані
- **Shared:** новий `contracts/onboarding-tour.ts` в обох копіях + `export * from './contracts/onboarding-tour.js'` в обох `index.ts`. Імена: `OnboardingReason`, `OnboardingTourStatus`, `TourArchitectureSection`, `TourCriticalPathsSection`, `TourHowToRunSection`, `TourGuidedReadingSection`, `TourFirstTasksSection`, `OnboardingTour` (`sections: z.tuple([...5])`), `OnboardingTourState`, `OnboardingGenerateAccepted`. Поля — дослівно з Contracts spec.
- **Внутрішній контракт (server):** `OnboardingModelOutput` у `modules/onboarding/model-output.ts` — форма дослівно зі spec, без `.max()` (truncation — AC-27).
- **Фасад `RepoIntel` (3 нові методи, ніколи не кидають):**
  `getGraphFacts(repoId, {rankLimit, packageRoots, maxNodes, maxEdges}): GraphFacts` = `{ranked: RankedFileRow[] ({path, pagerank, hotness, score, inDegree}), chains: string[][], moduleGraph: ModuleGraph}`. Один load `file_edges` + `file_rank` на виклик (m8); `chains` — той самий алгоритм, що `getCriticalPaths`, через спільний private-хелпер ·
  `getEndpointFacts(repoId): EndpointFactRow[]` (`{file, endpoint}`) ·
  `getRepoFacts(repoId): RepoFacts` (`hasClone, structure, packageRoots, manifests[{path, ecosystem, name, description, deps, scripts}], manifestsTotal, lockfiles, envKeys, compose, makefile, ci[], readmeHead, keyFiles, bytesRead, listing:{entries, truncated}, truncated`).
- **БД:** без змін. `onboarding.json` = `OnboardingTour` (читається через `safeParse`, M3). Стан спроби — у `jobs.payload` (kind `onboarding.generate`): `{workspaceId, repoId, outcome?: 'replaced'|'skeleton_kept_previous'|'superseded', reasons?}`.
- **API:** `POST /repos/:id/onboarding/generate` → `202 OnboardingGenerateAccepted`; `GET /repos/:id/onboarding` → `200 OnboardingTourState`; `404` з однаковим тілом для чужого або невідомого repo.

## Кроки

### Фаза 1 — S1 ‖ S2 ‖ S3 ‖ S4 ‖ S12

### S1. Shared-контракт туру (обидві копії)
- **Файли:** `server/src/vendor/shared/contracts/onboarding-tour.ts` (новий), `client/src/vendor/shared/contracts/onboarding-tour.ts` (новий, байт-у-байт), обидва `index.ts` (змінити).
- **Дія:** Zod-схеми з «Контракти». `reasons` — `z.array(OnboardingReason)`; `usage`, `score` nullable. Наявні файли не чіпати (адаптери й `knowledge.ts` вже розійшлися — це нормально).
- **Covers:** AC-1 (форма 202), AC-35 (поля); каркас для AC-5–7, 29, 36
- **Скіли:** `zod`, `typescript-expert` · **Залежить від:** — · **Паралельно з:** S2, S3, S4, S12
- **Готово, коли:** `diff` двох копій нового файлу порожній; обидва barrel-и реекспортують контракт.
- **Перевірка:** `cd server && pnpm typecheck`; `cd client && pnpm typecheck`.

### S2. Pure-збирачі фактів repo-intel + head-читання
- **Файли (нові):** `server/src/modules/repo-intel/facts/{constants.ts,junk.ts,ranking.ts,chains.ts,module-graph.ts,manifests.ts,layout.ts,key-files.ts}`; змінити `server/src/modules/repo-intel/types.ts` (**лише** row-типи `RankedFileRow`, `ModuleGraph`, `GraphFacts`, `EndpointFactRow`, `RepoFacts`, без методів інтерфейсу) і `server/src/platform/contained-read.ts` (+`readContainedFileHead(root, rel, maxBytes)`: та сама перевірка containment/regular-file, читає перші N байт); тести `server/test/repo-intel-facts-{ranking,module-graph,manifests,key-files}.test.ts` (нові).
- **Дія:**
  - `junk.ts`: `JUNK_PATH_PATTERNS` + `isJunkPath` (стара семантика; S5 прибирає дубль із `service.ts`) + `isJunkPathRooted` (match по `'/' + path`; лише для нових методів — notes §2 A3).
  - `ranking.ts`: `rankFiles(rows, edges, limit)` — score = `pagerank × (1 + hotness)` ↓, далі inDegree ↓, далі path ↑; junk виключено.
  - `chains.ts`: `criticalChains(edges, ranked)` — перенесений алгоритм `getCriticalPaths` (S5 переключає старий метод на нього).
  - `module-graph.ts`: `moduleOf(path, packageRoots)`, `buildModuleGraph` → ≤12 вузлів за сумарним rank, ≤20 ребер, без self-edges, цикл = два ребра, `truncated`.
  - `manifests.ts`: парсери 8 типів manifest → `{name, description, deps, scripts}` (TOML/XML/Gradle — regex, best-effort); `stackFrom` за `STACK_MARKERS`; `envKeysFrom(text)` — trim, опційний `export `, ім'я `[A-Za-z_]\w*`, допускає `FOO = x`, коментарі/порожні рядки пропускає; повертає **лише імена** (m6).
  - `layout.ts`: обмежений `readdir`-обхід — **лише імена**, вміст не читається. `lstat`, symlink-директорії пропускаються, `EXCLUDED_DIRS`. `LISTING_MAX_DEPTH`, `LISTING_MAX_ENTRIES` (20 000), `LISTING_BUDGET_MS` (1 000) — у `facts/constants.ts`; будь-який ліміт дає `listing.truncated`. Видає структуру D13 і кандидатів manifest/lockfile/compose/Makefile/CI/env-example. Свідоме відхилення від буквального «allowlist only» — notes §2 A1.
  - `key-files.ts`: `readKeyFiles(root, layout, reader = readContainedFileHead)` — allowlist D14, per-file cap, разом 64 KB; `.env` ніколи не кандидат; manifests ≤10 (корінь, далі найменша глибина); `truncated`. `reader` і `lister` інжектуються.
- **Covers:** AC-10, 11, 12, 13 (structure ≤25), 15, 16, 17, 18, 19, 34 (кандидати key-files)
- **Скіли:** `typescript-expert` · **Залежить від:** — · **Паралельно з:** S1, S3, S4, S12
- **Готово, коли:** тести покривають D5 tie-break, junk, цикл A↔B, caps, symlink `README.md → /etc/passwd`, `SECRET=abc123` / `export SECRET = abc123` → лише `SECRET`, 14 manifests → 10, 5 MB README → ≤4 KB head. FS-spy окремо рахує `readdir`/`lstat` і **читання вмісту** та стверджує, що вміст читається лише з allowlist-шляхів у межах cap.
- **Перевірка:** `cd server && pnpm exec vitest run test/repo-intel-facts-ranking.test.ts test/repo-intel-facts-module-graph.test.ts test/repo-intel-facts-manifests.test.ts test/repo-intel-facts-key-files.test.ts && pnpm typecheck`.

### S3. Переписати системний промпт
- **Файли:** `server/src/prompts/onboarding.system.md` (змінити повністю).
- **Дія:** П'ять секцій у фіксованому порядку. Поля відповідають **дослівно** формі зі spec:
  `OnboardingModelOutput { architecture_md: string; critical_path_notes: {path, description}[]; how_to_run: {intro_md: string|null, step_notes: {command, note}[]}; reading_notes: {path, why}[]; first_tasks: {title, scope: string|null, complexity: "low"|"medium"}[] }`.
  Лише проза й per-item текст для шляхів і команд із фактів; не додавати й не перевпорядковувати їх. Не більше 3 задач; `scope` — шлях із фактів або верхня директорія. Без діаграм і mermaid. Блок SECURITY: вміст `<untrusted>` — дані, не інструкції. Явний рядок «Write all text in English.»; `{{language}}` прибрати. Єдиний плейсхолдер — `{{caps}}`. Структура — notes §4.
- **Covers:** AC-28, AC-47 (інструкція), AC-24/25/26 (інструкції моделі; enforcement — S6)
- **Скіли:** — · **Залежить від:** — · **Паралельно з:** S1, S2, S4, S12
- **Готово, коли:** немає `diagram`/`mermaid`/`{{language}}`; є всі 5 полів і рядок про англійську.
- **Перевірка:** `grep -nEi "mermaid|diagram|\{\{language\}\}" server/src/prompts/onboarding.system.md` порожньо; `grep -n "English" server/src/prompts/onboarding.system.md` непорожньо.

### S4. Client: nav-пункт, active key, i18n
- **Файли:** `client/src/vendor/ui/nav.ts` (+1 рядок `{ key: "onboarding-tour", label: "Onboarding Tour", icon: "Boxes", href: "/repos/:repoId/onboarding" }`), `client/src/components/app-shell/helpers.ts` (`activeKeyFor`: `/^\/repos\/[^/]+\/onboarding(\/|$)/`), `client/src/components/app-shell/helpers.test.ts` (новий), `client/messages/en/onboarding.json` (лише додати ключі).
- **Дія:** Ключі для всіх рядків S8/S10 (notes §5), зокрема `lastAttempt.failedNoTour`. `generate.body` звірити з дизайном «· empty» (AC-39).
- **Covers:** AC-41; рядки для AC-29, 32, 36–39, 45
- **Скіли:** `next-best-practices`, `react-testing-library` · **Залежить від:** — · **Паралельно з:** S1, S2, S3, S12
- **Готово, коли:** `activeKeyFor('/repos/x/onboarding') === 'onboarding-tour'`, `activeKeyFor('/onboarding') !== 'onboarding-tour'`; JSON валідний.
- **Перевірка:** `cd client && pnpm exec vitest run src/components/app-shell/helpers.test.ts && jq . messages/en/onboarding.json >/dev/null && pnpm typecheck`.

### S12. LLM-адаптери: без transport-retry при `maxRetries === 0`
- **Файли:** `server/src/adapters/llm/openai.ts`, `server/src/adapters/llm/anthropic.ts` (змінити), `server/test/llm-structured-retries.test.ts` (новий).
- **Дія:** У `completeStructured`, коли `req.maxRetries === 0`, викликати `withTimeout(create(...))` **без** `withRetry`. Решта шляхів (дефолт 2 і reviews) без змін. OpenRouter змін не потребує (`timeoutMs` уже вимикає SDK-retry). Тест: stub-клієнт SDK кидає `{status: 500}` → рівно 1 виклик при `maxRetries:0`; при дефолті retry-поведінка лишається.
- **Covers:** AC-9 (для провайдерів openai/anthropic)
- **Скіли:** `typescript-expert` · **Залежить від:** — · **Паралельно з:** S1, S2, S3, S4
- **Перевірка:** `cd server && pnpm exec vitest run test/llm-structured-retries.test.ts test/adapters.test.ts && pnpm typecheck`.

### Фаза 2 — S5 ‖ S6 ‖ S7 ‖ S8

### S5. Фасад repo-intel: нові методи
- **Файли:** `server/src/modules/repo-intel/{types.ts,service.ts,repository.ts}` (змінити), `server/test/repo-intel-facts-facade.test.ts` (новий, stub-container).
- **Дія:**
  - `types.ts`: 3 методи в `RepoIntel`.
  - `repository.ts`: `getRankRows(repoId)` → `{path, pagerank, hotness}`; `getAllFileFacts(repoId)`.
  - `service.ts`:
    - `getGraphFacts`: **один** `getEdges` + **один** `getRankRows` → `rankFiles` + `criticalChains` + `buildModuleGraph`. `getCriticalPaths` переходить на `criticalChains`, поведінка та сама.
    - `getEndpointFacts` = `getAllFileFacts`, сплющити.
    - `getRepoFacts`: `getRepoBasics.clonePath` + `stat` → `scanLayout` → `readKeyFiles`. Без клону — `hasClone:false`, структура з `file_rank`-шляхів.
    - Read-методи при `repoIntelEnabled=false` повертають порожнє; `getRepoFacts` від прапорця не залежить.
    - Усе в `try/catch` → порожньо. Жодних enqueue, жодного LLM.
    - Видалити дубль `isJunkPath` і імпортувати його з `facts/junk.ts`.
- **Covers:** AC-10, 11, 12, 15–19, 31
- **Скіли:** `drizzle-orm-patterns`, `typescript-expert` · **Залежить від:** S2 · **Паралельно з:** S6, S7, S8
- **Готово, коли:** наявні тести repo-intel/conventions зелені; новий тест — фасад не кидає при помилці БД, а `getGraphFacts` викликає `getEdges`/`getRankRows` по одному разу.
- **Перевірка:** `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`.

### S6. Onboarding: pure-ядро (факти → скелет → merge → prompt)
- **Файли (нові):** `server/src/modules/onboarding/{constants.ts,model-output.ts,derive.ts,skeleton.ts,merge.ts,prompt.ts,helpers.ts}`; тести `server/test/onboarding-{derive,skeleton,merge,prompt}.test.ts`.
- **Дія:**
  - `constants.ts`: `GENERATE_JOB_KIND='onboarding.generate'`, `MODEL_TIMEOUT_MS=90_000`, `JOB_TIMEOUT_MS=150_000`, `MAX_OUTPUT_TOKENS=2500`, caps D13/D21, `FACTS_BLOCK_MAX_CHARS=16000`, `RANK_POOL=5000`.
  - `derive.ts`: `indexReasons(state, flagOn, hasClone)` (D4) — `full`→[], `partial`→`index_partial`, `failed`→`index_failed`, **persisted `degraded`→`index_partial`** (m1), синтезований `no_data`/немає рядка→`index_missing`, прапорець off→`index_disabled`, + `no_clone`. Також `readingPath` (D5/D8, basis), `criticalPaths` (D7, ≤6, fact-опис без нульових частин), `runSteps` (D9, ≤8), `summarize`.
  - `skeleton.ts`: `buildSkeleton` → status `skeleton`, prose-секції `origin:'placeholder'`.
  - `merge.ts`: ungrounded path/command відкидаються; склад і порядок — з фактів; tasks ≤3, невалідний scope → `null`; truncate «…» (D21); `complete`/`degraded` за index reasons; фінальна перевірка ≤64 KB.
  - `prompt.ts`: `buildFactsBlock(facts, max)` — кожен repo-derived блок у `wrapUntrusted`, обрізання з найнижчого пріоритету (notes §3); `buildSystemPrompt()` через `renderPrompt('onboarding.system.md', {caps})` + assert, що в результаті не лишилося `{{…}}`.
  - `facts_summary.truncated` = будь-який cap із derive **АБО** обрізання блоку (m7).
  - `helpers.ts`: `truncate`, `classifyLlmError(err)` → `llm_failed` | `llm_invalid` (`/failed schema validation/i`).
- **Covers:** AC-13, 14, 24, 25, 26, 27, 28 (перевірка промпту), 29, 30 (mapping), 34, 35 (built_from), 47 (wrapping), 50 (у фактах лише імена env)
- **Скіли:** `zod`, `typescript-expert` · **Залежить від:** S1, S2 · **Паралельно з:** S5, S7, S8
- **Готово, коли:** тести покривають кожне значення `IndexStatus` + синтез + flag off + no_clone; invented path, reorder і зайву команду; 5 tasks; 10 000-символьне body; 3 000-файлову фікстуру ≤16 000 з `truncated`; промпт без `{{` і з «English»; кожен repo-derived рядок всередині `<untrusted`.
- **Перевірка:** `cd server && pnpm exec vitest run test/onboarding-derive.test.ts test/onboarding-skeleton.test.ts test/onboarding-merge.test.ts test/onboarding-prompt.test.ts && pnpm typecheck`.

### S7. Client hooks
- **Файли:** `client/src/lib/hooks/onboarding.ts` (новий), `client/src/lib/hooks/index.ts` (змінити), `client/src/lib/hooks/onboarding.test.ts` (новий).
- **Дія:** `useOnboardingTour(repoId)`: key `["onboarding-tour", repoId]`; `refetchInterval` = 2000, поки `state==='generating'` і з першого побаченого generating минуло менше 180 с; інакше `false`. `useGenerateOnboardingTour(repoId)` — POST без body + invalidate. Чиста `pollDecision(data, sinceMs, now)` → `{intervalMs|false, timedOut}`. Лише `import type`.
- **Covers:** AC-1, AC-3; NFR polling 180 с
- **Скіли:** `react-best-practices`, `react-testing-library` · **Залежить від:** S1 · **Паралельно з:** S5, S6, S8
- **Готово, коли:** тест із fake timers + mocked `api.get`: generating → ready, після terminal-стану **жодного** наступного запиту за 10 с; timedOut після 180 с.
- **Перевірка:** `cd client && pnpm exec vitest run src/lib/hooks/onboarding.test.ts && pnpm typecheck`.

### S8. Client: компоненти секцій
- **Файли (нові, кожен `{Name.tsx,index.ts,Name.test.tsx}` + `helpers/styles/constants` за потреби) у `client/src/app/repos/[repoId]/onboarding/_components/`:** `TourMarkdown`, `TourSectionCard`, `ModuleDiagram`, `ArchitectureSection`, `CriticalPathsSection`, `HowToRunSection`, `ReadingPathSection`, `FirstTasksSection`.
- **Дія:**
  - `TourMarkdown`: `react-markdown` + `remark-gfm`, `skipHtml`; `a` → `<span>`; `img` → інертний текст.
  - `TourSectionCard`: `section id={kind}`; header — `<button type="button" aria-expanded>`; іконки Boxes/Activity/Command/ListChecks/Target; за замовчуванням розгорнуто.
  - `ModuleDiagram`: SVG з pure `layoutDiagram`; без графа → «No import graph available».
  - Open: `<a target="_blank" rel="noopener">` на `githubBlobUrl(full_name, default_branch, path)`.
  - Copy: `navigator.clipboard.writeText(command)`, «Copied» ≥1.5 с.
  - Placeholder-и — з i18n за `origin`/`reasons`/`basis`.
- **Covers:** AC-19 (рендер), 29, 34 (placeholder), 40, 43, 44, 48
- **Скіли:** `react-best-practices`, `next-best-practices`, `react-testing-library` · **Залежить від:** S1, S4 · **Паралельно з:** S5, S6, S7
- **Готово, коли:** `<script>`/`<img onerror>`/`[x](https://evil)` не дають script/img/a; href = `https://github.com/acme/api/blob/main/src/server.ts`; toggle; clipboard mock.
- **Перевірка:** `cd client && pnpm exec vitest run --dir "src/app/repos/[repoId]/onboarding" && pnpm typecheck`.

### Фаза 3 — S9 ‖ S10

### S9. Onboarding-модуль: repository, service, routes
- **Файли:** `server/src/modules/onboarding/{repository.ts,service.ts,routes.ts}` (нові), `server/src/modules/index.ts` (+import, +`onboarding`), `server/test/onboarding-service.test.ts` (новий, unit, stub-container).
- **Дія:**
  - **Timing (m2):** `OnboardingTiming {modelTimeoutMs, jobTimeoutMs, stuckMs}` — параметр конструктора з дефолтами з constants (як `ExtractTiming`). Конструктор приймає також `log` (у routes — `app.log`), щоб тести могли перехопити логи.
  - **Repository (m3):** `getTour(workspaceId, repoId)` і `upsertTour(workspaceId, repoId, json, at)` — join/умова на `repos.workspace_id`. Upsert — `INSERT … SELECT … WHERE EXISTS(repo у workspace) ON CONFLICT UPDATE`; FK `23503` → no-op. `latestJob`, `latestFinishedJob(workspaceId, repoId)`, `recordAttempt(jobId, {outcome, reasons})`.
  - **Живі jobs (M2):** in-process `live: Map<repoId, jobId>` — ставиться при enqueue, знімається в `done.finally`. Плюс per-repo mutex на `start`.
  - **In-flight:** останній job `queued|running` і (`live.get(repoId) === job.id` **або** (`running` і `now − started_at ≤ stuckMs`)). Job, якого немає в `live` і який старший за `stuckMs` (від `started_at ?? scheduled_at`), — orphaned (рестарт) → не in-flight.
  - **`start`:** `loadRepo` (404) → mutex → in-flight → повернути його; інакше `jobs.enqueue` → `live.set` → `{job_id, status:'queued'}`.
  - **`run`** (handler `{timeoutMs: jobTimeoutMs, retries:0}`, помилки → plain `OnboardingJobError`):
    1. **Guard на старті (M2):** якщо `jobId` ≠ `latestJob.id` → `recordAttempt('superseded')`, no-op.
    2. Факти: `getIndexState` + `getRepoFacts` + `getGraphFacts` + `getEndpointFacts` → derive → skeleton.
    3. Модель: `getFeatureModelOverride ?? defaultFeatureModel('onboarding')` → `container.llm` (`ConfigError` → `llm_unconfigured`, 0 викликів) → **один** `completeStructured({schema: OnboardingModelOutput, maxRetries: 0, maxTokens: 2500, timeoutMs})`, обгорнутий локальним `withTimeout(…, modelTimeoutMs)`. Будь-який throw → `classifyLlmError`.
    4. Merge → deadline-check → повторний guard «я досі latest» → D2: «good» = `OnboardingTour.safeParse(row.json).success && status ∈ {complete, degraded}`. Skeleton при good → `recordAttempt('skeleton_kept_previous')`; інакше `upsertTour` + `recordAttempt('replaced')`.
    5. Лог — лише лічильники, статус і reasons.
  - **`getState`:** `loadRepo` **перед** будь-яким викликом фасаду. Tour = `safeParse` (невдача → `null` + `log.warn`, M3). Поля:
    - `state`: `generating`, якщо є in-flight; інакше `ready`/`none`.
    - `job`.
    - `stale` (D20).
    - `last_attempt` = останній **завершений** або orphaned job, якщо він не `replaced` (m10, notes §2 A2) — зберігається й під час regenerate.
  - **`routes`:** schema-first, `params: IdParams`, `response: {202: OnboardingGenerateAccepted}` / `{200: OnboardingTourState}`.
- **Covers:** AC-1, 2, 4, 5, 6, 7, 8, 9, 20, 21, 22, 23, 30, 31, 35, 36, 49, 50
- **Скіли:** `fastify-best-practices`, `drizzle-orm-patterns`, `zod` · **Залежить від:** S5, S6 (S12 для AC-9 на реальних адаптерах) · **Паралельно з:** S10
- **Готово, коли:**
  - LLM, що віддає 500 → 1 виклик; `ConfigError` → 0 викликів; дві паралельні `start` → один enqueue.
  - Пошкоджений `json` → GET 200 зі `state:'none'`, D2 вважає, що good tour немає.
  - Hanging LLM із `modelTimeoutMs:50` → `llm_failed`.
  - Superseded handler нічого не пише.
  - Для чужого repo fake-фасад отримав **0** викликів.
- **Перевірка:** `cd server && pnpm exec vitest run test/onboarding-service.test.ts && pnpm typecheck`.

### S10. Client: chrome і сторінка
- **Файли (нові):** `client/src/app/repos/[repoId]/onboarding/page.tsx`; `_components/{OnboardingTourView,TourHeader,TourStatusBanner,TourToc,ShareLinkButton}/…` (кожен з `index.ts` + `.test.tsx`).
- **Дія:**
  - **`page.tsx`:** тонкий, рендерить `<OnboardingTourView />`.
  - **View — стани:**
    - `RepoNotFound`.
    - Empty: `EmptyState icon="Boxes"` + «Takes 30–60s and ~5,000 tokens».
    - Перша спроба впала (немає туру + `last_attempt.outcome==='failed'`): над empty-станом inline-банер із message і Retry, який знову запускає generate (m10).
    - Generating: індикатор `aria-live="polite"`; поверх наявного туру Regenerate disabled «Regenerating…», а notice `last_attempt` лишається видимим.
    - Timed-out → «Taking longer than expected» + Retry.
    - Помилка запиту → inline `ErrorState` у фреймі, уже показаний тур зберігається.
  - **`TourHeader`:** «Generated from index of N files · last refreshed 2h ago»; usage «4,800 tokens · $0.01» / «· —»; у skeleton без usage; Regenerate; Share.
  - **`TourStatusBanner`:** badge для кожної index reason (текстом) + Resync → `useResyncRepoIntel`; stale-hint + Regenerate; «Regenerate failed — showing tour from <date>».
  - **`TourToc`:** `<nav aria-label>` + `#kind` + IntersectionObserver (guard для jsdom).
  - **`ShareLinkButton`:** clipboard → toast D17; інакше readonly-поле з URL.
- **Covers:** AC-3, 6 (UI), 8 (UI), 32, 33, 36 (UI), 37, 38, 39, 40 (порядок), 41 (route), 42, 45, 46
- **Скіли:** `next-best-practices`, `react-best-practices`, `react-testing-library` · **Залежить від:** S4, S7, S8 · **Паралельно з:** S9
- **Готово, коли:** тести view: none / failed-first / generating / ready / regenerating (з notice) / error / stale / `index_partial` + Resync; формати header AC-37/38; share — обидві гілки.
- **Перевірка:** `cd client && pnpm test && pnpm typecheck`.

### Фаза 4 — S11

### S11. It-тести маршрутів, smoke, документація
- **Файли:** `server/test/onboarding.it.test.ts` (новий), `server/test/routes-smoke.test.ts` (змінити), `server/README.md` (API map + job), `client/README.md` (route map).
- **Дія:** Шаблон — `conventions.it.test.ts` з fake `repoIntel`, fake-LLM і `OnboardingTiming` з короткими лімітами. Сценарії:
  - 202 + `job_id`; два POST → той самий job.
  - GET `none`, жодного job.
  - Replace після двох успіхів.
  - 2-й прогін з LLM-помилкою → `last_attempt.reason='llm_failed'`, 1-й тур без змін.
  - Skeleton без ключа.
  - Orphaned `running`-рядок, старший за `stuckMs` (вставлений після `buildApp`): GET не `generating`, новий POST дає новий job.
  - **`queued` старше `stuckMs`, але живий in-process → лишається in-flight, другого job немає** (M2).
  - Чужий repo → 404 з однаковим тілом, fake-фасад має 0 викликів.
  - `stale:true` після зміни sha.
  - Captured logger (`vi.spyOn(app.log, 'info'|'warn'|'error')` після `buildApp`) + `onboarding.json` не містять seeded `.env.example`-значення і API-ключа (AC-50).
  - Smoke: `/repos/not-a-uuid/onboarding` і `/generate` → 422.
- **Covers:** верифікація AC-1, 2, 4–9, 20–23, 30, 31, 35, 36, 49, 50 (AC-похідні тести test-writer додасть окремо)
- **Скіли:** `fastify-best-practices` · **Залежить від:** S9 · **Паралельно з:** —
- **Перевірка:** `cd server && pnpm exec vitest run test/onboarding.it.test.ts test/routes-smoke.test.ts`; фінально `./scripts/gates.sh server client`.

## План тестування
| Рівень | Файл | Що перевіряє |
|---|---|---|
| server unit | `test/repo-intel-facts-*.test.ts` | D5, junk, module graph, manifests, env names, allowlist (readdir ≠ content read), symlink, caps, один load графа |
| server unit | `test/llm-structured-retries.test.ts` | `maxRetries:0` → 1 HTTP-виклик (openai/anthropic) |
| server unit | `test/onboarding-{derive,skeleton,merge,prompt,service}.test.ts` | reasons для кожного IndexStatus, grounding, caps, 16k, untrusted, English, placeholders, safeParse, superseded, timeout |
| server it | `test/onboarding.it.test.ts` | lifecycle, D2, orphaned vs live queued, tenancy 404 + 0 викликів фасаду, stale, секрети в БД і логах |
| server smoke | `test/routes-smoke.test.ts` | 422 |
| client | `helpers.test.ts`, `hooks/onboarding.test.ts`, `_components/**/*.test.tsx` | active key, polling і стоп, стани, markdown safety, links, copy, share, TOC |

Implementer запускає наявні гейти й точкові тести кроку. AC-похідні тести пише test-writer окремо, після кроків. Фінал — `./scripts/gates.sh server client` (shared підтягне reviewer-core і mcp).

## CI
- Зміни не потрібні: нових крос-пакетних залежностей немає (server→reviewer-core уже є, `react-markdown` уже в `client/package.json`).

## Передача рецензентам
- **Архітектура:**
  - 3 нові методи фасаду (`getGraphFacts` з одним load графа) + `facts/`.
  - `readContainedFileHead`.
  - S12 — гілка `maxRetries===0` в адаптерах.
  - Стан спроби в `jobs.payload`.
  - In-process `live`-map + mutex + guard «latest job» на старті handler.
  - SVG замість mermaid; власний `TourMarkdown`.
- **Безпека:**
  - Tenancy: `loadRepo` перед фасадом; repository з умовою на `workspace_id`.
  - **Відхилення від буквального D14 «allowlist only»:** `layout.ts` робить обмежений `readdir`/`lstat` (лише імена, без вмісту; 20 000 записів / 1 с / глибина). Вміст читається лише з allowlist, через containment, з head-cap.
  - `.env` ніколи не кандидат; env → лише імена.
  - `wrapUntrusted` на кожному блоці.
  - Grounding (`merge.ts`); рендер без HTML, img і anchors; логи без фактів.
  - Наявна проблема `POST /repos/:id/resync` без перевірки workspace (L05) не виправляється.

## Відкриті питання й рекомендації
Блокуючих питань немає. Припущення (деталі в notes §2):
- **A1** Структура й кандидати key-files — з обмеженого `readdir`-обходу клону (лише імена); без клону — з індексованих шляхів.
- **A2** `last_attempt` = останній завершений або orphaned job, якщо він не замінив тур; інакше `null`.
- **A3** `isJunkPathRooted` (кореневі `test/`) — лише для онбордингу; conventions без змін.
- **Rec1** (оновлено) AC-9 для openai/anthropic закрито кроком S12. Окремо варто переглянути transport-retry для інших викликів адаптерів (reviews) — поза обсягом.
- **Rec2** Пізніше перевести conventions на `isJunkPathRooted`.

## Трасування AC → кроки
| AC | Кроки | AC | Кроки | AC | Кроки |
|---|---|---|---|---|---|
| AC-1 | S1, S7, S9, S11 | AC-18 | S2, S5 | AC-35 | S1, S6, S9, S11 |
| AC-2 | S9, S11 | AC-19 | S2, S5, S8 | AC-36 | S9, S10, S11 |
| AC-3 | S7, S10 | AC-20 | S9, S11 | AC-37 | S4, S10 |
| AC-4 | S9, S11 | AC-21 | S9, S11 | AC-38 | S4, S10 |
| AC-5 | S9, S11 | AC-22 | S6, S9, S11 | AC-39 | S4, S10 |
| AC-6 | S9, S10, S11 | AC-23 | S6, S9, S11 | AC-40 | S8, S10 |
| AC-7 | S9, S11 | AC-24 | S3, S6 | AC-41 | S4, S10 |
| AC-8 | S9, S10, S11 | AC-25 | S3, S6 | AC-42 | S10 |
| AC-9 | S9, S11, S12 | AC-26 | S3, S6 | AC-43 | S8 |
| AC-10 | S2, S5 | AC-27 | S6 | AC-44 | S8 |
| AC-11 | S2, S5 | AC-28 | S3, S6 | AC-45 | S4, S10 |
| AC-12 | S2, S5 | AC-29 | S6, S8 | AC-46 | S10 |
| AC-13 | S2, S6 | AC-30 | S6, S9, S11 | AC-47 | S3, S6 |
| AC-14 | S6 | AC-31 | S5, S9, S11 | AC-48 | S8 |
| AC-15 | S2, S5 | AC-32 | S4, S10 | AC-49 | S9, S11 |
| AC-16 | S2, S6 | AC-33 | S10 | AC-50 | S6, S9, S11 |
| AC-17 | S2, S5 | AC-34 | S2, S6, S8 | | |

Відкладених AC немає (P3 AC-42, 44, 45 покрито в S8/S10).
