# Implementation Plan: Eval Pipeline (регресійний набір агента)

Branch: L08-eval-pipeline · Date: 2026-12-23 · Packages: server, client (+ shared, обидві копії); reviewer-core — без змін
Spec: `specs/eval-pipeline.md` (SPEC-2026-12-23-eval-pipeline, AC-1…AC-51 — авторитетні)
Execution mode: multi-agent (паралельно). Server і client розходяться по різних файлах після контрактів, тож 5 кроків ідуть паралельно. Граф: [S1 ‖ S2] → [S3 ‖ S6] → [S4 ‖ S5 ‖ S7 ‖ S8 ‖ S9] → [S10] → [S11 вручну]
Status: затверджено (2026-12-23). Q1–Q5 і Q7 — дефолти; Q6 — `container.jobs` (рішення користувача). Notes: `docs/plans/L08-eval-pipeline.notes.md`

## Мета і критерії готовності
Що з'являється в продукті:
- Accepted/dismissed finding можна перетворити на eval case (спершу перегляд у редакторі, без запису в БД).
- У вкладці **Evals** редактора агента — кейси, запуск на frozen-знімку, історія run, compare двох run.
- Сторінка `/eval` у sidebar.
- Scoring — чистий код (same file + overlapping lines), 0 LLM-викликів.

Критерії:
- [ ] Усі AC-1…AC-51 зі spec, ID ті самі.
- [ ] AC-45…48 (візуальні) — ручне порівняння скриншотів у S10.
- [ ] AC-50 — ручний sensitivity test у S11.

## Вимоги (перевірені)
- R1 Кейс зі знахідки: draft без запису, must_find / must_not_flag із підтвердженням, 409 на дубль, trim великого diff, 422 для невалідних finding → AC-1…7, AC-51
- R2 CRUD кейсу + валідація (ім'я, diff, hunk, суперечності), список із статусом → AC-8…15
- R3 Run: queued одразу, frozen-знімок кейсів і конфігу, ліміти, один активний run, ізоляція збою кейсу, reaper, cost → AC-16…24
- R4 Scoring без LLM: recall, precision, citation, invalid citations, pass, unlabeled → AC-25…32
- R5 Історія, polling, compare → AC-33…39
- R6 Dashboard і sidebar → AC-40…43
- R7 Tenancy → AC-44
- R8 Візуальна відповідність → AC-45…48
- R9 Seed ≥ 8 кейсів і sensitivity report → AC-49, AC-50
- Дефолти spec (припущення, підтвердьте):
  - Q1: precision рахується по labelled outcomes.
  - Q2: seed для Security Reviewer.
  - Q3: скриншоти не комітимо.
  - Q4: legacy-контракти не чіпаємо.
  - Q5: ліміти 512 KiB / 100 кейсів / 180 с.

## Поза обсягом
- Усі Non-goals зі spec: per-case Run, Run on save, Promote, Run all agents, trend chart, sparklines, alert-банер, Files tab, skill-owned кейси, MCP, cancel.
- Зміни в `reviewer-core`, `e2e/`, `mcp/`.
- Видалення legacy eval-контрактів і `messages/en/eval.json` (за Q4 вони лишаються як є).

## Ключові місця
| Місце | Що там / навіщо |
|---|---|
| `server/src/db/schema/eval.ts:7-35` | `eval_cases` / `eval_runs` (per-case, порожні) — змінюємо форму |
| `server/src/db/schema.ts:37,74-75` | barrel + об'єкт `schema` — додати `evalRunResults` |
| `server/src/modules/reviews/run-executor.ts:220-247` | Зразок виклику `reviewPullRequest`. Repo-intel, specs та intent у eval НЕ передаємо |
| `server/src/modules/reviews/helpers.ts:90,107` | `taskLine` (містить PR title, у eval НЕ використовувати), `skillPromptBlock` (використати) |
| `server/src/modules/reviews/repository/review.repo.ts:154` | `findingContext` → finding + review + pull, через `container.reviewRepo` |
| `server/src/modules/reviews/findings.ts:17-20` | Патерн tenancy для finding (`pull.workspaceId`) |
| `server/src/platform/diff-loader.ts:18` | `loadDiff`. 0 файлів → помилка AC-5 |
| `reviewer-core/src/index.ts` | `groundFindings` (AC-12, підставляємо expectations як findings), `sliceDiff` (AC-6), `reviewPullRequest` |
| `reviewer-core/src/review/run.ts:100-118` | `ReviewOutcome`: raw = `review.findings.length + dropped.length`; `costUsd: null` = ціна невідома |
| `server/src/modules/agents/repository.ts:73,216` | `getById`, `activeSkills` (рядки skill з `version` і `body`) через `container.agentsRepo` |
| `server/src/app.ts:81-87` | Boot-reaper agent_runs. Поруч ставимо eval-reaper (try/catch, non-fatal) |
| `server/src/modules/index.ts:33-50` | Реєстрація модуля |
| `server/src/platform/errors.ts:7` | `AppError('conflict', msg, 409, details)` — окремого класу не треба |
| `server/src/db/seed.ts:243-255,265` | `agentIds` + ідемпотентний патерн `seedAgentSkills` |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx:88-110` | Блок actions — сюди кнопка |
| `client/.../ReviewRunAccordion/ReviewRunAccordion.tsx:155`, `.../DiffTab/DiffTab.tsx:73-81` | Тут рендеряться FindingCard/FindingsPanel, тут є `review.agent_id` |
| `client/src/app/agents/[id]/page.tsx:15`, `.../AgentEditor/constants.ts`, `AgentEditor.tsx:25-30` | Таби (`agents.json` уже має `editor.tabs.evals`) |
| `client/src/vendor/ui/nav.ts:21-33` | `NAV`. `activeKeyFor` уже повертає `"eval"` для `/eval` (`components/app-shell/helpers.ts:35`) |
| `client/src/lib/api.ts:65-73` | `api.get/post/put/del` — змін не треба |
| `git show upstream/reference/full-build:client/src/app/eval/_components/EvalDashboard/_components/MiniBar/MiniBar.tsx` (і `.../EvalCaseEditor/_components/DiffView/`) | Prior art для MiniBar і DiffView. Модель даних там інша — НЕ переносити |

## Обмеження, що впливають на кроки
- Client імпортує з `@devdigest/shared` лише `import type`. Ліміти (512 KiB тощо) дублюємо локально з коментарем «mirrors» (client INSIGHTS 2026-11-28).
- `Tabs` усередині `<form>` сабмітить форму. Редактор не робимо `<form>` або обгортаємо таби в `onClickCapture` (client INSIGHTS).
- Mock-дані хуків у тестах — стабільні посилання (client INSIGHTS).
- Seeded агенти використовують provider `openrouter`. It-тести реєструють `MockLLMProvider` під provider агента (server INSIGHTS, 2026-12-14).
- It-тест AC-22: рядок `running` вставляти ПІСЛЯ `buildApp()` (server INSIGHTS, 2026-12-06).
- `drizzle-kit generate` питає інтерактивно, коли drop і create таблиці йдуть в одному кроці. Тому генеруємо двічі (S2).
- Правка vendored `nav.ts` дозволена: spec вважає завдання L08 явним дозволом (client INSIGHTS 2026-12-13).

## Контракти і дані
- **Shared:** новий `contracts/eval-pipeline.ts` у ОБОХ копіях + рядок у barrel обох `index.ts`. Наявні `Eval*` не змінюються.
  - Імена: `EvalExpectation`, `AgentEvalCase`, `AgentEvalCaseInput`, `EvalCaseDraft`, `EvalRunStatus`, `EvalRunStarted`, `EvalRunSummary`, `EvalCaseResult`, `EvalRunDetail`, `EvalConfigSnapshot`, `EvalOverview`.
  - Поля — дослівно з розділу spec «Shapes». `EvalConfigSnapshot` = provider, model, system_prompt, strategy, `skills: {id, version}[]`.
- **БД:**
  - `eval_cases`: + `agent_id` (FK agents, cascade), + `source_finding_id` (FK findings, set null, unique), + `created_at`, `updated_at`, + unique `(agent_id, name)`. `owner_kind='agent'`, `owner_id=agent_id`.
  - `eval_runs` перестворюється на run-level:
    - ідентичність: `workspace_id`, `agent_id` (cascade);
    - статус: `status`, `error`, `started_at`, `finished_at`;
    - знімок: `agent_version`, `provider`, `model`, `dataset_version`, `config_snapshot` jsonb, `cases_snapshot` jsonb;
    - прогрес: `cases_total`, `cases_completed`, `cases_errored`;
    - метрики: `recall`, `precision`, `citation_rate` (усі null-able), `invalid_citations`, `unlabeled_findings`, `passed`, `cost_usd`;
    - індекси: partial unique `(agent_id) WHERE status IN ('queued','running')`; `(workspace_id, started_at desc)`.
  - Нова `eval_run_results`: `run_id` (cascade), `case_id` без FK (AC-14), status, error, лічильники, `detail` jsonb (matched / missed / violated / findings), `duration_ms`, `cost_usd`.
- **API** (усі зі standard error envelope):
  - `GET /findings/:id/eval-draft`
  - `GET|POST /agents/:id/eval-cases`
  - `PUT|DELETE /eval-cases/:id`
  - `POST /agents/:id/eval-runs` (202), `GET /agents/:id/eval-runs`
  - `GET /eval-runs/:id`
  - `GET /eval/overview`

## Кроки
### S1. Shared-контракти
- **Файли:** `server/src/vendor/shared/contracts/eval-pipeline.ts` (новий), `client/src/vendor/shared/contracts/eval-pipeline.ts` (новий, байт-у-байт), `server/src/vendor/shared/index.ts`, `client/src/vendor/shared/index.ts`
- **Дія:** Zod-схеми з розділу «Контракти». Expectation: `end_line ≥ start_line` через refine. Спершу `diff` двох копій.
- **Скіли:** `zod`, `typescript-expert` · **Залежить від:** — · **Паралельно з:** S2
- **Готово, коли:** обидві копії ідентичні (`diff` порожній), typecheck server і client зелений.
- **Перевірка кроку:** `cd server && pnpm typecheck`; `cd client && pnpm typecheck`

### S2. Схема БД і міграції
- **Файли:** `server/src/db/schema/eval.ts`, `server/src/db/schema.ts`, `server/src/db/rows.ts`, нові `server/src/db/migrations/0015_*.sql` і `0016_*.sql` (+ `meta/`)
- **Дія:**
  1. Прибрати старий `evalRuns` → `pnpm db:generate` (DROP TABLE).
  2. Додати нові таблиці й колонки → `pnpm db:generate` (лише CREATE/ADD).
  3. Переглянути SQL → `pnpm db:migrate`.
  - Додати row-типи в `rows.ts`.
- **Скіли:** `drizzle-orm-patterns`, `postgresql-table-design` · **Залежить від:** — · **Паралельно з:** S1
- **Готово, коли:** дві нові міграції застосовуються на чистій БД, typecheck зелений.
- **Перевірка кроку:** `cd server && pnpm db:migrate && pnpm typecheck`

### S3. Чиста логіка eval (scoring, валідація, dataset version)
- **Файли:** `server/src/modules/eval/constants.ts`, `scoring.ts`, `validation.ts` (усі нові), `server/test/eval-scoring.test.ts`, `server/test/eval-validation.test.ts` (нові)
- **Дія:**
  - `scoring.ts`:
    - `normalizePath`, `overlaps`;
    - `scoreCase(snapshotCase, {kept, dropped})` → `EvalCaseResult`: one-to-one must_find, FP, unlabeled;
    - `aggregateRun(results)` → метрики, `passed`, cost (null, якщо хоч один completed має null);
    - `datasetVersion(cases)` = sha256 від відсортованих per-case хешів (diff, meta, expectations) → 12 hex.
  - `validation.ts`:
    - `validateCaseInput` → `ValidationError` з `details.field` / `details.index` (AC-11…13); hunk-перевірка через `groundFindings`;
    - `trimDiff(raw, file)` через `sliceDiff` (AC-6);
    - `parseUnifiedDiff` з `adapters/git/diff-parser.ts`.
  - Ліміти — у `constants.ts`.
- **Скіли:** `typescript-expert`, `zod` · **Залежить від:** S1 · **Паралельно з:** S6
- **Готово, коли:** unit-тести покривають AC-6, 11–13, 17, 25–32; scorer викликають із provider, що кидає помилку на будь-який виклик.
- **Перевірка кроку:** `cd server && pnpm exec vitest run test/eval-scoring.test.ts test/eval-validation.test.ts`

### S4. Server-модуль eval (repository, service, runner, routes)
- **Файли:** `server/src/modules/eval/repository.ts`, `service.ts`, `runner.ts`, `routes.ts` (нові); `server/src/modules/index.ts`, `server/src/app.ts`, `server/README.md` (API map); `server/test/eval.it.test.ts` (новий)
- **Дія:**
  - `service`:
    - draft: `findingContext` → tenancy → 422 (AC-51) → `existing_case_id` → `loadDiff` (0 файлів → `ExternalServiceError`) → trim;
    - CRUD кейсів через S3-валідацію. Дублі → `AppError` 409 (`details.case_id`). Source finding іншого агента → 422;
    - overview.
  - `runner`:
    - `start`: ліміти, 409 з `details.run_id` (також ловить unique violation), знімок агента + `activeSkills` (з body), insert `queued` → повертає id;
    - тло: job `eval.run` через `container.jobs.register('eval.run', …, {timeoutMs: 100*180_000+60_000, retries: 0})` (Q6 = jobs; помилки загортати в plain `Error`, див. notes §1). `start` робить `container.jobs.enqueue` після insert `queued`. `container.llm(provider)` — помилка → `failed`;
    - кожен кейс: `withTimeout(reviewPullRequest(...), 180 s)` з `prDescription = title + body`, trusted `EVAL_TASK_LINE` без PR-тексту, без repoMap/callers/specs/intent;
    - `scoreCase` → insert result → інкремент прогресу; наприкінці `aggregateRun` → `done` / `partial` / `failed`;
    - `reapStale()`.
  - `routes`: schema-first, `getContext` у кожному handler.
- **Скіли:** `fastify-best-practices`, `drizzle-orm-patterns`, `zod`, `typescript-expert` · **Залежить від:** S1, S2, S3 · **Паралельно з:** S5, S7, S8, S9
- **Готово, коли:** it-тести покривають AC-2, 4, 5, 7, 8, 11–14, 16, 18–24, 33, 41, 42, 44, 51 (MockLLM під provider агента; на AC-23 — fake-провайдер із `costUsd: null`).
- **Перевірка кроку:** `cd server && pnpm typecheck && pnpm exec vitest run test/eval.it.test.ts test/routes-smoke.test.ts`

### S5. Curated seed (≥ 8 кейсів Security Reviewer)
- **Файли:** `server/src/db/seed-evals.ts` (новий), `server/src/db/seed.ts`, `server/test/eval-seed.it.test.ts` (новий)
- **Дія:** 8 рукописних кейсів (склад — у notes §5): ≥ 5 must_find, ≥ 2 тільки must_not_flag, 1 clean. Insert з `onConflictDoNothing` по `(agent_id, name)`. Виклик після `agentIds` у `seed.ts`.
- **Скіли:** `drizzle-orm-patterns` · **Залежить від:** S2, S3 · **Паралельно з:** S4, S7, S8, S9
- **Готово, коли:** після подвійного seed кейсів ≥ 8, склад як в AC-49, кожен проходить `validateCaseInput`.
- **Перевірка кроку:** `cd server && pnpm exec vitest run test/eval-seed.it.test.ts`

### S6. Client: хуки, nav, спільний редактор кейсу
- **Файли:**
  - `client/src/lib/hooks/eval.ts` (новий), `eval.test.ts` (новий), `hooks/index.ts`
  - `client/src/vendor/ui/nav.ts` (item `{key:"eval", label:"Eval Dashboard", icon:"Gauge", href:"/eval"}`)
  - `client/messages/en/evalCase.json` (новий)
  - `client/src/components/eval-case-editor/{EvalCaseEditor.tsx, EvalCaseFromFinding.tsx, DiffView.tsx, helpers.ts, constants.ts, styles.ts, index.ts, EvalCaseEditor.test.tsx}` (нові)
- **Дія:**
  - Хуки на всі 9 routes. `runsRefetchInterval(data)` → 3000 мс, поки є активний run; інакше false (AC-34).
  - Редактор (Modal 920, макет N3, AC-48):
    - Name + таби Diff / PR meta;
    - Expected JSON з бейджем valid/invalid і Finding skeleton;
    - чекбокс підтвердження для must_not_flag, notice про trim, Open existing case;
    - last-run strip;
    - помилка 422/409 не стирає введене.
  - `EvalCaseFromFinding` — draft-хук → редактор або ErrorState (AC-5).
- **Скіли:** `next-best-practices`, `react-best-practices`, `react-testing-library` · **Залежить від:** S1 · **Паралельно з:** S3
- **Готово, коли:** тести AC-2, 3, 9, 10, 11 (input зберігається) і AC-34 (interval) зелені.
- **Перевірка кроку:** `cd client && pnpm exec vitest run src/components/eval-case-editor src/lib/hooks/eval.test.ts && pnpm typecheck`

### S7. FindingCard → «Turn into eval case»
- **Файли:** `FindingCard.tsx`, `FindingCard.test.tsx`, `FindingsPanel/FindingsPanel.tsx`, `ReviewRunAccordion/ReviewRunAccordion.tsx`, `DiffTab/DiffTab.tsx` (усі в `client/src/app/repos/[repoId]/pulls/[number]/_components/`)
- **Дія:**
  - Новий optional prop `evalEligible`. Кнопка показується лише при `evalEligible && (accepted || dismissed)` і відкриває `EvalCaseFromFinding`.
  - Accordion передає `!!review.agent_id`. DiffTab будує Set review id з `agent_id`.
- **Скіли:** `react-best-practices`, `react-testing-library` · **Залежить від:** S6 · **Паралельно з:** S4, S5, S8, S9
- **Готово, коли:** тест AC-1 (accepted / dismissed / undecided / без агента) зелений.
- **Перевірка кроку:** `cd client && pnpm exec vitest run FindingCard FindingsPanel`

### S8. Вкладка Evals в AgentEditor
- **Файли:**
  - `client/src/app/agents/[id]/page.tsx` (`VALID_TABS`), `AgentEditor/constants.ts`, `AgentEditor/AgentEditor.tsx`
  - `client/messages/en/evalsTab.json` (новий)
  - `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/**` (новий): `EvalsTab`, `_components/{EvalCaseRow, RunsTable, CompareRunsModal}`, `helpers.ts` (lineDiff LCS, deltas), тести
- **Дія:**
  - Header: бейдж `passed / total`, Run eval (disabled + tooltip), New eval case.
  - Рядки: icon з aria-label, result line, expectation badge, Edit / Delete з confirm.
  - Help-нотатка про limits scoring.
  - RunsTable: колонки AC-33, чекбокси, `N selected`, Compare (AC-36).
  - Compare: 4 метрик-картки, prompt diff plain-text, config-зміни, попередження про dataset (AC-37…39).
- **Скіли:** `next-best-practices`, `react-best-practices`, `react-testing-library` · **Залежить від:** S6 · **Паралельно з:** S4, S5, S7, S9
- **Готово, коли:** тести AC-15, 33, 35–39 + unit на `lineDiff` зелені.
- **Перевірка кроку:** `cd client && pnpm exec vitest run src/app/agents && pnpm typecheck`

### S9. Сторінка `/eval`
- **Файли:** `client/src/app/eval/page.tsx`, `client/src/app/eval/_components/EvalDashboard/**` (`EvalDashboard`, `_components/MiniBar`, helpers, тест), `client/messages/en/evalDashboard.json` (усі нові)
- **Дія:**
  - Тонкий page + AppShell.
  - Картки агентів → `/agents/:id?tab=evals`.
  - Таблиця recent runs (≤ 20) з MiniBar і status badge.
  - Empty state з лінком на Agents.
- **Скіли:** `next-best-practices`, `react-best-practices`, `react-testing-library` · **Залежить від:** S6 · **Паралельно з:** S4, S5, S7, S8
- **Готово, коли:** тести AC-41…43 + AC-40 (`NAV` містить `eval`, `activeKeyFor("/eval")`) зелені.
- **Перевірка кроку:** `cd client && pnpm exec vitest run src/app/eval && pnpm typecheck`

### S10. Інтеграційна перевірка, візуал, docs
- **Файли:** `client/README.md` (route map), `server/INSIGHTS.md` / `client/INSIGHTS.md` (лише якщо є що записати)
- **Дія:**
  - `scripts/gates.sh server client`.
  - `./scripts/dev.sh` → `agent-browser`: `open http://localhost:3000/eval` → `screenshot $CLAUDE_JOB_DIR/tmp/eval-*.png` (dashboard, Evals tab, compare, editor).
  - Структурно порівняти з макетами AC-45…48 (шляхи до них — у spec).
  - Розбіжності — пунктами у звіті.
- **Скіли:** — · **Залежить від:** S4, S5, S7, S8, S9 · **Паралельно з:** —
- **Готово, коли:** gates зелені; кожна розбіжність з макетом або виправлена, або названа у звіті (зі шляхами скриншотів).
- **Перевірка кроку:** `./scripts/gates.sh server client`

### S11. Sensitivity test (вручну, з реальним LLM; не CI)
- **Файли:** `docs/evals/L08-sensitivity-test.md` (новий)
- **Дія:** процедура — у notes §6.
  1. Спершу записати очікуваний напрям кожної метрики.
  2. Прогнати baseline → baseline повторно → змінений prompt → поганий prompt на одному `dataset_version`.
  3. Повернути оригінальний prompt (джерело — `docs/agent-prompts/security-reviewer.md`).
- **Залежить від:** S10 · **Готово, коли:** звіт містить усі поля AC-50; падіння recall або precision ≥ 0.10 і більше за шум.

## План тестування
| Рівень | Файл | Що перевіряє |
|---|---|---|
| server unit | `test/eval-scoring.test.ts` | AC-17, 25–32 |
| server unit | `test/eval-validation.test.ts` | AC-6, 11–13 |
| server it | `test/eval.it.test.ts` | AC-2, 4, 5, 7, 8, 11–14, 16, 18–24, 33, 41, 42, 44, 51 |
| server it | `test/eval-seed.it.test.ts` | AC-49 |
| client | `eval-case-editor/EvalCaseEditor.test.tsx`, `hooks/eval.test.ts` | AC-2, 3, 9–11, 34 |
| client | `FindingCard.test.tsx` | AC-1 |
| client | `EvalsTab/**/*.test.tsx` | AC-15, 33, 35–39 |
| client | `EvalDashboard.test.tsx` | AC-40–43 |
| manual | S10 скриншоти / S11 звіт | AC-45–48 / AC-50 |

Фінальна перевірка — `scripts/gates.sh` (server, client).

## CI
- Зміни не потрібні: нових крос-пакетних ребер немає. Server уже споживає reviewer-core, а `server/src/vendor/shared/**` уже є у фільтрах reviewer-core і mcp.

## Передача рецензентам
- **Архітектура:**
  - run виконується як job `eval.run` у `container.jobs` (Q6, рішення користувача);
  - знімок конфігу з живого рядка агента, а не з `agent_versions` (Q7);
  - drop + recreate `eval_runs`;
  - `agent_id` FK у `eval_cases` поруч з `owner_id`;
  - імпорт `skillPromptBlock` з `reviews/helpers.ts`.
- **Безпека:**
  - tenancy: draft (через `pull.workspaceId`), `/eval-cases/:id`, `/eval-runs/:id`;
  - PR title/body йдуть лише через `prDescription` (fenced), `EVAL_TASK_LINE` без untrusted тексту;
  - expectations / title / prompt-diff рендеряться як plain text (без `Markdown`);
  - у `config_snapshot` немає ключів;
  - ліміт 512 KiB < bodyLimit 1 MiB.

## Відкриті питання й рекомендації
1. **Q1–Q5** зі spec. Плануємо за дефолтами. Кроки, що зміняться за іншої відповіді, — notes §1. Q1 → S3 (+ підписи в S8); Q2 → S5; Q3 → S10; Q4 → S1; Q5 → S3 + S6.
2. **Q6** Як виконувати run? Варіанти: fire-and-forget promise, як у review-runs; чи `container.jobs` (`retries:0`, timeout 5 год, але займає 1 з 3 слотів спільної черги clone/index). **Рішення користувача: `container.jobs` (кількість слотів не проблема) + boot-reaper для завислих `running`.**
3. **Q7** Seeded агенти не мають рядка v1 в `agent_versions` (`seed.ts` вставляє напряму). **За замовчуванням:** знімок беремо з поточного рядка агента + `activeSkills`, `agent_version = agents.version`. Альтернатива — падати з помилкою, як буквально пише spec, але тоді seeded агент без правок не запуститься.
- **Rec1:** окремим тікетом додати v1 `agent_versions` для seeded агентів.
- **Rec2:** скриншоти покласти в `docs/design/` (Q3 = так), щоб AC-45…47 можна було перевірити й пізніше.
