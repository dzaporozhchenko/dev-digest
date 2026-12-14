# Implementation Plan: PR Brief (Overview)

Branch: L07-task (від main) · Date: 2026-12-14 · Packages: server, client (+ shared, обидві копії)
Spec: `specs/2026-12-14-pr-brief.md` (SPEC-2026-12-14-pr-brief, AC-1…AC-46, D1–D20 — авторитетні)
Execution mode: multi-agent (паралельно) — S0, потім 4 фази; у межах фази файли кроків не перетинаються
Status: переглянуто після cross-model review (notes §10); дефолти Q/A підтверджено користувачем 2026-12-14 · Notes: `docs/plans/L07-task.notes.md`

## Мета і критерії готовності
На Overview з'являється секція «PR Brief». Кнопка Generate запускає job, який робить таке:
1. Бере **узгоджений знімок** PR (head SHA + файли).
2. Збирає готові факти: hunk-діапазони, ролі, Intent, Blast, Project Context docs.
3. Робить **рівно один** structured-виклик моделі `risk_brief`, вхід ≤ 8 000 токенів (перевіряється на фінальних повідомленнях).
4. Заземлює відповідь на фактах, які реально пішли в промпт, і атомарно кешує її в `pr_brief`, прив'язавши до SHA.

Клік на focus item або risk ref відкриває Files changed на точному рядку.

- [ ] P1: AC-1–11, 19, 22–24, 30, 37, 40–43 · P2: AC-12, 14–18, 20, 21, 25–29, 31, 34, 44, 45 · P3: AC-13, 32, 33, 35, 36, 38, 39, 46. Повний текст — у spec, трасування — у таблиці внизу.

## Вимоги (перевірені)
- R1 Секція й життєвий цикл: явний старт, 202 ≤ 500 мс, один in-flight job, кеш, regenerate, keep-last-good, причини збою → AC-1–13 (D1–D3, D17, D19)
- R2 Один виклик моделі в межах бюджету: модель `risk_brief`, ≤ 8 000 токенів, без тіл hunk, валідація, лог → AC-14–22 (D4–D8, D16)
- R3 Grounding, caps, fallback focus, ≤ 32 KB → AC-23–28 (D9–D14)
- R4 Staleness: SHA відповідає саме тим файлам, з яких згенеровано бриф → AC-29 (D17)
- R5 Навігація в Files changed через URL → AC-30–34 (D18)
- R6 Layout/UX → AC-35–39 (D11, D13, D20)
- R7 Безпека й tenancy: rate-limit за workspace, санітизовані повідомлення про збої → AC-40–43 (D19)
- R8 Процес (DoD) → AC-44–46

## Поза обсягом
- History accordion, автогенерація, MCP/PR list, ручне редагування, історія брифів, fuzzy path repair (Non-goals spec).
- Схема БД і міграції не змінюються (D1). Поведінку IntentCard/BlastRadiusCard не змінюємо.
- Multi-instance блокування в БД, політика «модель повторила секрет у виводі», узагальнений job-фреймворк, UI вартості — відхилено в triage (notes §10).

## Ключові місця
| Місце | Що там / навіщо |
|---|---|
| `server/src/modules/onboarding/service.ts:86-163,259-305,330-409` | Еталон: per-key mutex `starting`, guard latest, один `completeStructured({maxRetries:0,timeoutMs})` + `withTimeout`, `getState`. **Не копіювати** `live`-виняток і `isOrphaned` (`:148-160`) — див. S7 |
| `server/src/modules/onboarding/repository.ts` | `INSERT … SELECT … WHERE` + FK 23503 → no-op; `latestJob`/`recordAttempt` за `payload->>'…'` |
| `server/src/modules/onboarding/helpers.ts` | `truncate` («…»), `classifyLlmError` |
| `server/src/platform/jobs.ts:61-78,98-105` | `scheduledAt` при enqueue, `startedAt` після dequeue; `jobs.error = err.message` (тому повідомлення фіксовані) |
| `server/src/modules/pulls/routes.ts:67-75,208-246` | List sync оновлює `headSha`; detail refresh перезаписує файли **без** `headSha` і без транзакції → S2 |
| `server/src/modules/reviews/repository.ts:31-41` · `repository/pull.repo.ts:9-38` | `getPull(ws)`, `getPrFiles` → сюди `getPullSnapshot` |
| `server/src/modules/intent/service.ts:93-100` · `routes.ts:26-31` | `IntentService.get` (0 викликів, `stale`) · `config.rateLimit` |
| `server/src/modules/blast/service.ts:20-68` | `BlastService.build`: `degraded`, `changed_symbols`, `downstream[].callers{file,line}`, `impacted_endpoints`, `summary` |
| `server/src/modules/smart-diff/classify.ts` | Pure `classifyFile` |
| `server/src/modules/project-context/service.ts:82-134` · `helpers.ts:105,125-129` | `resolveForRun` (читає doc **до** перевірки бюджету; skipped лише в лог) · `mergeAttachments`, `truncateToTokens` (оцінка, без перерахунку) |
| `server/src/modules/agents/repository.ts:66-70,216` | `listEnabled` без `ORDER BY`; `activeSkills` |
| `server/src/modules/settings/feature-models.ts:51` | `resolveFeatureModel(container, ws, 'risk_brief')` |
| `server/src/adapters/tokenizer/index.ts` | `container.tokenizer.count` |
| `server/src/platform/prompt.ts` · `prompts.ts:40` | `wrapUntrusted`, `renderPrompt` |
| `server/src/adapters/llm/openai.ts:96-137` · `anthropic.ts:99-122` · `reviewer-core/src/llm/openrouter.ts:67-74` | `maxRetries:0` → 1 HTTP; OpenRouter — лише з `timeoutMs > 0`; помилка валідації несе `raw` |
| `server/src/app.ts:107-111` · `modules/_shared/context.ts` | Глобальний limiter вимкнено в test; `getContext` → `workspaceId` |
| `server/test/onboarding.it.test.ts:31-60` · `llm-structured-retries.test.ts:15-60` | `ScriptedLLM`; transport-retry кейси (лише openai/anthropic) |
| `client/src/lib/hooks/onboarding.ts` | `pollDecision` / `refetchInterval` / `timedOut` |
| `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:67-75,144,171-182` | `setParam`/`setTab`, рендер Overview/Diff |
| `…/_components/{OverviewTab,VerdictBanner,IntentCard,BlastRadiusCard}` · `ReviewRunAccordion.tsx:57` | Overview; blockers = `CRITICAL && !dismissed_at` |
| `…/_components/SmartDiffView/SmartDiffView.tsx:48-55,100-140` | Спершу plain `DiffViewer`, групи — коли прийде `smartDiff`; `closed` set |
| `client/src/components/diff-viewer/{DiffViewer,FileCard,CodeLine}` | `FileCard.open`, `parsePatch` → `ln.newNo` |
| `client/messages/en/brief.json` · `prReview.json` | Namespace брифу · рядки Files changed |
| Дизайн `/Users/Dmytro.z/Downloads/DevDigest Design (standalone).html` | «PR Detail · Overview (Brief)» (декодувати — root `INSIGHTS.md`) |

## Обмеження, що впливають на кроки
- Модуль `server/src/modules/brief/` = `routes/service/repository/constants` + pure-файли; schema-first; `getContext` + workspace-фільтр; помилки кидаються (`server/CLAUDE.md`). Чужі модулі — лише через їхні **service**, pure-функції або `container.*Repo`.
- Платний job: `retries:0`, plain `Error` (`server/INSIGHTS.md` 2026-11-28); jobs не reap-ляться на boot; output cap 8 000 (2026-12-13); `buildApp()` до вставки `running`-рядків (2026-12-06).
- **Підтримується лише один процес API.** Атомарність запису — одна DB-транзакція; per-PR mutex живе in-process.
- Client: з shared лише `import type`; mock-хуки зі стабільним `data`; `<button type="button">`; без `borderColor` разом із `borderLeft*` (`client/INSIGHTS.md`).
- Скіли vs CLAUDE.md: `fastify-best-practices` (JSON Schema) → Zod type provider; `drizzle-orm-patterns` (міграції) → схема не змінюється.

## Контракти і дані
- **Shared (S1, обидві копії):** `brief.ts` += `ReviewFocusItem {file, line: int|null, reason}`; `PrBrief` += `summary`, `review_focus`. Новий `contracts/pr-brief.ts`: `PrBriefFailureReason`, `PrBriefRecord` (дослівно зі spec, `schema_version: z.literal(1)`), `PrBriefState`, `PrBriefGenerateAccepted`. Re-export з обох barrel.
- **Model output (S5):** `PrBriefModelOutput` — форма spec; `line`/`start_line`/`end_line` — `int|null`; без `.max()`. `kind = z.preprocess(v => typeof v === 'string' && !KINDS.includes(v) ? 'other' : v, z.enum(KINDS))`: невідомий рядок → `other`; відсутній або не-рядок → `llm_invalid`.
- **БД:** без змін. `pr_brief.json` = `PrBriefRecord` (≤ 32 KB UTF-8). Спроба — у `jobs.payload` (kind `brief.generate`): `{workspaceId, prId, outcome?: 'replaced'|'failed'|'superseded', reason?}`. `message` у `last_attempt` — фіксований текст за reason, ніколи текст провайдера.
- **API:** `GET /pulls/:id/brief` → `200 PrBriefState`; `POST /pulls/:id/brief/generate` → `202`, limiter 10/хв з ключем `workspaceId`; `404` з однаковим тілом.
- **URL:** `?tab=diff&file=<enc>&line=<n>`.

## Кроки

### S0. Закомітити spec і план (основна сесія, до будь-якої реалізації)
- **Дія:** закомітити `specs/2026-12-14-pr-brief.md`, `docs/plans/L07-task.md` і `.notes.md` на `L07-task`; лише після цього запускати implementer-ів (AC-44).
- **Готово, коли:** коміт spec/plan — перший у `git log --reverse main..L07-task`.

### Фаза 1 — S1 ‖ S2 ‖ S3 ‖ S4

### S1. Shared-контракти (обидві копії)
- **Файли:** `{server,client}/src/vendor/shared/contracts/brief.ts` (змінити), `{server,client}/src/vendor/shared/contracts/pr-brief.ts` (нові), обидва `index.ts`.
- **Дія:** як у «Контракти»; перед правкою — `diff` копій.
- **Скіли:** `zod`, `typescript-expert` · **Залежить від:** S0 · **Паралельно з:** S2, S3, S4
- **Готово, коли / перевірка:** `diff` обох `brief.ts` і обох `pr-brief.ts` порожній; `(cd server && pnpm typecheck) && (cd client && pnpm typecheck)`.

### S2. Узгоджений знімок PR (head SHA ↔ файли)
- **Файли:** `server/src/modules/pulls/routes.ts` (змінити), `server/src/modules/reviews/repository/pull.repo.ts` + `reviews/repository.ts` (+`getPullSnapshot`), `server/test/pulls-snapshot.it.test.ts` (новий).
- **Дія:**
  - Detail refresh (`routes.ts:208-246`) обгорнути в одну `container.db.transaction` і додати `headSha: detail.head_sha` в `update`, щоб SHA належав саме записаним файлам.
  - `getPullSnapshot(ws, prId)` → `{pull, files}` одним `transaction` з `isolationLevel: 'repeatable read'`.
- **Скіли:** `drizzle-orm-patterns`, `fastify-best-practices` · **Залежить від:** S0 · **Паралельно з:** S1, S3, S4
- **Готово, коли:** it-тест (`MockGitHubClient`, новий `head_sha` + інші файли) → після `GET /pulls/:id` у рядку новий `headSha` разом із новими файлами. Збій вставки файлів відкочує все.
- **Перевірка:** `cd server && pnpm exec vitest run test/pulls-snapshot.it.test.ts test/pulls-lookup.it.test.ts && pnpm typecheck`.

### S3. Project Context: ліміти, детермінізм, skipped
- **Файли:** `server/src/modules/project-context/service.ts` (змінити), `server/test/project-context-reader.test.ts` (додати тести).
- **Дія:** до `resolveForRun` додається 4-й параметр `limits?: {maxTokens?, maxDocs?}`. Дефолт — поточна поведінка ревʼю.
  - Перевірка `maxDocs` / залишку бюджету йде **до** читання файла. Коли бюджет вичерпано, файли більше не читаються.
  - Обрізання через `truncateToTokens` **перераховується** токенізатором і за потреби ріжеться ще раз, доки не влізе.
  - Результат розширено полем `skipped: {path, reason: 'missing'|'outside_roots'|'budget'|'no_clone'}[]`; run-executor його ігнорує.
- **Скіли:** `typescript-expert` · **Залежить від:** S0 · **Паралельно з:** S1, S2, S4
- **Готово, коли:** тести:
  - 6 docs при `{2500, 5}` → ≤ 5 used, Σ ≤ 2500 (перераховано);
  - 6-й doc не читається (spy на reader);
  - Unicode-щільний doc (CJK/emoji) → ≤ бюджету;
  - без клону → усі `no_clone`;
  - наявні тести зелені.
- **Перевірка:** `cd server && pnpm exec vitest run test/project-context-reader.test.ts && pnpm typecheck`.

### S4. Files changed: deep-link, розгортання, скрол, підсвітка
- **Файли:** `…/pulls/[number]/_components/DiffTab/{DiffTab.tsx,DiffTab.test.tsx(новий)}`, `…/SmartDiffView/{SmartDiffView.tsx,SmartDiffView.test.tsx}`, `client/src/components/diff-viewer/{DiffViewer/DiffViewer.tsx,FileCard/FileCard.tsx,FileCard/FileCard.test.tsx,CodeLine/CodeLine.tsx,styles.ts,constants.ts}`, `client/messages/en/prReview.json` (+`smartDiff.fileNotInDiff`).
- **Дія:**
  - **`DiffTab`:** читає `useSearchParams()` → `target {file, line|null}`. Файлу немає в `files` → `role="status"` «File not in this PR’s diff» над звичайним diff.
  - **`SmartDiffView`:** розгортає групу цілі в effect із залежностями **`[target, groups]`**, щоб спрацювало й тоді, коли `smartDiff` прийшов пізніше. Застосовується один раз на ключ `file|line`, тож користувач може знову згорнути групу. `target` іде в кожну гілку: plain, smart, original.
  - **`FileCard`:** проп `focusLine?: number|null`. `undefined` означає «не ціль», `null` — ціль без рядка (лише файл).
    - Цільова картка відкрита попри `collapsed` і розмір.
    - Після рендеру шукає `[data-new-line="n"]`, інакше бере header.
    - Далі `scrollIntoView({block:'center'})` + `focus({preventScroll:true})` + підсвітка ≥ `TARGET_HIGHLIGHT_MS` (2 500).
  - **`CodeLine`:** `data-new-line`, проп `highlighted` (outline `var(--accent)`).
- **Скіли:** `react-best-practices`, `next-best-practices`, `react-testing-library` · **Залежить від:** S0 · **Паралельно з:** S1, S2, S3
- **Готово, коли:** тести `AC-30/31/33/34` зелені, зокрема **rerender із запізнілим `smartDiff`** (група docs розгортається) і Original mode.
- **Перевірка:** `cd client && pnpm exec vitest run src/components/diff-viewer "src/app/repos/[repoId]/pulls/[number]/_components/DiffTab" "src/app/repos/[repoId]/pulls/[number]/_components/SmartDiffView" && pnpm typecheck`.

### Фаза 2 — S5 ‖ S6

### S5. Server: pure-ядро брифу
- **Файли (нові):** `server/src/modules/brief/{constants.ts,model-output.ts,hunks.ts,input.ts,prompt.ts,grounding.ts,record.ts}`, `server/src/prompts/brief.system.md`; тести `server/test/brief-{hunks,input,grounding,record,model-output}.test.ts`.
- **Дія:**
  - **`constants.ts`:**
    - `GENERATE_JOB_KIND='brief.generate'`;
    - `MODEL_TIMEOUT_MS=60_000`, `JOB_TIMEOUT_MS=90_000`, `STUCK_MS=90_000`;
    - `MAX_OUTPUT_TOKENS=8000`, `INPUT_TOKEN_BUDGET=8000`, `RECORD_MAX_BYTES=32*1024`, `RATE_LIMIT_PER_MINUTE=10`;
    - caps D7/D12; `REFS_PER_RISK_MAX=5` (припущення A8);
    - фіксовані `FAILURE_MESSAGES[reason]`.
  - **`hunks.ts`:** `newSideRanges(patch)` — лише рядки `@@ … +s,n @@`. `patch` далі не передається: факти містять тільки `{path, role, additions, deletions, ranges}`.
  - **`input.ts`:** `assembleBriefInput(facts, systemPrompt, tokenizer)` → `{messages, inputTokens, truncated, retained}`.
    - `retained` — типізована проєкція того, що реально пішло в промпт: `diff: Map<path, ranges>` (**усі** diff-файли з повними діапазонами) і `blast: Map<path, Set<line>>` (лише збережені caller-файли, крім тих, що є в diff — diff має пріоритет); плюс фінальні статуси specs.
    - Цикл різання за D7 (notes §3): кожен крок **вимірює** токени (`count(system)+count(user)` повністю відрендерених повідомлень з обгортками й маркерами) і гарантовано прогресує.
    - Якщо після обнулення всіх секцій, які можна різати, сума все одно > 8 000, кидається `BriefBudgetError` (S7 → `job_failed`, без виклику моделі).
  - **`prompt.ts` + `brief.system.md`:** кожен текст із PR/repo іде через `wrapUntrusted`; SECURITY-блок; kinds D13; `{{caps}}`.
  - **`grounding.ts`:** `groundBrief(output, retained, diffFiles)` — D9–D14 проти `retained`.
    - Blast-діапазон: обидва кінці ремонтуються до збережених caller-рядків; якщо end ≤ start → одиночний ref.
    - Refs дедупляться в межах risk, далі cap `REFS_PER_RISK_MAX`.
  - **`record.ts`:** `buildRecord(...)` → `PrBriefRecord.parse` → поки `Buffer.byteLength(JSON.stringify(r),'utf8') > 32 KB`, відкидати останній focus, потім останній risk. Якщо не вдалося — `BriefTooLargeError` (`job_failed`).
- **Скіли:** `typescript-expert`, `zod` · **Залежить від:** S1 · **Паралельно з:** S6
- **Готово, коли:** тести `AC-17/18/20(kind)/23–28/40` + record-size зелені; деталі — в матриці.
- **Перевірка:** `cd server && pnpm exec vitest run test/brief-hunks.test.ts test/brief-input.test.ts test/brief-grounding.test.ts test/brief-record.test.ts test/brief-model-output.test.ts && pnpm typecheck`.

### S6. Client: hook, i18n, розбір ref
- **Файли:** `client/src/lib/hooks/{brief.ts,brief.test.ts}` (нові), `hooks/index.ts` (+export), `hooks/onboarding.ts` (`pollDecision(…, timeoutMs = TOUR_POLL_TIMEOUT_MS)`), `client/src/lib/{brief-refs.ts,brief-refs.test.ts}` (нові), `client/messages/en/brief.json` (додати ключі, notes §5).
- **Дія:**
  - `usePrBrief(prId, headSha)` — key `["pr-brief", prId, headSha]`; поки `generating`, poll кожні 2 с; через 120 с — `timedOut`.
  - `useGeneratePrBrief(prId)` — POST без body + інвалідація.
  - `resolveRef(ref, knownPaths)` — перевага найдовшому відомому шляху.
- **Скіли:** `react-best-practices`, `react-testing-library` · **Залежить від:** S1 · **Паралельно з:** S5
- **Готово, коли:** generating → ready → більше немає запитів; зміна `headSha` дає новий запит; `resolveRef('a:12:3', ['a:12'])` → `{file:'a:12', line:3}`; `onboarding.test.ts` зелений.
- **Перевірка:** `cd client && pnpm exec vitest run src/lib/hooks src/lib/brief-refs.test.ts && jq . messages/en/brief.json >/dev/null && pnpm typecheck`.

### Фаза 3 — S7 ‖ S8

### S7. Server: модуль brief
- **Файли:** `server/src/modules/brief/{repository.ts,service.ts,routes.ts}` (нові), `server/src/modules/index.ts` (+`brief`), `server/test/brief-service.test.ts` (новий), `server/test/llm-structured-retries.test.ts` (+ кейс openrouter).
- **Дія:**
  - **Repository:**
    - `getBrief(ws, prId)` (join `pull_requests`), `latestJob`, `latestFinishedJob`.
    - `commitResult(ws, prId, jobId, record)` — **одна транзакція**: у ній перевірка «jobId — найновіший job PR», `INSERT … SELECT FROM pull_requests WHERE id AND workspace_id ON CONFLICT DO UPDATE` і `recordAttempt('replaced')`. Не latest → лише `superseded`. Збій → rollback, бриф не змінено.
    - `recordAttempt(ws, jobId, {outcome, reason})`.
  - **Service** (`BriefTiming {modelTimeoutMs, jobTimeoutMs, stuckMs}`, `log`):
    - **In-flight:** останній job `queued|running` і `now − scheduledAt ≤ stuckMs` (без `live`-винятку). Старший → orphan → `last_attempt.reason = job_failed`; новий POST дозволено.
    - **`start`:** `getPull(ws)` → 404 → per-PR mutex → in-flight або enqueue.
    - **`run`**, кроки по черзі:
      1. `expired()` (`now − scheduledAt > stuckMs`) → `failed/job_failed`, кінець.
      2. `getPullSnapshot` → 0 файлів → `failed/no_files`.
      3. Факти:
         - Intent: `IntentService.get` (помилка → absent).
         - Blast: `BlastService.build` (помилка або degraded без symbols → absent).
         - Docs: агенти з `listEnabled` (сортування `createdAt`, `id`) → `mergeAttachments` per agent → union у цьому порядку → `resolveForRun(clone, atts, log, {maxTokens:2500, maxDocs:5})`.
      4. `assembleBriefInput` (`BriefBudgetError` → `job_failed`).
      5. `resolveFeatureModel('risk_brief')` → `container.llm` (`ConfigError` → `llm_unconfigured`, 0 викликів).
      6. **Повторна перевірка `expired()` / deadline безпосередньо перед платним викликом.**
      7. Один `completeStructured({maxRetries:0, timeoutMs: modelTimeoutMs, maxTokens: 8000})` у `withTimeout`.
      8. Рівно один `log.info({prId, provider, model, tokens_in, tokens_out, cost_usd, latency_ms, input_tokens, outcome}, 'brief: model call')`. Без err-об'єктів, raw, тексту.
      9. `groundBrief` → `buildRecord` (`head_sha = snapshot.pull.headSha`) → deadline → `commitResult`.
    - **Збої:** усі пишуться як `recordAttempt('failed', reason)` з фіксованим повідомленням. Неочікуване → `BriefJobError(FAILURE_MESSAGES.job_failed)`, без тексту причини.
    - **`getState`:** `getPull` → 404; `safeParse`; `stale = brief.head_sha !== pull.headSha`; `last_attempt.message = FAILURE_MESSAGES[reason]`.
  - **Routes:** schema-first; POST `config.rateLimit {max: 10, timeWindow: '1 minute', keyGenerator: req => getContext(...).workspaceId}`.
  - **OpenRouter-кейс** у `llm-structured-retries`: `maxRetries:0` + `timeoutMs` → 1 HTTP-виклик на 500 і на невалідний JSON.
- **Скіли:** `fastify-best-practices`, `drizzle-orm-patterns`, `zod` · **Залежить від:** S1, S2, S3, S5 · **Паралельно з:** S8
- **Готово, коли:** тести `AC-3/10/11/12/14/15/16/18(request)/20/22` зелені (див. матрицю).
- **Перевірка:** `cd server && pnpm exec vitest run test/brief-service.test.ts test/llm-structured-retries.test.ts && pnpm typecheck`.

### S8. Client: частини брифу
- **Файли (нові, з `index.ts` + `.test.tsx`):** `…/_components/{InlineCodeText,RiskPillRow,ReviewFocusList}/…`.
- **Дія:**
  - **`InlineCodeText`:** plain text, лише `` `code` `` → `<code>`.
  - **`RiskPillRow`:**
    - Pill — `<button type="button" aria-expanded>`; іконка за kind, колір за severity; accessible name «High severity».
    - Розгорнутим може бути лише один pill; у ньому explanation і refs, primary file — перший ref.
    - Diff-ref → `onOpen(file, line)`. Blast-only → `role="status"` «File not in this PR’s diff».
  - **`ReviewFocusList`:** `<ol>`; кожен рядок — одна кнопка з accessible name «file + line»; маркер «not in diff».
  - Усі рядки — з `brief.json`.
- **Скіли:** `react-best-practices`, `react-testing-library` · **Залежить від:** S6 · **Паралельно з:** S7
- **Готово, коли / перевірка:** тести `AC-5/32/33/36/39/41`; `cd client && pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/InlineCodeText" "src/app/repos/[repoId]/pulls/[number]/_components/RiskPillRow" "src/app/repos/[repoId]/pulls/[number]/_components/ReviewFocusList" && pnpm typecheck`.

### Фаза 4 — S9 ‖ S10

### S9. Server: it-тести маршрутів і документація
- **Файли:** `server/test/brief.it.test.ts` (новий), `server/README.md` (API map + job `brief.generate`).
- **Дія:** шаблон — `onboarding.it.test.ts` (`ScriptedLLM` з gate/fail/echo, короткий `BriefTiming`). Для AC-42-limiter — окремий `buildApp` з `nodeEnv` ≠ `test`, щоб limiter був зареєстрований.
- **Скіли:** `fastify-best-practices`, `drizzle-orm-patterns` · **Залежить від:** S7 · **Паралельно з:** S10
- **Готово, коли / перевірка:** тести `AC-2/3/6/7 (затриманий старий handler)/8/9 (rollback)/12/19/23/29/42/43`; `cd server && pnpm exec vitest run test/brief.it.test.ts && pnpm typecheck`.

### S10. Client: секція PR Brief, Overview, сторінка
- **Файли:** `…/_components/PrBriefSection/{PrBriefSection.tsx,index.ts,PrBriefSection.test.tsx,styles.ts,constants.ts}` (нові), `…/OverviewTab/{OverviewTab.tsx,styles.ts}`, `…/pulls/[number]/page.tsx` (змінити), `…/pulls/[number]/page.test.tsx` (новий), `client/README.md`.
- **Дія:**
  - **`PrBriefSection`:** стани none / generating (skeletons або наявний бриф, `aria-live`) / ready / timedOut / last_attempt (reason-повідомлення + Retry; для unconfigured — посилання на Settings) / stale.
  - **Порядок DOM:** VerdictBanner (останній `kind==='review'`, `summary={null}`) → summary → grid (ліворуч Intent + Risk areas, праворуч Blast) → Review focus.
  - **`page.tsx`:** передає `files`, `reviews`, `headSha`, `onOpenInDiff(file, line)` → `router.replace(?tab=diff&file&line)`; `setTab` прибирає `file`/`line`.
  - **`page.test.tsx`:** мокнуті хуки + `next/navigation`. Сценарії: клік focus → URL; «reload» з `?tab=diff&file&line` при **запізнілому** smart-diff → scroll на рядок; Original mode.
- **Скіли:** `next-best-practices`, `react-best-practices`, `react-testing-library` · **Залежить від:** S4, S6, S8 · **Паралельно з:** S9
- **Готово, коли / перевірка:** тести `AC-1/4/6/7/9/10/13/29/30–34(page)/35/37/38`; дизайн звірено; `cd client && pnpm test && pnpm typecheck`.

### Фаза 5 — S11 (основна сесія)
### S11. Верифікація і PR
- **Дія:** `./scripts/gates.sh server client`; cross-model review note + plan-verifier без відкритих AC-1…43 (AC-45); retro і cost report у тілі PR (AC-46); INSIGHTS — за потреби.
- **Залежить від:** S9, S10.

## План тестування
Назви тестів починаються з `AC-N:`.

| Рівень | Файл | Що перевіряє |
|---|---|---|
| unit | `brief-input.test.ts` | AC-17: 600 файлів + 50 KB опису + 5 docs, **і** Unicode-щільний вміст → фінальні повідомлення ≤ 8 000; specs ріжуться першими; `truncated`; обов'язковий вміст > бюджету → `BriefBudgetError`. AC-40: обгортки. `retained`: diff має пріоритет над Blast |
| unit | `brief-grounding.test.ts`, `brief-record.test.ts`, `brief-model-output.test.ts` | AC-23–28; Blast-діапазони; дедуп refs; довгі багатобайтні шляхи → ≤ 32 KB (`Buffer.byteLength`); kind: невідомий рядок → `other`, відсутній / число → невалідний (через `parseWithRepair`) |
| unit | `brief-service.test.ts` | AC-3, 10, 11, 12 (queued і running від `scheduledAt`; прострочений перед викликом → 0 викликів), 14, 15, 16 (+ `req.maxRetries===0 && req.timeoutMs>0`), 18 (sentinel у context/add/del рядках відсутній у `JSON.stringify(req.messages)`), 20, 22; помилка провайдера з секретом → немає ні в `jobs`, ні в лозі, ні в GET |
| unit | `llm-structured-retries.test.ts` | openrouter: 1 виклик на 500 і на невалідний JSON |
| unit | `project-context-reader.test.ts` | S3: ліміти, без зайвих читань, Unicode, `skipped` |
| it | `pulls-snapshot.it.test.ts` | S2: detail refresh пише `headSha` атомарно з файлами |
| it | `brief.it.test.ts` | AC-2, 3, 6, 7, 8, 9, 19, 23, 29 (зміна SHA через detail refresh), 42 (404 + 11-й POST → 429 з різних IP), 43; затриманий старий handler не перезаписує новий бриф; збій `recordAttempt` → rollback |
| component | `DiffTab`, `SmartDiffView`, `FileCard`, `RiskPillRow`, `ReviewFocusList`, `InlineCodeText`, `PrBriefSection`, `page.test.tsx` | AC-1, 4–7, 9, 10, 13, 29–39, 41 |
| hook | `brief.test.ts`, `brief-refs.test.ts` | AC-13 polling; SHA у key |

Фінал — `./scripts/gates.sh server client`.

## CI
- Не потрібні: нового крос-пакетного зв'язку немає.

## Передача рецензентам
- **Архітектура:**
  - brief викликає чужі service (`IntentService`, `BlastService`, `ProjectContextService`).
  - Нові `getPullSnapshot` і транзакція detail refresh у `pulls/routes.ts`; `limits`/`skipped` у `resolveForRun`.
  - `commitResult` в одній транзакції; гарантія лише для одного процесу.
- **Безпека:**
  - tenancy через `getPull(ws)` / `getPullSnapshot(ws)`;
  - limiter за `workspaceId`;
  - `wrapUntrusted`; без тіл hunk (перевірено на запиті до провайдера);
  - plain-text рендер;
  - фіксовані повідомлення про збої, без raw/err у логах і `jobs.error`;
  - URL лише з заземлених шляхів.

## Відкриті питання й рекомендації
- У spec відкритих питань немає (розділ «Resolved questions», статус approved 2026-12-14); рішення після cross-model review перенесено в spec D3, D6, D9, D13, D15, D17, D19.
- Q1 вирішено: невідомий **рядок** `kind` → `other`, решта → `llm_invalid` (звужено після review).
- **Rec1** Якщо колись буде кілька процесів API — додати advisory lock на PR при admission/commit (відкладено).

## Трасування AC → крок → тест
| AC | Крок | Тест | AC | Крок | Тест |
|---|---|---|---|---|---|
| AC-1 | S6, S10 | PrBriefSection | AC-24 | S5 | brief-grounding |
| AC-2 | S7, S9 | brief.it (час, gated LLM) | AC-25 | S5 | brief-grounding (diff + Blast) |
| AC-3 | S7, S9 | brief-service, brief.it | AC-26 | S5 | brief-grounding (regex, дедуп) |
| AC-4 | S10 | PrBriefSection | AC-27 | S5 | brief-grounding, brief-record |
| AC-5 | S8 | RiskPillRow, ReviewFocusList | AC-28 | S5 | brief-grounding |
| AC-6 | S7, S9, S10 | brief.it (2×GET, 0 calls), PrBriefSection | AC-29 | S2, S6, S7, S9, S10 | pulls-snapshot, brief.it, brief.test (key), PrBriefSection |
| AC-7 | S7, S9, S10 | brief.it (1 рядок, пізніший `generated_at`; старий handler не перезаписує) | AC-30 | S4, S10 | SmartDiffView (запізнілі групи), page.test |
| AC-8 | S7, S9 | brief.it (import + GET → 0 jobs/calls) | AC-31 | S4, S10 | FileCard, page.test |
| AC-9 | S7, S9, S10 | brief.it (2-й run 500; rollback), PrBriefSection | AC-32 | S6, S8, S10 | RiskPillRow, brief-refs, page.test |
| AC-10 | S7, S10 | brief-service, PrBriefSection | AC-33 | S4, S8 | RiskPillRow, ReviewFocusList, DiffTab |
| AC-11 | S2, S7 | brief-service | AC-34 | S4, S10 | DiffTab, page.test (reload) |
| AC-12 | S7, S9 | brief-service (queued/running від `scheduledAt`), brief.it | AC-35 | S10 | PrBriefSection |
| AC-13 | S6, S10 | brief.test, PrBriefSection | AC-36 | S8 | RiskPillRow |
| AC-14 | S7 | brief-service (options), llm-structured-retries (openrouter) | AC-37 | S10 | PrBriefSection (DOM order) |
| AC-15 | S7 | brief-service (log spy + `usage`) | AC-38 | S6, S8, S10 | PrBriefSection (keyed messages) |
| AC-16 | S7 | brief-service (override / default) | AC-39 | S8 | RiskPillRow |
| AC-17 | S3, S5, S7 | brief-input (+ Unicode, hard limit, never-cut > бюджету), brief-service (`job_failed`, 0 calls), project-context-reader | AC-40 | S5 | brief-input |
| AC-18 | S5, S7 | brief-hunks, brief-service (запит до провайдера) | AC-41 | S8 | InlineCodeText, RiskPillRow |
| AC-19 | S3, S7, S9 | brief.it (no intent, degraded blast, no clone) | AC-42 | S7, S9 | brief.it (404, limiter за workspace) |
| AC-20 | S5, S7 | brief-model-output (kind ×3), brief-service (`{"summary":1}`) | AC-43 | S7, S9 | brief-service (секрет у помилці), brief.it (grep record + log) |
| AC-21 | S1 | `diff` + typecheck | AC-44 | S0 | git log |
| AC-22 | S7 | brief-service (throw, hang) | AC-45 | S11 | PR body |
| AC-23 | S5, S9 | brief-grounding, brief.it | AC-46 | S11 | PR body |

Відкладених AC немає.
