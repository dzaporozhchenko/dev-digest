# Development Plan: локальний MCP-сервер `devdigest-mcp` (M4, частина 1)

Branch: `L04-lab` (перейменовано з `mcp-server` на прохання користувача) · Date: 2026-12-06 · Packages: **mcp (новий)**, server, shared (обидві копії), scripts, CI
Status: **затверджено 2026-12-06** (рішення щодо Q1–Q6 і Zod — у розділі «Рішення» нижче; вони мають пріоритет над notes) · Notes: `docs/plans/L04-lab.notes.md`

## Мета і критерії готовності
Claude Code через проєктний `.mcp.json` запускає stdio-сервер `mcp/`, який як тонкий адаптер над HTTP API `127.0.0.1:3001` дає 5 інструментів: `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius` (заглушка).
- [ ] AC1 `tools/list` повертає рівно 5 інструментів у фіксованому порядку, кожен з `inputSchema` (рукописний JSON Schema, без top-level `oneOf/anyOf/allOf`), явними `annotations`; усі, крім заглушки, мають `outputSchema`.
- [ ] AC2 Кожен успішний результат містить `structuredContent` **і** text-блок із тим самим JSON; помилки — `isError: true` з дієвим текстом; JSON-RPC помилки лише для протокольних збоїв.
- [ ] AC3 `run_agent_on_pr` → `{pr_id, status:"running", runs:[{run_id, agent_id, agent_name}]}`; `get_findings(run_id)` → `running|done|failed|cancelled` + знахідки, коли `done`.
- [ ] AC4 PR задається або `pr_id`, або `repo`+`pr_number` (рівно один спосіб); неімпортований PR → `isError` з підказкою імпорту; жодного auto-import і жодних викликів GitHub-синку з MCP.
- [ ] AC5 `list_agents` не повертає `system_prompt`; відповіді за замовчуванням < 10k токенів (бюджет символів + обрізання з підказкою звузити запит).
- [ ] AC6 stdout — лише протокол; логи — stderr; процес завершується при закритті stdin; секрети/env не логуються й не повертаються.
- [ ] AC7 Нові server routes `GET /runs/:id` і `GET /pulls/lookup` мають Zod-схеми (params/querystring/response), tenancy за `workspaceId`, покриті it-тестами; контракт у **обох** копіях shared.
- [ ] AC8 `scripts/gates.sh mcp` і новий `.github/workflows/mcp.yml` запускають typecheck + тести `mcp/`.

## Поза обсягом
- Апгрейд Zod 3→4 у репо; Zod у SDK (рішення 1).
- Реальний blast radius і будь-який HTTP route для нього.
- Auto-import PR / тригер екстракції конвенцій з MCP.
- Tasks extension, SSE-стрімінг у MCP, `cancel_run`-інструмент.
- Зміни `local-only.ts`, CORS, auth; зміни `client/` (крім дзеркала shared).
- Встановлення залежностей `mcp/` у `scripts/dev.sh` (див. Q6).

## Ключові місця
| Місце | Що там / навіщо |
|---|---|
| `server/src/modules/reviews/routes.ts:26-44` | `POST /pulls/:id/review` (`agentId`/`all`, ліміт 10/хв) — викликає `run_agent_on_pr` |
| `server/src/modules/reviews/service.ts:103-138` | fire-and-forget: run-рядки створюються одразу, рев'ю — у фоні |
| `server/src/modules/reviews/routes.ts:96-106` | `GET /pulls/:id/runs(/active)` — сусіди нового `GET /runs/:id` |
| `server/src/modules/reviews/repository/run.repo.ts:41-70` | `listRunsForPull` → `RunSummary`; аналог запиту для `getRun` |
| `server/src/modules/reviews/repository/review.repo.ts:66` | `reviewsForPull` (join `reviews.run_id`→`agent_runs`); аналог для `reviewForRun` |
| `server/src/modules/reviews/helpers.ts` (`reviewToDto`) | DTO рев'ю/знахідок для відповіді `GET /runs/:id` |
| `server/src/modules/reviews/run-executor.ts:239-249` | рівно один `reviews`-рядок на `runId` |
| `server/src/vendor/shared/contracts/trace.ts:99-121` | `RunSummary` (без `pr_id`) |
| `server/src/vendor/shared/contracts/review-api.ts:21-55` | `ReviewRecord`, `ReviewRunResponse`; застарілий коментар «synchronous» :49 |
| `server/src/modules/pulls/routes.ts:26-80` | `GET /repos/:id/pulls` **синкає з GitHub і upsert-ить PR** — MCP його не викликає |
| `server/src/modules/pulls/routes.ts:171-190` | `GET /pulls/:id` теж ходить у GitHub — MCP його не викликає |
| `server/src/db/schema/pulls.ts:31`, `repos.ts:14,22` | унікальність `(repo_id, number)` і `(workspace_id, full_name)` |
| `server/src/modules/agents/routes.ts:84` + `knowledge.ts:183-201` | `GET /agents` → `Agent[]` з `system_prompt` |
| `server/src/modules/conventions/routes.ts:27` + `contracts/conventions.ts:45-50` | `GET /repos/:id/conventions` → `{candidates, last_run}` |
| `server/src/modules/repos/service.ts:109` | `GET /repos` — чисте читання, є `full_name` |
| `server/src/modules/repo-intel/service.ts:219` | `getBlastRadius(repoId, changedFiles)` — майбутня форма входу заглушки |
| `server/src/modules/intent/routes.ts:19-26` | аналог route з `response`-схемою |
| `server/src/platform/local-only.ts:12-14` | запити без `Origin` проходять (згадано MCP) — не змінювати |
| `server/src/app.ts:108-111` | глобальний ліміт 120/хв (вимкнено в test) |
| `server/test/routes-smoke.test.ts:68-79` | аналог unit-тесту «422 до БД» |
| `server/test/reviews.it.test.ts`, `test/helpers/runs.ts` | аналог it-тесту рев'ю + `waitForPrRuns` |
| `scripts/gates.sh:23,30,99-123` | `PKGS_ALL`, парсинг аргументів, `case` пакетів |
| `.github/workflows/reviewer-core.yml` | шаблон npm-workflow для `mcp.yml` |

## Обмеження, що впливають на кроки
- Модуль = routes/service/repository; DB лише в `repository.ts`; schema-first; `getContext` + `workspaceId` — `server/CLAUDE.md` → Module anatomy, Rules.
- Shared: новий файл `contracts/` + re-export у barrel, **обидві копії** в одному кроці; barrel-и зараз ідентичні (`diff` перевірено) — `/CLAUDE.md` → Project-wide rules.
- `mcp/` імпортує з `@devdigest/shared` **лише типи** (`import type`) через tsconfig path alias на `../server/src/vendor/shared/index.ts` (рішення Q2). Shared імпортує тільки `zod`; з місця файлу він резолвиться в `server/node_modules/zod` (v3), а власний код `mcp/` — у `mcp/node_modules/zod` (v4). Глобальний `paths` для `zod` у `mcp/tsconfig.json` **не** додавати. Наслідок: typecheck `mcp/` потребує встановлених залежностей `server/` — нове ребро `mcp → server/src/vendor/shared` для CI.
- Не workspace: власні `package.json` + `package-lock.json` (npm) — `/CLAUDE.md`.
- `fastify-best-practices` пропонує JSON Schema у routes → у проєкті Zod type provider; перемагає `server/CLAUDE.md`.
- У `mcp/` — пряма залежність `zod@^4` (рішення користувача). `inputSchema`/`outputSchema` інструментів лишаються рукописним JSON Schema (рішення 1); Zod 4 використовується для runtime-валідації аргументів інструментів у handler-ах (замість ручних перевірок) і, якщо SDK того вимагає, як peer. Zod-схеми зі shared у SDK не передаються.

## Контракти і дані
- **Shared (нове):** `contracts/mcp-lookups.ts` в `server/src/vendor/shared/` **і** `client/src/vendor/shared/` + `export *` в обох `index.ts`:
  - `RunDetail = { run: RunSummary.extend({ pr_id: string|null }), review: ReviewRecord | null }`
  - `PrLookupQuery = { repo: /^[\w.-]+\/[\w.-]+$/, number: coerce int ≥1 }`
  - `PrRef = { id, repo_id, repo_full_name, number, title, author, head_sha }`
- **Коментар:** `review-api.ts:49` «(synchronous)» → «fire-and-forget; `reviews` завжди `[]`» (обидві копії, форма не змінюється).
- **Схема БД:** без змін, міграцій немає.
- **API (нове):** `GET /runs/:id` → 200 `RunDetail` | 404; `GET /pulls/lookup?repo=&number=` → 200 `PrRef` | 404 | 422. Лише persisted-дані, без GitHub.
- **MCP-інструменти** (повні JSON Schema — notes §4):

| Tool | Вхід (плоскі опційні поля) | Вихід | annotations |
|---|---|---|---|
| `list_agents` | `include_disabled?:bool=true` | `{agents:[{id,name,description,provider,model,enabled,strategy,skill_count}]}` | RO, closed |
| `run_agent_on_pr` | `pr_id?` \| `repo?`+`pr_number?`; `agent_id?` \| `agent_name?` \| `all?:true` | `{pr_id,repo,pr_number,status:"running",runs[],next}` | write, non-destr., non-idem., open |
| `get_findings` | `run_id` (uuid), `response_format?:concise\|detailed=concise`, `min_severity?`, `limit?:1..100=20`, `include_dismissed?:false` | `{run_id,status,agent_name,pr_id,error?,verdict?,score?,counts,findings[],truncated,hint?}` | RO, closed |
| `get_conventions` | `repo?` \| `repo_id?`; `status?:accepted\|pending\|rejected\|all=accepted`; `limit?:1..100=30`; `include_evidence?:false` | `{repo,last_run,counts,conventions[],truncated,hint?}` | RO, closed |
| `get_blast_radius` | `pr_id?` \| `repo?`+`pr_number?`; `files?:string[]≤200` | — (`isError`, `not_implemented`) | RO, closed |

## Кроки
### S0. Верифікація SDK v2 (без коду)
- **Файли:** — (результат — у notes §2 через planner/researcher, або коментар у PR)
- **Дія:** `npm view @modelcontextprotocol/server version peerDependencies exports`; те саме для `@modelcontextprotocol/client` (InMemoryTransport/Client). Підтвердити API рукописного JSON Schema (`fromJsonSchema` або сирий `inputSchema`), `ctx.mcpReq.signal`, поведінку stdio при EOF.
- **Скіли:** `typescript-expert` · **Залежить від:** —
- **Готово, коли:** зафіксовано версії, чи є `zod` обов'язковим peer, назва API схем; якщо `fromJsonSchema` немає — fallback: низькорівневий `Server` + обробники `tools/list`/`tools/call` (notes §2).
- **Перевірка:** вивід `npm view` прикладено до PR.

### S1. Shared-контракт (обидві копії)
- **Файли:** `server/src/vendor/shared/contracts/mcp-lookups.ts` (новий), `client/src/vendor/shared/contracts/mcp-lookups.ts` (новий, ідентичний), обидва `index.ts` (змінити), обидва `contracts/review-api.ts` (лише коментар :49)
- **Дія:** спершу `diff` копій; додати схеми з «Контракти і дані»; `RunSummary`/`ReviewRecord` імпортувати, не змінювати.
- **Скіли:** `zod`, `typescript-expert` · **Залежить від:** —
- **Готово, коли:** `diff` двох нових файлів порожній; barrel-и ідентичні.
- **Перевірка:** `cd server && pnpm typecheck`; `cd client && npx -y pnpm@10 typecheck`; кейс у `server/test/contracts.test.ts` (parse фікстур `RunDetail`, `PrRef`).

### S2. `GET /runs/:id`
- **Файли:** `reviews/repository/run.repo.ts` (+`getRun(db, ws, runId)`), `reviews/repository/review.repo.ts` (+`reviewForRun(db, ws, runId)`), `reviews/repository.ts` (делегати), `reviews/service.ts` (+`getRun` → `RunDetail`, 404 через `NotFoundError`), `reviews/routes.ts` (route + `response: {200: RunDetail}`, оновити шапку)
- **Дія:** обидва запити фільтрують `workspaceId`; ім'я агента — join `agents`; знахідки через `reviewToDto`.
- **Скіли:** `fastify-best-practices`, `drizzle-orm-patterns`, `zod` · **Залежить від:** S1
- **Готово, коли:** running-run → `review:null`; done → review зі знахідками; чужий workspace/неіснуючий → 404; не-uuid → 422.
- **Перевірка:** `pnpm exec vitest run test/runs-lookup.it.test.ts test/routes-smoke.test.ts`.

### S3. `GET /pulls/lookup`
- **Файли:** `server/src/modules/pulls/repository.ts` (новий: `findPullByRepoAndNumber(db, ws, fullName, number)`), `pulls/routes.ts` (route з `querystring: PrLookupQuery`, `response: {200: PrRef}`; оновити шапку)
- **Дія:** join `repos` за `lower(full_name)` + `workspaceId`; без `container.github()`. Статичний `/pulls/lookup` не конфліктує з `/pulls/:id`.
- **Скіли:** `fastify-best-practices`, `drizzle-orm-patterns`, `zod` · **Залежить від:** S1
- **Готово, коли:** існуючий PR → `PrRef`; неімпортований → 404 `not_found`; `repo=bad` → 422; GitHub-адаптер не викликається.
- **Перевірка:** `pnpm exec vitest run test/pulls-lookup.it.test.ts test/routes-smoke.test.ts`.

### S4. Каркас пакета `mcp/`
- **Файли (нові):** `mcp/package.json` (`@devdigest/mcp`, `type: module`, `bin: devdigest-mcp`, `engines.node >=22.18`, scripts `start|typecheck|test`), `mcp/package-lock.json` (згенерований), `mcp/tsconfig.json` (strict, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `noEmit`), `mcp/src/config.ts`, `mcp/src/log.ts`
- **Дія:** залежності: `@modelcontextprotocol/server` (+`zod@^4` лише якщо S0 підтвердив peer); dev: `@modelcontextprotocol/client`, `typescript ^5.9`, `vitest`, `@types/node`. `config.ts`: `DEVDIGEST_API_URL` (default `http://127.0.0.1:3001`), лише `http:` і loopback-хости, інакше вихід з кодом 1 і повідомленням у stderr; `DEVDIGEST_MCP_TIMEOUT_MS` (default 15000). `log.ts` пише лише в stderr.
- **Скіли:** `typescript-expert` · **Залежить від:** S0
- **Готово, коли:** `npm ci && npm run typecheck` проходить; `config.test.ts` зелений.
- **Перевірка:** `cd mcp && npm run typecheck && npx vitest run test/config.test.ts`.

### S5. HTTP-клієнт і резолвери
- **Файли (нові):** `mcp/src/api-types.ts` (`import type` з `@devdigest/shared` + re-export; локальні типи лише для форм, яких у shared немає, напр. `Agent & {skill_count}`), `mcp/src/api-client.ts` (`createApiClient({baseUrl, fetch, timeoutMs})`, `AbortSignal.any([ctxSignal, timeout])`, мапінг помилок), `mcp/src/resolve.ts` (exactly-one для PR/repo/agent, `resolvePr`, `resolveRepo`, `resolveAgentTargets`)
- **Дія:** `ECONNREFUSED`→«API недоступний за <url>; запустіть `./scripts/dev.sh`»; 404/422/429/5xx → `ToolError` з кодом/повідомленням конверта (обрізано ≤300 симв.). PR за `repo+number` — тільки `GET /pulls/lookup`; repo — `GET /repos` (збіг `full_name` без регістру); agent_name — `GET /agents`.
- **Скіли:** `typescript-expert` · **Залежить від:** S4 (контракт S2/S3 — лише як форма HTTP)
- **Готово, коли:** unit-тести з фейковим `fetch` покривають усі гілки помилок і exactly-one.
- **Перевірка:** `npx vitest run test/api-client.test.ts test/resolve.test.ts`.

### S6. Інструменти й сервер
- **Файли (нові):** `mcp/src/format.ts` (`toolResult(data)` → `structuredContent`+JSON text; `toolError(msg)`; бюджет `MAX_RESPONSE_CHARS=30000` з `truncated`+`hint`; фільтр severity `CRITICAL>WARNING>SUGGESTION`), `mcp/src/tools/{list-agents,run-agent-on-pr,get-findings,get-conventions,get-blast-radius}.ts`, `mcp/src/tools/index.ts` (масив у порядку AC1), `mcp/src/server.ts` (`createServer(api)`; `instructions` — notes §5), `mcp/src/index.ts` (stdio, exit на `stdin` end/close, SIGINT/SIGTERM)
- **Дія:** схеми з notes §4, `additionalProperties:false`; кожен handler додатково валідує вхід вручну; `signal` прокидається в API-клієнт; заглушка не робить HTTP-викликів.
- **Скіли:** `typescript-expert` · **Залежить від:** S5
- **Готово, коли:** AC1–AC6 виконані на in-memory тестах.
- **Перевірка:** `npx vitest run test/server.test.ts test/tools.test.ts`.

### S7. Інтеграція в Claude Code
- **Файли:** `.mcp.json` (новий, корінь): сервер `devdigest`, `command:"node"`, `args:["mcp/src/index.ts"]`, `env.DEVDIGEST_API_URL:"${DEVDIGEST_API_URL:-http://127.0.0.1:3001}"`, `alwaysLoad:true`
- **Скіли:** — · **Залежить від:** S6
- **Готово, коли:** у Claude Code (після схвалення project-сервера) `/mcp` показує 5 інструментів; `list_agents` на засідованому стеку повертає 5 агентів.
- **Перевірка:** Inspector smoke (план тестування, рядок «smoke»).

### S8. Gates і CI
- **Файли:** `scripts/gates.sh` (додати `mcp` у `PKGS_ALL`, у парсер аргументів, у `case`: `need_deps mcp "cd mcp && npm ci"`, `npm run typecheck`, `npm test`; оновити usage), `.github/workflows/mcp.yml` (новий, за зразком `reviewer-core.yml`, `paths: mcp/** + сам workflow`, Node 22)
- **Скіли:** — · **Залежить від:** S4
- **Готово, коли:** `scripts/gates.sh mcp` → PASS для обох гейтів; авто-детект бере `mcp/` зі змінених файлів.
- **Перевірка:** `scripts/gates.sh mcp`.

### S9. Документація (можна делегувати doc-writer)
- **Файли:** `mcp/README.md`, `mcp/CLAUDE.md`, `mcp/INSIGHTS.md` (шаблон як у `e2e/`) — нові; `server/README.md` (API map: `/runs/:id`, `/pulls/lookup`), `/CLAUDE.md` (рядок у Stack/Structure, команда), `TESTING.md` (рядок Suite map), `README.md:85` (як запустити)
- **Залежить від:** S7, S8 · **Готово, коли:** описано запуск, env, `.mcp.json`, smoke-команду, обмеження заглушки.

## План тестування
| Рівень | Файл | Що перевіряє |
|---|---|---|
| shared unit | `server/test/contracts.test.ts` (змінити) | parse `RunDetail`, `PrRef`, `PrLookupQuery` |
| server unit | `server/test/routes-smoke.test.ts` (змінити) | 422 для `/runs/not-a-uuid`, `/pulls/lookup?repo=x` до БД |
| server it | `server/test/runs-lookup.it.test.ts` (новий) | running/done/failed, `review:null` vs знахідки, tenancy 404, `MockLLMProvider` + `waitForPrRuns` |
| server it | `server/test/pulls-lookup.it.test.ts` (новий) | знайдено / 404 / регістр `full_name` / інший workspace |
| mcp unit | `mcp/test/config.test.ts`, `api-client.test.ts`, `resolve.test.ts`, `format.test.ts` | env-валідація, мапінг помилок, exactly-one, бюджет/обрізання, severity |
| mcp in-memory | `mcp/test/server.test.ts`, `mcp/test/tools.test.ts` | Client+InMemoryTransport: порядок `tools/list`, схеми без top-level `oneOf`, annotations, `structuredContent`==text JSON, `isError`, abort-сигнал, відсутність `system_prompt` |
| smoke (ручний) | — | `npx @modelcontextprotocol/inspector --cli node mcp/src/index.ts --method tools/list` (Node ≥22.23.4 за брифом); `--method tools/call --tool-name list_agents` на `./scripts/dev.sh`-стеку |

Фінальна перевірка — `scripts/gates.sh server client mcp` (без `--no-it`, якщо є Docker).

## CI
- Новий `.github/workflows/mcp.yml`: `paths:` = `mcp/**`, `server/src/vendor/shared/**`, `server/package.json`, `server/pnpm-lock.yaml`, сам workflow. Кроки: встановити залежності `server/` (pnpm, як у server-workflow — потрібен `zod` v3 для типів shared), потім `mcp/` (npm ci), typecheck + test. Інші workflow не змінюються.

## Передача рецензентам
- **Архітектура:** нові routes замість GitHub-синкаючих `GET /repos/:id/pulls`/`GET /pulls/:id`; новий `pulls/repository.ts` без service (notes §6); відмова від імпорту shared у `mcp/`; native type stripping замість build/tsx; `response`-схема на `ReviewRecord` (ризик 500 при розбіжності `verdict`).
- **Безпека:** tenancy в `getRun`/`reviewForRun`/`findPullByRepoAndNumber`; `DEVDIGEST_API_URL` лише loopback; findings/конвенції — untrusted LLM/PR-текст (instructions + без виконання); не ехо env/секретів у помилках; `run_agent_on_pr` витрачає гроші (rate limit 10/хв лишається на сервері); `local-only.ts` не змінюється.

## Рішення (затверджено користувачем 2026-12-06)
- **Q1** — новий `GET /pulls/lookup`.
- **Q2** — **type-only імпорт shared через alias** (не локальні дзеркала); див. «Обмеження» і «CI».
- **Q3** — native type stripping (`node mcp/src/index.ts`).
- **Q4** — один `run_id`; кілька агентів = кілька викликів `run_agent_on_pr`/`get_findings`.
- **Q5** — заглушка повертає `isError:true`.
- **Q6** — `scripts/dev.sh` не змінюється.
- **Zod** — `mcp/` має власний `zod@^4` (остання 4.x ≥4.2) як пряму залежність.
- `scripts/gates.sh` для `mcp`: перед typecheck переконатися, що встановлені залежності `server/` (`need_deps server …`).

## Відкриті питання (історія; закрито рішеннями вище)
1. **Q1** Резолв `repo+pr_number`: новий `GET /pulls/lookup` чи `GET /repos/:id/pulls` (синк з GitHub = неявний імпорт)? — **за замовчуванням: новий route**.
2. **Q2** Типи в `mcp/`: локальні дзеркала чи type-only імпорт shared через alias (потребує мапінгу `zod`→zod@3 і нового CI-ребра)? — **за замовчуванням: локальні дзеркала**.
3. **Q3** Запуск: `node mcp/src/index.ts` (type stripping, Node ≥22.18) чи `tsc`→`dist/` / `tsx`? — **за замовчуванням: type stripping**.
4. **Q4** `get_findings`: один `run_id` чи `run_ids[]` (≤10) для `all:true`? — **за замовчуванням: один `run_id`**.
5. **Q5** Заглушка: `isError:true` без `outputSchema` чи успіх `{status:"not_implemented"}`? — **за замовчуванням: `isError:true`**.
6. **Q6** Додати `npm ci` для `mcp/` у `scripts/dev.sh`? — **за замовчуванням: ні, лише в README**.
