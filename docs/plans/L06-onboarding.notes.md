# Notes: L06-onboarding — Onboarding Generator

План: `docs/plans/L06-onboarding.md`. Цей файл — обґрунтування. Implementer читає його лише тоді, коли крок посилається на розділ або щось неясно.

## §1 Враховані INSIGHTS
| Запис | Вплив |
|---|---|
| server: job із платним API → `retries:0` + plain `Error` (`withRetry` повторює status ≥ 500, зокрема `ConfigError`) | S9: handler з `{timeoutMs:150_000, retries:0}`, `OnboardingJobError`. Помилки LLM взагалі не кидаються з handler, вони стають skeleton. |
| server: `running`-рядок в it-тесті вставляти після `buildApp()` (reap на boot) | Реальна причина інша (ревізія 2, m4): `app.ts:82` reap-ить лише `agent_runs`, `jobs` не reap-ляться ніколи. Порядок «вставити після `buildApp`» у S11 лишаємо як безпечний, але сирітство `jobs` визначає сам onboarding (S9: `live`-map + `stuckMs`), і GET показує orphaned job як не-generating (AC-8). |
| server: flake `skills_meta` в it-lane | S11: якщо падає `conventions.it`/`skills.it`, спершу перезапустити гейт |
| client: лише `import type` з shared | S7, S8, S10. Runtime-константи (caps, kinds) копіювати локально з коментарем «mirrors» |
| client: стабільний `data` у mock-хуках | S10: тести view |
| client: `Tabs` сабмітить форму / `type="button"` | S8, S10: усі кнопки `type="button"` |
| client: `borderColor` + `borderLeft*` | S8: банери й рядки — лише longhand |
| client: `nav.ts` змінюється лише з явного OK | Spec D15 і є цим OK (прецедент `context`). Лише один рядок. |
| root: декодувати дизайн-bundle і звіряти зі скріншотом | S8/S10: декодувати `Onboarding Tour (N5)` і `· empty` з `/Users/Dmytro.z/Downloads/DevDigest Design (standalone).html` (`<script type="__bundler/manifest">`, base64 + gzip). Розміри, підписи й іконки брати звідти. |
| root: server typecheck потребує `reviewer-core/node_modules` | Якщо `pnpm typecheck` дає помилки про `openai`/`zod`, спершу `cd reviewer-core && npm ci` |

## §2 Припущення (з доказами)
- **A1 Джерело структури й key-files (свідоме відхилення від буквального D14).** `file_rank` містить лише JS/TS-файли (`pipeline/walk.ts` фільтрує `SUPPORTED_EXT`), тож для Python-репо структура з індексу була б порожньою. Тому `facts/layout.ts` робить обмежений `readdir`/`lstat`: лише імена, **вміст не читається**; symlink-директорії пропускаються; `EXCLUDED_DIRS`; `LISTING_MAX_DEPTH` = 4, `LISTING_MAX_ENTRIES` = 20 000, `LISTING_BUDGET_MS` = 1 000 (усе в `facts/constants.ts`); будь-який ліміт дає `listing.truncated`. FS-spy тест AC-15 рахує окремо listing-виклики і читання вмісту; обмеження allowlist і cap стосуються лише читання вмісту. Відхилення записано в «Передачі рецензентам». Без клону структура береться з індексованих шляхів, manifests і key-files порожні, reason `no_clone`.
- **A2 Семантика `last_attempt` (ревізія 2, m10).** Spec: «most recent attempt that did NOT replace the tour». Беремо останній **завершений** job (`done|failed`) або orphaned job. In-flight job не рахується, тож notice зберігається, поки йде regenerate.
  - `payload.outcome === 'replaced'` → `null`.
  - `'skeleton_kept_previous'` → `{outcome, reason: перша LLM-reason, at: finished_at}`.
  - `status='failed'` або orphaned → `{outcome:'failed', reason:null, message: error ?? 'Generation timed out'}`.
  - `'superseded'` пропускаємо і дивимось попередній.

  Так старий notice зникає після успішного regenerate. Якщо першої спроби немає туру і вона впала, View показує банер із Retry над empty-станом (S10).
- **A2b In-flight і сирітство (ревізія 2, M2).** PQueue (concurrency 3, `jobs.ts:47`) спільна з clone/index, тож легітимний `queued` може чекати > 150 с. Правило: job in-flight, якщо `live.get(repoId) === job.id` (живий у цьому процесі) **або** це `running` з `now − started_at ≤ stuckMs`. Рядок `queued|running`, якого немає в `live` і який старший за `stuckMs` (від `started_at ?? scheduled_at`), — orphaned (після рестарту). `withTimeout` не скасовує handler, тому handler на старті й перед записом перевіряє, що його `jobId` досі останній job для repo; якщо ні — no-op з `outcome:'superseded'`. Це закриває і zombie-handler після timeout.
- **A2c Пошкоджений `onboarding.json` (ревізія 2, M3).** `OnboardingTour.safeParse(row.json)`; невдача → тур = `null` + `log.warn({repoId})`. Для D2 такий запис — «немає good tour», тож новий skeleton його замінює.
- **A2d Persisted `degraded` (ревізія 2, m1).** `incremental.ts:65,88` і `full.ts:87,337` записують `status:'degraded'` у `repo_index_state`. Spec D4 його не називає. Рішення основної сесії: persisted `degraded` → `index_partial` (детерміновано). Синтезований `no_data`/відсутній рядок → `index_missing`. Тест є на кожне значення `IndexStatus`.
- **A3 Junk-патерни.** `'/test/'`, `'/migrations/'` не ловлять кореневі `test/x.ts`. Набір патернів лишається тим самим (D5: «same exclusion set»); `facts/junk.ts` лише матчить на `'/' + path.toLowerCase()`. Spec каже «fixtures» — у наборі вже є `/__fixtures__/`; `fixtures/` не додаємо, бо це розширило б набір.
- **A4 llm_invalid vs llm_failed.** Усі три провайдери після невдалої валідації кидають помилку з «failed schema validation» (`openai.ts:139`, `anthropic.ts:146`, `reviewer-core/src/llm/openrouter.ts:121`). З `maxRetries:0` це рівно один HTTP-виклик, а «standard repair step» — `parseWithRepair` (fence/brace extraction) всередині адаптера. Таймаут визначаємо як у `conventions/helpers.ts:60`. Усе інше → `llm_failed`.
- **A5 llm_unconfigured.** `container.llm(id)` кидає `ConfigError` до будь-якого запиту (`container.ts:204-220`). Ловимо саме `ConfigError` → 0 викликів моделі.
- **A6 Видалений repo.** Upsert в `onboarding` для видаленого repo падає з FK `23503`. Ловимо цю помилку → no-op і `log.info`, тож тур не відтворюється (edge case spec).
- **A7 Опис repo.** У `repos` немає колонки description. Як «repo description» беремо `description` кореневого manifest, якщо він є (обгорнутий як untrusted).
- **A8 Placeholder-тексти.** Контракт має `placeholder: string|null`. Сервер заповнює його англійським текстом для API/MCP-споживачів. Client показує власний i18n-текст за `origin`/`reasons`/`basis` (правило client CLAUDE.md про рядки).
- **A9 Stale.** `built_from.commit_sha = state.lastIndexedSha || null`; `indexer_version` = значення persisted-стану або `null`, якщо стан синтезований. GET порівнює ці значення з поточним `getIndexState`, нормалізованим так само.
- **A11 Timing і локальний timeout (ревізія 2, m2).** `OnboardingTiming {modelTimeoutMs, jobTimeoutMs, stuckMs}` передається в конструктор, як `ExtractTiming` (`conventions/service.ts:53-72`). Виклик моделі додатково обгорнутий у `withTimeout(…, modelTimeoutMs)`, тож провайдер, що ігнорує `timeoutMs` (mock, anthropic без SDK-timeout), однаково дає `llm_failed`.
- **A12 Tenancy repository (ревізія 2, m3).** `getTour`/`upsertTour` приймають `workspaceId` і фільтрують через join/`EXISTS` на `repos.workspace_id`. `getState` і `start` викликають `loadRepo` до будь-якого виклику фасаду; S9 і S11 перевіряють 0 викликів фасаду для чужого repo.
- **A13 Один load графа (ревізія 2, m8).** Замість окремих `getRankedFiles`, `getModuleGraph` і `getCriticalPaths`, кожен з яких читав би `file_edges`/`file_rank` заново, — один `getGraphFacts`. Наявний `getCriticalPaths` лишається (перейшов на спільний `criticalChains`).
- **A10 AC-2 race.** `conventions.startExtraction` читає й потім робить enqueue без блокування — два одночасні POST дали б два jobs. Застосунок однопроцесний і local-only (`platform/local-only.ts`), тому достатньо per-repo in-process mutex (`Map<repoId, Promise>`) у сервісі. Сервіс створюється один раз у `routes.ts`.

## §3 Факт-блок для моделі (S6 `prompt.ts`)
Порядок блоків, від найвищого пріоритету до найнижчого (обрізання починається знизу):
1. Заголовок repo (full_name, default branch, index status) — не обрізається.
2. Stack + manifests (name, deps top-N).
3. Reading path (шлях, score, inDegree).
4. Critical paths (шлях + fact-опис).
5. Run steps (команда + source_file).
6. Structure.
7. Routes (≤40) + total.
8. Scripts (≤30) + total.
9. Env key names.
10. README head.
11. Compose / Makefile / CI excerpts.

Кожен блок обгортається `wrapUntrusted('<label>', text)`. Label — фіксований рядок у коді, не шлях. Алгоритм: зібрати всі блоки; поки сума > 16 000 — спершу обрізати, а потім викинути найнижчий блок; поставити `truncated: true` і додати рядок `[facts truncated]` поза wrapper. Тест: синтетичні 3 000 файлів.

`facts_summary.truncated` = (будь-який cap D13 у derive) **АБО** (обрізання блоку тут). Обидва джерела — у тесті (m7).

## §4 Структура `onboarding.system.md` (S3)
- Роль: «Ви пишете тур першого дня для одного репо як JSON, що відповідає схемі».
- Секції й поля: `architecture_md` (огляд із модулів і стеку, ≤4 000 симв., markdown, без HTML і діаграм); `critical_path_notes[{path, description}]` лише для шляхів із блоку Critical paths; `how_to_run{intro_md, step_notes[{command, note}]}` — команди копіюються дослівно з Run steps, нових не вигадувати; `reading_notes[{path, why}]` — лише шляхи з Reading path; `first_tasks[{title, scope, complexity}]` ≤ 3, `low|medium`, scope — шлях із фактів або верхня директорія, інакше `null`.
- SECURITY-блок (як у старому промпті, рядки про `<untrusted>`).
- «Write all text in English.» Ідентифікатори, шляхи й команди — дослівно. S6-тест перевіряє, що рядок є в згенерованому промпті (AC-28, позитивна перевірка).
- `{{caps}}` → рядок лімітів D21 з `constants.ts`. Це **єдиний** плейсхолдер. `renderTemplate` лишає невідомі `{{x}}` як є, тому S6 перевіряє, що в результаті немає `{{` (m7).
- Форма виводу — дослівно `OnboardingModelOutput` зі spec (див. S3 у плані).

## §5 i18n-ключі (S4, `messages/en/onboarding.json`)
Наявні: `title, sections, sectionCount, regenerate, regenerating, unknownError, generate.{title,body,cta,generating}, loadError.title`.

Додати:
- `generate.estimate` = «Takes 30–60s and ~5,000 tokens»
- `sectionTitle.{architecture_overview,critical_paths,how_to_run,guided_reading,first_tasks}`
- `reason.{no_clone,index_missing,index_partial,index_failed,index_disabled}` — badge, напр. `index_partial` = «Index partial — tour may miss files»
- `reasonShort.{llm_unconfigured,llm_failed,llm_invalid}`
- `placeholder.{needsModel}` = «Needs the model — {reason}. Configure a provider in Settings and Regenerate.», `placeholder.{noGraph,noReadingPath,noRunSteps}` («No import graph available», «No scripts or manifests found»)
- `header.{generatedFrom}` = «Generated from index of {files} files · last refreshed {ago}», `header.{usage,usageNoCost}`
- `stale.{body,action}` = «Stale — index changed since this tour was generated»
- `lastAttempt.{keptPrevious,failed,failedNoTour,retry}` = «Regenerate failed — showing tour from {date}»; `failedNoTour` — для першої спроби, що впала
- `share.{button,copied,fallbackLabel}` = «Link copied — opens on machines running this DevDigest»
- `copy.{button,copied}`, `open`, `toc.title` = «On this page»
- `polling.{generating,tooLong,retry}` = «Taking longer than expected»
- `resync.{button,started}`

Остаточні тексти звірити з дизайном.

## §6 Ризики
- **R1** Перенесення `isJunkPath` у S5 може змінити `getTopFilesByRank` → conventions. Пом'якшення: `service.ts` імпортує той самий список без root-матчингу (функція `isJunkPath` зберігає стару семантику). Root-варіант `isJunkPathRooted` використовують лише нові методи. Наявні тести conventions мають лишитися зеленими.
- **R2 (ревізія 2, M1 — закрито S12).** OpenAI- і Anthropic-адаптери обгортають кожен HTTP-виклик `completeStructured` у `withRetry` (`resilience.ts:46`, 3 повтори на 429/≥500), а `maxRetries:0` прибирав лише reprompt-цикл. S12 пропускає `withRetry`, коли `req.maxRetries === 0`. Дефолтна поведінка (reviews, conventions без `maxRetries`) не змінюється. Залишковий ризик: інші виклики адаптерів (`complete`, `embed`) і далі ретраять — поза обсягом.
- **R3** Розмір `onboarding.json` ≤ 64 KB: caps D13/D21 обмежують його приблизно 30 KB. `merge.ts` наостанок перевіряє `JSON.stringify(tour).length` і за перевищення обрізає `body_md`.
- **R4** Продуктивність обходу layout на великому клоні — тримає ліміт 20 000 записів. Фасад-методи читають `file_rank`/`file_edges` повністю (≤ 5 000 вузлів) — це в межах p95 3 с.
- **R5** Дизайн-текст `generate.body` у JSON згадує старі секції. Якщо дизайн каже те саме, AC-39 вимагає дизайновий текст, і його краще погодити з автором spec у PR.

## §7 Відкинуті варіанти
- **Mermaid на клієнті з nodes/edges:** знову відкрив би ін'єкцію синтаксису через шляхи. Обрано SVG з React-текстом.
- **`@devdigest/ui` `Markdown`:** рендерить клікабельні `<a>` (D19 це забороняє), а `vendor/ui` міняти не можна. Обрано власний `TourMarkdown`.
- **Одна агрегатна функція фасаду `getOnboardingFacts`:** протирічить мандату «fact collectors» і змішує DB- та FS-збір. Обрано 3 методи за джерелом даних: граф (`getGraphFacts`), file_facts (`getEndpointFacts`), диск (`getRepoFacts`). Ревізія 2: окремі `getRankedFiles`/`getModuleGraph` злито в `getGraphFacts` (m8).
- **Stuck за віком від `scheduled_at` для `queued`:** давав би дублікати jobs і подвійний виклик LLM при зайнятій черзі (M2). Обрано `live`-map + guard.
- **Нова таблиця для спроб:** порушує D1 («no schema change»). Обрано `jobs.payload`, як у conventions.
- **Advisory lock у Postgres для AC-2:** надлишковий для однопроцесного local-only API.

## §8 Потік даних
```mermaid
flowchart LR
  POST[/POST generate/] --> SVC[OnboardingService.start]
  SVC -->|mutex + live-map / in-flight| JOBS[(jobs)]
  JOBS --> RUN[run: guard latest job]
  RUN --> RI[repoIntel: indexState · repoFacts · graphFacts · endpointFacts]
  RI --> DER[derive → skeleton]
  DER --> LLM{key?}
  LLM -->|ConfigError| SK[skeleton llm_unconfigured]
  LLM -->|1× completeStructured| MRG[merge + ground + caps]
  MRG --> D2{status}
  SK --> D2
  D2 -->|good або немає good| UPS[(onboarding upsert)]
  D2 -->|skeleton при good| ATT[jobs.payload outcome]
```

## §9 Cross-model review (Claude Sonnet 5.5) — APPROVE WITH CHANGES → ревізія 2
| # | Знахідка | Як вирішено |
|---|---|---|
| M1 | AC-9 не виконується для openai/anthropic: `withRetry` навколо кожного HTTP-виклику | Новий крок **S12** (фаза 1, файли окремі): коли `req.maxRetries === 0`, викликати без `withRetry`; тест `llm-structured-retries.test.ts`. Rec1 і R2 оновлено, твердження «без змін адаптерів» прибрано. AC-9 → S9, S11, S12. |
| M2 | Stuck-правило для `queued` → дублікати jobs і подвійний виклик LLM | S9: вік `running` рахується лише від `started_at`; in-process `live: Map<repoId, jobId>` (set при enqueue, clear у `done.finally`); рядок, якого немає в `live` і який старший за `stuckMs`, — orphaned; guard «я досі latest job» на старті handler і перед записом (`outcome:'superseded'`). S11 має тест «queued > stuckMs, але живий → in-flight». Notes A2b. |
| M3 | GET може дати 500 на пошкодженому jsonb | S9: `OnboardingTour.safeParse(row.json)`; невдача → немає туру + `log.warn`, для D2 — «немає good tour». Unit-тест у `onboarding-service.test.ts`. Notes A2c. |
| m1 | Persisted `degraded` не зіставлено (давало б `complete`) | `derive.indexReasons`: persisted `degraded` → `index_partial`; тест на кожне значення `IndexStatus`. Notes A2d. |
| m2 | Timing не інжектується | `OnboardingTiming {modelTimeoutMs, jobTimeoutMs, stuckMs}` у конструкторі + локальний `withTimeout` навколо виклику моделі. Notes A11. |
| m3 | Tenancy в repository і порядок у `getState` | `getTour`/`upsertTour(workspaceId, …)` з умовою на `repos.workspace_id`; `loadRepo` перед фасадом — пункт «Готово, коли» в S9 + перевірка в S11 (0 викликів фасаду для чужого repo). Notes A12. |
| m4 | Хибно застосований INSIGHT про reap | Переформульовано: `app.ts:82` reap-ить лише `agent_runs`, `jobs` не reap-ляться; orphaned job у GET → не `generating` (AC-8). Оновлено «Обмеження» в плані і §1 у notes. |
| m5 | `readdir`-обхід суперечить формулюванню «allowlist only» | Записано як відхилення в «Передачі рецензентам». `LISTING_MAX_ENTRIES` / `LISTING_BUDGET_MS` (1 с) / `LISTING_MAX_DEPTH` — у `facts/constants.ts`. FS-spy в S2 розрізняє listing і читання вмісту. Notes A1. |
| m6 | `envKeysFrom` надто вузький | trim, опційний `export `, `[A-Za-z_]\w*`, допускає `FOO = x`, коментарі пропускає; лише імена (S2). |
| m7 | `truncated`, форма виводу в S3, перевірка плейсхолдерів | `facts_summary.truncated` = caps derive АБО обрізання блоку (S6, §3); у S3 дослівна форма `OnboardingModelOutput`; S6-тест: у промпті немає `{{`. |
| m8 | 3–4 повні завантаження графа на одну генерацію | Фасад: `getGraphFacts` (ranked + chains + moduleGraph) з одним load `file_edges` + `file_rank`; S5-тест рахує виклики. Notes A13, §7. |
| m9 | Прогалини в тестах | AC-50: spy на `app.log` (сервіс отримує `log`) + перевірка `onboarding.json` (S11). AC-28: позитивна перевірка «English» (S3 grep + S6 test). AC-3: hook-тест «жодного запиту після terminal-стану» (S7). Команди перевірки — явні шляхи до файлів / `--dir`. |
| m10 | `last_attempt` під час regenerate; UI для першої невдалої спроби | `last_attempt` = останній **завершений** або orphaned job, якщо він не `replaced` — notice видно під час regenerate. S10: банер `failedNoTour` + Retry над empty-станом; ключ i18n у §5. Covers AC-8 у S10 — номінальний (UI). |

