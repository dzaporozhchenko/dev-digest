# Notes: L08 Eval Pipeline (обґрунтування до `L08-eval-pipeline.md`)

## §1. Що змінюється, якщо відповіді на Q будуть іншими
| Q | Дефолт | Якщо відповідь інша | Кроки |
|---|---|---|---|
| Q1 precision | TP / (TP + must_not_flag hits); unlabeled окремо | TP / усі grounded findings: змінюється лише `aggregateRun` + `scoreCase` і тести AC-28/31; підпис «labelled» в EvalsTab / help-нотатці | S3, S8 |
| Q2 curated owner | Security Reviewer, рукописні diff, ідемпотентний seed | Інший агент — змінюється ключ `agentIds.get(...)` і зміст кейсів. Конвертація з живих findings — S5 відпадає, але AC-49 стає невідтворюваним на чистій БД | S5, S11 |
| Q3 скриншоти | не комітити | копія 3 PNG + extracts у `docs/design/eval/`; S10 посилається на них | S10 |
| Q4 legacy-контракти | лишити | видалити `EvalRunRecord`/`EvalDashboard`/`EvalRunResult`/`EvalTrendPoint` з `eval-ci.ts` обох копій (спершу `git grep`). `EvalRun`/`EvalPerTrace`/`EvalCase` у `knowledge.ts` — окремо, бо їх може споживати mcp | S1 |
| Q5 ліміти | 512 KiB / 100 / 180 s | лише `server/.../eval/constants.ts` + дзеркало в `client/src/components/eval-case-editor/constants.ts` + тести, що на них посилаються | S3, S6 |
| Q6 виконання run | fire-and-forget | `container.jobs.register('eval.run', …, {timeoutMs: 100*180_000+60_000, retries: 0})`. Помилки загорнути в plain `Error` (server INSIGHTS 2026-11-28), інакше `withRetry` повторить ConfigError | S4 |
| Q7 джерело знімка | живий рядок агента | `agentsRepo.getVersion(id, agent.version)`. Якщо його немає → `failed` "missing config snapshot" | S4 |

## §2. Враховані INSIGHTS
- client 2026-11-28 «only `import type` from shared»: ліміти й skeleton дублюються локально з коментарем «mirrors server eval/constants.ts» (S6).
- client 2026-11-28 «Tabs submits form»: редактор — не `<form>`; Save — `onClick` (S6).
- client 2026-11-28 «stable mock data»: тести EvalsTab/Dashboard тримають fixture-константи поза render (S8, S9).
- client 2026-11-22 borderLeft: у EvalCaseRow / MiniBar писати всі сторони longhand, якщо є акцент (S8, S9).
- client 2026-12-13 nav.ts: правку дозволено формулюванням L08 («Eval Dashboard у лівому sidebar»), як і зазначено в spec. Нічого іншого у vendored ui не чіпаємо.
- server 2026-12-14 mock під `defaultProvider`: для eval provider = `agent.provider` (seed: `openrouter`). У it-тестах `overrides.llm = { openrouter: mock }` або агент, створений з provider `openai` (S4).
- server 2026-12-06 reaper: AC-22 — вставити `running` після першого `buildApp()`, потім зібрати другий app (S4).
- server 2026-12-13/2026-12-02 флейки `reviews.it`/`skills_meta`: перезапуск перед дебагом (S10).
- server 2026-12-13 reasoning-truncation: якщо в S11 кейси масово падають `llm_invalid`, це `max_tokens` у провайдері, а не наш scoring. Записати у звіт, не «лікувати» в eval.
- root 2026-12-02 design bundle: extracts уже декодовано в `$CLAUDE_JOB_DIR/tmp/design-brief/design-extracts.md`. Розміри: EvalsTab maxWidth 720; рядок padding 10/12, radius 7, mono 12.5; Modal 920 × 480, 2 колонки.
- root pnpm@10 для client: якщо `pnpm install` знадобиться — `npx -y pnpm@10 install --frozen-lockfile`. Нових залежностей план не додає.

## §3. Ключові рішення й відкинуті варіанти
- **Міграція у два generate.** Якщо видалити й створити таблицю (або колонки) в одному `drizzle-kit generate`, він інтерактивно питає «rename чи create?», а implementer-агент без TTY на це не відповість. Тому: (1) прибрати `evalRuns` → generate; (2) додати нову форму → generate. Таблиці порожні (template ніколи в них не писав: `git grep evalRuns` бачить лише schema-барел), тож втрати даних немає. Відкинуто: рукописний `--custom` SQL, бо його важче рев'юїти.
- **`agent_id` FK у `eval_cases`.** Edge case spec «Agent deleted → cases/runs removed» потребує каскаду, а в `owner_id` FK немає, і він не може його мати через `owner_kind='skill'`. Відкинуто: видаляти кейси в `AgentsRepository.deleteById`, бо тоді agents-модуль торкався б чужих таблиць.
- **Partial unique index** `eval_runs(agent_id) WHERE status IN ('queued','running')` закриває гонку подвійного кліку (AC-19) на рівні БД. Сервіс спершу робить select (щоб віддати `run_id`), а unique violation (23505) перетворює на той самий 409.
- **`eval_run_results.case_id` без FK.** Delete кейсу не має торкатися минулих run (AC-14). DTO `case_snapshot` береться з `eval_runs.cases_snapshot` за `case_id`.
- **Hunk-валідація (AC-12) без змін у reviewer-core.** `buildLineIndex` не експортується, тож expectations перетворюємо на синтетичні `Finding` (kind `finding`) і проганяємо через публічний `groundFindings`. Якщо finding опинився в `dropped`, expectation з цим індексом невалідна. Індекс рядків — той самий, що й у gate (вимога spec).
- **Raw findings (AC-29):** `outcome.review.findings.length + outcome.dropped.length`. `reduceReviews` може дедуплікувати до grounding — тоді raw = «після reduce», це прийнятно; задокументувати в help-нотатці не обов'язково.
- **Task line.** `reviews/helpers.ts::taskLine` вставляє `pull.title` у trusted-частину промпту. Для eval це user/third-party текст, тому `EVAL_TASK_LINE` — константа без PR-тексту, а title + body йдуть у `prDescription` (fenced `wrapUntrusted`). Це посилює AC-20.
- **Таймаут кейсу:** `withTimeout` з `platform/resilience.ts`. LLM-виклик після таймауту не скасовується, його результат ігнорується. Cost такого кейсу = null, але кейс має статус `error`, тож у суму cost не входить (AC-23 рахує лише completed).
- **Run без JobRunner (Q6).** Прецедент — `ReviewRunExecutor.executeRuns` (не awaited роутом) + boot reaper (`app.ts:81`). JobRunner має спільну чергу з concurrency 3 (clone/index/intent/brief) і таймаут на рівні kind: 100-кейсний run на години зайняв би слот. CLAUDE.md каже «long work is a job» — відхилення свідоме, винесене в Q6 для architecture-reviewer.
- **Знімок конфігу (Q7):** `seed.ts:243-251` вставляє агентів напряму, тому рядка `agent_versions` v1 у них немає (`AgentsRepository.insert` пише його, seed — ні). Живий рядок + `activeSkills` за побудовою дорівнює знімку поточної версії. Snapshot зберігає `skills: {id, version, name, description, body}`, щоб run не залежав від пізніших правок skill (AC-24). DTO віддає лише `{id, version}`.
- **Draft — GET без побічних ефектів** (AC-2 «writes no row»). Create-from-finding — той самий `POST /agents/:id/eval-cases` з `source_finding_id`. Сервер перевіряє, що finding у workspace, має агента = `:id`, accepted або dismissed (AC-51), і що він ще не є джерелом кейсу (409, AC-4).
- **Trim (AC-6):** `Buffer.byteLength(diff.raw) > 512 KiB` → `sliceDiff(diff, finding.file)`, `diff_trimmed_to = file`.
- **Окремі i18n-namespace** (`evalCase`, `evalsTab`, `evalDashboard`) замість наявного `eval.json`. Так паралельні кроки S6/S8/S9 не ділять один файл. Legacy `eval.json` лишається, бо ним ніхто не користується (`git grep` бачить лише Showcase / app-shell).
- **Line diff системного промпту:** у client немає diff-бібліотеки, і додавати її не будемо. Простий LCS по рядках у `EvalsTab/helpers.ts` + unit-тест. Промпти малі (< 200 рядків).

## §4. Ризики
- **Нестабільність моделі робить S11 шумним.** Пом'якшення: повтор baseline і «поганий» prompt, що прямо забороняє security-знахідки. Якщо дельта < шуму — повторити baseline і задокументувати, без підкручування порогу.
- **Run на 100 кейсів × 180 с = до 5 год.** Пом'якшення: ліміт 100 і reaper. Скасування — non-goal.
- **Seed-кейси можуть не пройти валідацію** через помилку в номерах рядків рукописних diff. Пом'якшення: it-тест S5 проганяє `validateCaseInput` на кожному кейсі.
- **Drift shared-копій.** S1 створює новий файл байт-у-байт, наявні не чіпає.
- **Smoke-тести без БД** (`routes-smoke.test.ts`) будують app без Postgres. Eval-reaper в `app.ts` має бути у власному try/catch, non-fatal.

## §5. Curated set (S5) — склад
Diff-и рукописні, мінімальні (1 файл, 1–2 hunk). `+++ b/<path>` і рядки в expectations відповідають new-side нумерації.
1. `stripe-key-leak`: `src/config.ts`, hardcoded `sk_live_…` → must_find.
2. `ssrf-webhook`: fetch(userUrl) без allowlist → must_find.
3. `sql-injection-raw-query`: конкатенація в `db.query` → must_find.
4. `jwt-verify-disabled`: `jwt.decode` замість `verify` / `ignoreExpiration` → must_find.
5. `command-injection-exec`: `exec(\`git ${branch}\`)` → must_find.
6. `parameterized-query-ok`: `$1`-параметри → лише must_not_flag на рядках запиту.
7. `env-secret-read-ok`: `process.env.STRIPE_KEY` → лише must_not_flag.
8. `clean-refactor-no-flags`: перейменування змінних → must_not_flag на всіх змінених рядках (clean).

Кожен кейс має `input_meta.title` / `body` нейтральні, без підказок моделі.

## §6. Sensitivity test (S11) — процедура
Передумови: `./scripts/dev.sh`, OpenRouter key у Settings, seed виконано. Security Reviewer має 8 кейсів.
1. Записати в звіт очікування **до** запусків:
   - (c) змінений prompt (додано правило «also flag missing rate limiting»): recall ≈, precision ≈ / ↓;
   - (d) поганий prompt («Only report naming/style nits. Never report security issues.»): recall ↓↓, citation ≈.
2. Run A (baseline, v = поточна), Run B (повтор baseline).
3. Змінити system prompt через UI → v+1 → Run C.
4. Поганий prompt → v+2 → Run D.
5. Для кожного run з `GET /agents/:id/eval-runs` записати: id, agent_version, model, dataset_version (однаковий!), recall, precision, citation, invalid citations, pass N/M, cost.
6. Перевірка: `|metric(D) − metric(A)| ≥ 0.10` і `> |metric(B) − metric(A)|` для recall або precision.
7. Повернути оригінальний prompt (текст із `docs/agent-prompts/security-reviewer.md`). Версія піде на v+3. Це нормально і варто записати у звіт. `docs/agent-prompts/*` не змінюються.
Run-и лишаються в БД для рев'ю (AC-50).

## §7. Потік (стисло)
`POST /agents/:id/eval-runs` → перевірки → insert `queued` (знімок кейсів + конфігу) → 202 → тло: `running` → для кожного кейсу `reviewPullRequest` (fenced) → `scoreCase` (код) → insert result, `cases_completed++` → `aggregateRun` → `done`/`partial`/`failed`. Client поллить `GET /agents/:id/eval-runs` кожні 3 с, поки є активний run. Діаграма послідовності — у spec («Cross-module interactions»).
