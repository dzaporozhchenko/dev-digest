# Development Plan: Blast radius — Overview-блок + MCP `get_blast_radius`

Branch: L05-blast-radius · Date: 2026-12-07 · Packages: server, client, mcp (+ shared обидві копії)
Status: чернетка — очікує затвердження · Notes: `docs/plans/L05-blast-radius.notes.md`

## Мета і критерії готовності
Нова секція «Blast radius» на вкладці Overview і робочий MCP-інструмент `get_blast_radius` показують одну й ту саму карту з нового `GET /pulls/:id/blast`. Ця карта — проєкція готового індексу repo-intel (`getBlastRadius` викликається один раз), без LLM.

P1
- [ ] AC1 Overview має блок Blast radius; у рядку статистики — кількість symbols, callers, endpoints і crons.
- [ ] AC2 Для кожного changed symbol показано callers як `file:line` (посилання на GitHub blob на цей рядок), далі endpoint-чипи.
- [ ] AC3 Тестовий PR, що змінює спільний helper, показує ≥2 реальних callers і ≥1 HTTP endpoint (S12).
- [ ] AC4 Якщо callers немає, показано зрозумілий текст (`noDownstream`). Неповний індекс дає окремий бейдж із reason.
- [ ] AC5 MCP `get_blast_radius` працює і повертає ту саму карту, що й UI.

P2
- [ ] AC6 Лог показує читання готового індексу (`source: persistent_index`), без rebuild AST/import graph.
- [ ] AC7 Відповідь валідована контрактом (`BlastRadiusResponse.parse` + response schema).
- [ ] AC8 Mapper покритий unit-тестами. В основному шляху немає LLM. Declaring file виключено з власних callers.
- [ ] AC9 Ліміти (`MAX_CALLERS_PER_SYMBOL`, `BFS_DEPTH`) приходять із сервера (`limits`), а не захардкоджені в компоненті. `degraded` і `reason` доходять до UI.
- [ ] AC10 MCP-інструмент відповідає правилам лабу: короткий опис, коли викликати; чітка схема; стисла відповідь; корисна помилка для невідомого PR; `readOnlyHint: true`.
- [ ] AC11 Опис PR каже, який субагент що зробив (робить основна сесія).

P3
- [ ] AC12 Дерево згортається й розгортається. Є Graph view і перемикач Tree/Graph (`view.tree`/`view.graph`).
- [ ] AC13 Є блок «Prior PRs» (`PrHistory`, з GitHub). Crons показано окремо від endpoints.
- [ ] AC14 Symbols відсортовано за rank. Поруч із degraded-бейджем є кнопка Resync → `POST /repos/:id/resync`. Усі підписи взято з `blast.json`.

## Поза обсягом
- Зміни фасаду `RepoIntelService.getBlastRadius` і пайплайну індексатора (див. Q1).
- Посилення tenancy в наявному `POST /repos/:id/resync` (передаємо security-рецензенту).
- Коміт, INSIGHTS, створення демо-PR. Незакомічені `client/package.json`, `server/package.json`, `client/src/lib/hooks/reviews.ts`, `*/pnpm-workspace.yaml` не чіпати й не відкочувати.

## Ключові місця
| Місце | Що там / навіщо |
|---|---|
| `server/src/modules/repo-intel/service.ts:220-283` | `getBlastRadius`: fallback-скан клону (`degraded:true, reason:'no_data'`) |
| `server/src/modules/repo-intel/service.ts:315-391` | `tryPersistentBlast`: лише DB-читання; `partial` віддає `degraded:false`; `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` — це загальний ліміт, а не per-symbol |
| `server/src/modules/repo-intel/types.ts:27-85` | `DegradedReason`, `BlastCallerRow`, `BlastResult`, `IndexState` |
| `server/src/modules/repo-intel/constants.ts:30,49` | `MAX_CALLERS_PER_SYMBOL`, `BFS_DEPTH` |
| `server/src/modules/smart-diff/{routes,service}.ts` | Аналог: PR-scoped модуль, tenancy через `getPull`, `NotFoundError` |
| `server/src/modules/reviews/repository.ts:31-41` | `container.reviewRepo.getPull/getRepo/getPrFiles` |
| `server/src/modules/repo-intel/routes.ts:31-66` | `index-state`, `resync` (202) |
| `server/src/platform/container.ts:123,162-168` | `container.repoIntel`; `container.github()` (кидає `ConfigError` без токена) |
| `server/src/adapters/github/octokit.ts:369-397` | Патерн thin-методу: `withRetry(withTimeout(...))` |
| `server/src/adapters/mocks.ts:134` | `MockGitHubClient` — додати нові методи |
| `server/src/vendor/shared/contracts/brief.ts:16-44,64-78` | `BlastRadius`, `DownstreamImpact`, `PrHistory` (не змінювати) |
| `server/test/smart-diff.it.test.ts`, `server/test/routes-smoke.test.ts:94` | Шаблони it-тесту і 422-smoke |
| `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:144` | Рендер `OverviewTab` (додати `headSha`) |
| `client/.../_components/OverviewTab/OverviewTab.tsx` | Точка вставки блоку |
| `client/.../_components/IntentCard/IntentCard{.tsx,.test.tsx}` | Патерн картки: hook mock, `NextIntlClientProvider` |
| `client/.../_components/SmartDiffView/styles.ts:11-30` | Segmented-перемикач (повторити для Tree/Graph) |
| `client/src/lib/hooks/{smart-diff,repo-intel}.ts` | Шаблон хука; `useResyncRepoIntel` |
| `client/src/lib/github-urls.ts:24` | `githubBlobUrl` |
| `client/messages/en/blast.json` | Наявні ключі stat/view/callerCount/noDownstream/graph |
| `mcp/src/tools/get-blast-radius.ts` | Stub, який замінюємо |
| `mcp/src/tools/get-findings.ts:92-102` | Мапінг `not_found` → змістовний `ToolError` |
| `mcp/src/resolve.ts:66-82` | `resolvePr` (repo+number → id через `/pulls/lookup`) |
| `mcp/test/tools.test.ts:339-352`, `mcp/test/server.test.ts:23-41` | Тести stub — переписати |
| Дизайн: `/Users/Dmytro.z/.claude/jobs/6b54935e/tmp/design/blast.jsx`, `screen_pr_detail.jsx:39-80` | Референс розмітки й розмірів |

## Обмеження, що впливають на кроки
- Schema-first routes, `getContext` + `getPull(workspaceId, …)` — `server/CLAUDE.md`. `blast` імпортує лише `repo-intel/constants.ts` і `types.ts` (type), але не його `repository.ts`.
- GitHub — лише через `container.github()`. Відсутній токен чи помилка дає порожній список, а не помилку — `server/CLAUDE.md`.
- Client: тільки `import type` з `@devdigest/shared` (`client/INSIGHTS.md`). UI — з barrel `@devdigest/ui`, кольори — CSS vars, без зміни `vendor/ui`.
- Кожна `<button>` у новому UI має `type="button"` (`client/INSIGHTS.md`, проблема з Tabs). Без `borderColor` разом із `borderLeft*`.
- Mock-хуки в тестах повертають стабільні посилання на `data` (`client/INSIGHTS.md`).
- MCP: JSON Schema вручну, плоска; Zod 4 локально; HTTP only; `import type` з shared — `mcp/CLAUDE.md`.
- Дизайн звіряти з `blast.jsx` по розмітці й підписах, а не «приблизно» (root `INSIGHTS.md`, L04).

## Контракти і дані
- Новий `contracts/blast.ts` в **обох** копіях shared + re-export з `index.ts` в обох копіях (barrel-и зараз ідентичні):
  `BlastDegradedReason = z.enum(['flag_off','index_failed','index_partial','repo_too_large','no_data'])`;
  `BlastRadiusResponse = BlastRadius.extend({ degraded: boolean, reason: BlastDegradedReason.nullable(), repo_id, repo_full_name, head_sha, link_sha: string, impacted_endpoints: string[], caller_facts: z.record(z.object({endpoints: string[], crons: string[]})), stats: {symbols, callers, endpoints, crons: int}, limits: {max_callers_per_symbol, bfs_depth: int} })`.
  `PrHistoryResponse = PrHistory` (alias, як `SmartDiffResponse`).
- `GitHubClient` (лише серверна копія `adapters.ts`, див. notes §4): `listCommitShasForPath(repo, path, limit): Promise<string[]>`, `listMergedPullsForCommit(repo, sha): Promise<{number,title,author,merged_at}[]>`.
- БД: без змін і без міграцій.
- API: `GET /pulls/:id/blast` → `BlastRadiusResponse` (404 для невідомого PR або PR з чужого workspace); `GET /pulls/:id/history` → `PrHistory` (помилка дає `{history: []}`).

## Кроки
### S1. Контракт `blast.ts` в обох копіях shared
- **Файли:** `server/src/vendor/shared/contracts/blast.ts` (новий), `client/src/vendor/shared/contracts/blast.ts` (новий, байт-у-байт), обидва `index.ts` (змінити).
- **Дія:** Схеми з розділу «Контракти», `extend` від наявного `BlastRadius`. Спершу `diff` двох `brief.ts`.
- **Скіли:** `zod`, `typescript-expert` · **Залежить від:** —
- **Готово, коли:** `diff` обох `blast.ts` порожній. **Перевірка:** `cd server && pnpm typecheck`; `cd client && pnpm typecheck`.

### S2. Чистий mapper + `resolveDegraded`
- **Файли:** `server/src/modules/blast/mapper.ts`, `constants.ts` (нові), `server/test/blast-mapper.test.ts` (новий).
- **Дія:** `mapBlast(result: BlastResult)` групує `callers` за `viaSymbol` і відкидає callers, чий `file` ∈ declaring files цього імені. Дедуп `file|line|name`. Для кожної групи збирає endpoints і crons окремо з `factsByFile` caller-файлів, з дедупом. Групи без callers входять. Сортування: max caller rank ↓, потім кількість callers ↓, потім ім'я. Рахує `stats`, `caller_facts`, детермінований `summary` (шаблони в `constants.ts`). `resolveDegraded(result, indexState, flagOn)` — правила в notes §3.
- **Скіли:** `typescript-expert` · **Залежить від:** S1
- **Готово, коли:** тест покриває групування, guard declaring-файлу, порожні callers, розділення crons/endpoints, сортування, відсутній `factsByFile`, усі гілки `resolveDegraded`. **Перевірка:** `cd server && pnpm exec vitest run test/blast-mapper.test.ts`.

### S3. `BlastService` + route + реєстрація
- **Файли:** `server/src/modules/blast/{service,routes}.ts` (нові), `server/src/modules/index.ts` (змінити), `server/test/blast-service.test.ts` (новий, unit на stub-container).
- **Дія:** `build(workspaceId, prId, log)`: `getPull` (інакше `NotFoundError`) → `getRepo`, `getPrFiles` → **один** `repoIntel.getBlastRadius(repoId, paths)` + `getIndexState(repoId)` → `mapBlast` → `BlastRadiusResponse.parse`. `link_sha = indexState.lastIndexedSha || pr.headSha`. Route `GET /pulls/:id/blast` з `params: IdParams`, `response: {200: BlastRadiusResponse}`. Лог: `req.log.info({prId, repoId, source: 'persistent_index'|'fallback_scan', indexStatus, files, symbols, callers}, 'blast: read repo-intel index')`; для fallback — `warn`.
- **Скіли:** `fastify-best-practices`, `zod` · **Залежить від:** S2
- **Готово, коли:** unit-тест перевіряє рівно один виклик `getBlastRadius` з шляхами файлів PR і `NotFoundError` для чужого або невідомого PR. **Перевірка:** `cd server && pnpm exec vitest run test/blast-service.test.ts && pnpm typecheck`.

### S4. Route-тести
- **Файли:** `server/test/blast.it.test.ts` (новий), `server/test/routes-smoke.test.ts` (змінити).
- **Дія:** It-тест за шаблоном smart-diff з `overrides.repoIntel` (fake). Перевіряє: 200 + `BlastRadiusResponse.parse`, 404 для невідомого PR, 404 для PR іншого workspace, `degraded`/`reason` проходять. Smoke: `/pulls/not-a-uuid/blast` дає 422.
- **Скіли:** `fastify-best-practices` · **Залежить від:** S3
- **Перевірка:** `cd server && pnpm exec vitest run test/blast.it.test.ts test/routes-smoke.test.ts`.

### S5. MCP `get_blast_radius`
- **Файли:** `mcp/src/tools/get-blast-radius.ts`, `mcp/src/api-types.ts`, `mcp/test/tools.test.ts`, `mcp/test/server.test.ts`, `mcp/README.md` (змінити).
- **Дія:** Аргументи — `PR_REF_PROPERTIES` + `limit` (1–100, default 20 symbols). **`files` прибрати** (Q2). `resolvePr` → `GET /pulls/:id/blast`. Для `not_found` — `ToolError` «PR <id> not found in DevDigest…». Відповідь: `{pr_id, repo, summary, degraded, reason, stats, limits, symbols:[{symbol, callers:["file:line name"], endpoints, crons}], truncated, hint?}` через `fitToBudget`. Додати `outputSchema`. Hint для degraded: «resync repo». Опис — 2 речення: коли викликати, що повертає.
- **Скіли:** `zod`, `typescript-expert` · **Залежить від:** S1 (тип), S3 (форма)
- **Готово, коли:** тести покривають by pr_id, by repo+number, unknown PR, degraded hint, обрізання за limit; `server.test.ts` очікує `outputSchema` у всіх 5 tools. **Перевірка:** `./scripts/gates.sh mcp`.

### S6. Client hook `blast.ts`
- **Файли:** `client/src/lib/hooks/blast.ts` (новий), `client/src/lib/hooks/index.ts` (змінити).
- **Дія:** `useBlastRadius(prId, headSha)` з key `["blast", prId, headSha]`. `usePrHistory(prId, headSha)` з `staleTime: 5 хв`, `retry: false`. Тип — `import type`.
- **Скіли:** `react-best-practices` · **Залежить від:** S1 · **Перевірка:** `cd client && pnpm typecheck`.

### S7. i18n
- **Файли:** `client/messages/en/blast.json` (змінити, лише додати ключі).
- **Дія:** Ключі з notes §6 (title, degraded/reason.*, resync*, limits, legend, history.*, loadError, empty, expand/collapse aria, toggleLabel). Наявні ключі не перейменовувати.
- **Залежить від:** — · **Перевірка:** `jq . client/messages/en/blast.json`.

### S8. `BlastRadiusCard` (tree + stats + degraded + resync)
- **Файли:** `client/.../_components/BlastRadiusCard/{BlastRadiusCard.tsx,index.ts,styles.ts,constants.ts,BlastRadiusCard.test.tsx}` (нові).
- **Дія:** `Card` + `SectionLabel icon="Workflow"` з `t("title")`. Рядок статистики (`Code`/`CornerDownRight`/`Globe`/`Clock`) і segmented Tree/Graph праворуч (`aria-pressed`). Degraded: `Badge` warn з `t("reason.<r>")` + `Button kind="ghost" size="sm" icon="RefreshCw"` → `useResyncRepoIntel(data.repo_id)`; після успіху показати hint і `invalidateQueries(["blast", prId])`. Дерево: рядок символу — `button` з `ChevronRight` і `aria-expanded`; за замовчуванням розгорнуто перший. Callers — `MonoLink href={githubBlobUrl(repo_full_name, link_sha, file, line)}`. Endpoints — `Badge mono icon="Globe"` (accent). Crons — окремий ряд `Badge icon="Clock"` (warn). Без callers — `t("noDownstream", {count})`. Підпис лімітів — з `data.limits`.
- **Скіли:** `react-best-practices`, `next-best-practices`, `react-testing-library` · **Залежить від:** S6, S7
- **Готово, коли:** тести покривають populated (посилання з правильним href, chips, сортування), empty, degraded + клік Resync (mutate), collapse/expand. **Перевірка:** `cd client && pnpm exec vitest run BlastRadiusCard`.

### S9. `BlastGraph` (SVG)
- **Файли:** `client/.../_components/BlastGraph/{BlastGraph.tsx,index.ts,helpers.ts,helpers.test.ts,BlastGraph.test.tsx}` (нові). Підключити в S8.
- **Дія:** Чистий `layoutGraph(item, callerFacts)` дає nodes і edges: symbol → caller names → endpoints, з ребрами caller→endpoint з `caller_facts[file]`. Вибір символу — `Chip`-ряд. Візуальний cap вузлів (UI-константа) + вузол «+N». Легенда з `t("legend.*")`. `role="img"` + `aria-label={t("graph.ariaLabel")}`. Без нових залежностей.
- **Скіли:** `react-best-practices`, `react-testing-library` · **Залежить від:** S8
- **Перевірка:** `cd client && pnpm exec vitest run BlastGraph`.

### S10. Підключення в Overview
- **Файли:** `OverviewTab.tsx`, `page.tsx:144` (змінити).
- **Дія:** `OverviewTab` отримує `headSha`; порядок — IntentCard, BlastRadiusCard, Description.
- **Залежить від:** S8 · **Перевірка:** `cd client && pnpm test && pnpm typecheck`.

### S11. Prior PRs (відокремлюваний, останній)
- **Файли:** `server/src/vendor/shared/adapters.ts`, `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts`, `server/src/modules/blast/{history.ts,routes.ts,constants.ts}`, `server/test/blast-history.test.ts` (новий), `client/.../_components/PriorPrsAccordion/*` (новий), `BlastRadiusCard.tsx` (змінити).
- **Дія:** Два thin-методи Octokit (`repos.listCommits({path, per_page})`, `repos.listPullRequestsAssociatedWithCommit`). `PrHistoryService`: до `HISTORY_MAX_FILES` файлів PR (найбільші за змінами) → shas (≤ `HISTORY_MAX_COMMITS`) → merged PR ≠ поточного. Агрегувати `files_overlap`, сортувати `merged_at` ↓, cap `HISTORY_MAX_PRS`, `notes: ""`. Загальний бюджет `HISTORY_BUDGET_MS`. Будь-яка помилка або відсутній токен дає `{history: []}` + `log.warn`. Route `GET /pulls/:id/history` (tenancy, 404). Accordion за дизайном (`History`, `Badge` count, `ChevronDown`), згорнутий за замовчуванням.
- **Скіли:** `fastify-best-practices`, `zod`, `react-testing-library` · **Залежить від:** S3, S8
- **Готово, коли:** unit-тест з `MockGitHubClient` перевіряє caps, виключення поточного PR, падіння → `[]`; client-тест перевіряє empty і list. **Перевірка:** `cd server && pnpm exec vitest run test/blast-history.test.ts`; `cd client && pnpm exec vitest run PriorPrs`.

### S12. Документація + демо-PR
- **Файли:** `server/README.md` (API map: вузол `blast`), `client/README.md:36` (endpoints PR-екрана).
- **Дія:** Оновити карти. Демо: notes §8 — жоден наявний PR не підходить чисто. Що створити: малий PR у `dzaporozhchenko/dev-digest`, що змінює `getContext` у `server/src/modules/_shared/context.ts` (8 caller files, 7 з endpoints).
- **Перевірка:** `./scripts/gates.sh server client mcp`.

## План тестування
| Рівень | Файл | Що перевіряє |
|---|---|---|
| server unit | `test/blast-mapper.test.ts` | групування, guard, crons≠endpoints, rank-sort, summary, `resolveDegraded` |
| server unit | `test/blast-service.test.ts` | 1× `getBlastRadius`, 404, parse |
| server unit | `test/blast-history.test.ts` | caps, fallback `[]` |
| server it | `test/blast.it.test.ts` | route 200/404/tenancy, contract |
| server smoke | `test/routes-smoke.test.ts` | 422 |
| client | `BlastRadiusCard.test.tsx`, `BlastGraph.test.tsx`, `helpers.test.ts`, `PriorPrsAccordion.test.tsx` | states, links, toggle, resync |
| mcp | `test/tools.test.ts`, `test/server.test.ts` | tool contract, errors |

Фінальна перевірка — `./scripts/gates.sh server client mcp` (зміна shared автоматично зачіпає reviewer-core і mcp).

## CI
- Зміни не потрібні: `mcp.yml` уже слідкує за `server/src/vendor/shared/**`, а нових крос-пакетних залежностей немає (MCP ходить по HTTP).

## Передача рецензентам
- **Архітектура:** окремий `/history` замість поля в `/blast`; `getIndexState` поруч із `getBlastRadius`; `link_sha` = index sha; `GitHubClient` розширено лише в серверній копії `adapters.ts`; фасад не змінено.
- **Безпека:** tenancy в `/blast` і `/history` (через `getPull`); `POST /repos/:id/resync` не перевіряє, що repo належить workspace (наявна проблема); endpoint-рядки, caller-імена й назви PR з GitHub — untrusted (рендер лише як текст, у MCP — як дані); `href` будується тільки через `githubBlobUrl`; GitHub-ліміти і бюджет у `/history`.

## Відкриті питання
1. **Q1** Фасад обрізає callers до 20 **загалом**, а не на символ. Виправляти? **За замовчуванням: ні** (поза обсягом); показуємо `limits` і пишемо в notes.
2. **Q2** MCP `files`: прибрати чи ігнорувати? **За замовчуванням: прибрати** (route не фільтрує; аргумент, що мовчки ігнорується, вводить модель в оману).
3. **Q3** Prior PRs: окремий route чи поле в `/blast`? **За замовчуванням: окремий `GET /pulls/:id/history`.**
4. **Q4** Демо-PR: використати PR #11 (`dzaporozhchenko/dev-digest`, 56 файлів, шумний) чи створити малий PR із `getContext`? **За замовчуванням: створити малий** (робить користувач).
