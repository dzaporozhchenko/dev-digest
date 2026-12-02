# Development Plan: Smart Diff (файли за роллю + знахідки в diff)

Branch: L04-smart-diff · Date: 2026-12-02 · Packages: server, client (shared — обидві копії)
Status: чернетка — очікує затвердження · Notes: `docs/plans/L04-smart-diff.notes.md`

## Мета і критерії готовності
Files changed групує файли PR за роллю (core → tests → wiring → docs → boilerplate) через новий
детермінований роут без LLM і показує знахідки останнього рев'ю прямо в diff.
- [ ] AC1 5 груп у порядку core→tests→wiring→docs→boilerplate, кожна з підписом ролі і «N files».
- [ ] AC2 lock-файл у boilerplate; групи docs і boilerplate при відкритті згорнуті.
- [ ] AC3 після Run review: на заголовку групи «● N» (N = файли групи зі знахідками), на картці файла — крапка (окремо від лічильника GitHub-коментарів).
- [ ] AC4 у розгорнутому файлі під рядком `RIGHT:start_line` — FindingCard (severity, заголовок, пояснення, Accept/Dismiss, що змінюють стан); рядок має смужку зліва + підпис blocker/warning/suggestion справа (кольори SEV).
- [ ] AC5 знахідка, чий рядок не в патчі, — окремим блоком у кінці файла; знахідки ховаються тим самим перемикачем, що й GitHub-коментарі.
- [ ] AC6 перемикач Smart order / Original order; Original = порядок `pr.files` (GitHub).
- [ ] AC7 `classifyFile(path)` — чиста функція; патерни й порядок ролей в одному `constants.ts`; table-тест із 3 спірними випадками.
- [ ] AC8 `GET /pulls/:id/smart-diff` → `SmartDiff`-валідна відповідь, 0 викликів моделі, працює до першого рев'ю; `SmartDiffRole` = 5 значень в обох `brief.ts` (ідентичні).
- [ ] AC9 (P3) sticky-заголовок групи; FindingCard згортається в рядок; empty state «рев'ю ще не запускали»; лічильники оновлюються після Run review без reload; усі рядки — `prReview.json` → `smartDiff`.

## Поза обсягом
- `pseudocode_summary`, реальний `split_suggestion` (too_big завжди false), «Generate split PRs».
- Використання класифікатора як фільтра промпта (L08) — лише робимо його імпортованим без HTTP.
- Зміни вкладки Agent runs, `FindingCard` (переюз як є), `vendor/ui/**`, БД-схеми (міграцій немає).
- Опис PR (P2 «які субагенти…») — пише основна сесія при створенні PR, не implementer.

## Ключові місця
| Місце | Що там / навіщо |
|---|---|
| `server/src/vendor/shared/contracts/brief.ts:80-113` (+ client-копія, ідентична) | `SmartDiffRole` / `SmartDiff` — розширити enum |
| `server/src/vendor/shared/contracts/review-api.ts:69-71` | `SmartDiffResponse = SmartDiff` — схема відповіді роуту |
| `server/src/modules/intent/routes.ts:14-25` | еталон schema-first GET `/pulls/:id/...` з `IdParams` + `getContext` |
| `server/src/modules/index.ts:12,38` | реєстрація модуля |
| `server/src/modules/reviews/repository.ts:31-71` | `getPull(ws,id)`, `getPrFiles(prId)`, `reviewsForPull(prId)` (newest-first) — через `container.reviewRepo` (`platform/container.ts:103`) |
| `server/test/intent.it.test.ts:58-131` | патерн it-тесту: `startPg`, `seed`, `setupPr`, `buildApp({overrides:{llm}})`, `MockLLMProvider.calls` |
| `server/test/routes-smoke.test.ts:68-79` | 422 на не-uuid без БД |
| `server/test/contracts.test.ts:107-118` | contract-тест SmartDiff |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx` | точка інтеграції; тоггл коментарів (рядки зараз захардкоджені) |
| `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:40,47-50,164-171` | `usePrReviews`, `reviewRunning`, рендер DiffTab |
| `client/src/components/diff-viewer/FileCard/FileCard.tsx:33-95` | `open` init за `AUTO_EXPAND_MAX_LINES`, лічильник коментарів `:67`, `partitionThreads`, `OutdatedComments` `:91` |
| `client/src/components/diff-viewer/comments.ts:62-106` | `keysForLine`, `partitionThreads` |
| `client/src/components/diff-viewer/CodeLine/CodeLine.tsx:38-83` | рядок + треди під ним |
| `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx:26-44` | props `f, defaultExpanded, onAction, pending, repoFullName, headSha`; клік по шапці згортає |
| `client/src/lib/hooks/reviews.ts:51-57,139-161` | `usePrReviews` (key `["reviews",prId]`), `useFindingAction` (інвалідує його) |
| `client/src/vendor/ui/primitives/tokens.ts:6-14` | `SEV` (c/bg/icon/label) — **не в Badge.tsx**; з barrel `@devdigest/ui` |
| `client/messages/en/prReview.json:60-69` | `smartDiff.*` |
| `client/src/app/.../FindingCard/FindingCard.test.tsx:1-35`, `client/src/lib/hooks/intent.ts:13-22`, `diff-viewer/OutdatedComments/` | зразки: тест з `NextIntlClientProvider`; query-хук; блок «в кінці файла» |

## Обмеження, що впливають на кроки
- Клієнт імпортує з `@devdigest/shared` лише `import type`; аліасу на server-код немає → групування робить **роут**, клієнт класифікатор не дублює — `client/INSIGHTS.md` (2026-11-28), `client/tsconfig.json` paths.
- Мок-хуки в тестах — зі стабільним `data` (не `data: []` inline) — `client/INSIGHTS.md`.
- Inline-стилі: не змішувати `borderColor` з `borderLeft*`; смужку робити окремим absolute-елементом — `client/INSIGHTS.md`.
- `diff-viewer` — крос-роутний: не імпортує route `_components` → FindingCard передається render-prop'ом з DiffTab.
- Роути schema-first, tenancy через `getContext` + `reviewRepo.getPull(workspaceId, …)`; без власного `repository.ts` (своїх таблиць нема; чужі — через `container.reviewRepo`) — `server/CLAUDE.md`.
- server typecheck потребує `reviewer-core/node_modules` — кореневий `INSIGHTS.md`.

## Контракти і дані
- `@devdigest/shared` (обидві копії, один крок): `SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])`. Нових файлів у `contracts/` не треба (розширення enum).
- БД: без змін.
- API: `GET /pulls/:id/smart-diff` — params `IdParams`, response `{200: SmartDiffResponse}`. Завжди 5 груп у порядку `ROLE_ORDER` (порожні — `files: []`); у групі файли відсортовані за `path`; `finding_lines` — унікальні відсортовані `start_line` знахідок, де `f.file === path`, з останнього `kind:'review'` рев'ю **кожного агента**; `split_suggestion = {too_big:false, total_lines: Σ(additions+deletions), proposed_splits:[]}`. 404 для чужого/відсутнього PR.

## Кроки
### S1. Table-тест класифікатора (спершу)
- **Файли:** `server/test/smart-diff-classify.test.ts` (новий)
- **Дія:** `it.each` таблиця «шлях → роль» (≥ 2 рядки на правило + 3 спірні: `src/__tests__/__snapshots__/x.snap`→boilerplate, `.claude/skills/security/SKILL.md`→wiring, `e2e/README.md`→tests) + нормалізація (`./a`, `a\\b`) + `ROLE_ORDER` = 5 ролей у порядку. Перелік — notes §2.
- **Скіли:** `typescript-expert` · **Залежить від:** — · **Готово, коли:** тест падає лише через відсутній модуль.
- **Перевірка:** `cd server && pnpm exec vitest run test/smart-diff-classify.test.ts`

### S2. Контракт: 5 ролей
- **Файли:** `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts` (змінити); `server/test/contracts.test.ts` (кейс з `tests`/`docs`)
- **Дія:** розширити enum; `diff` двох `brief.ts` → порожній.
- **Скіли:** `zod` · **Залежить від:** — · **Готово, коли:** копії ідентичні, contract-тест зелений.
- **Перевірка:** `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts && cd server && pnpm exec vitest run test/contracts.test.ts`

### S3. Класифікатор
- **Файли:** `server/src/modules/smart-diff/constants.ts`, `server/src/modules/smart-diff/classify.ts` (нові)
- **Дія:** `constants.ts`: `ROLE_ORDER: readonly SmartDiffRole[]` і `ROLE_RULES: readonly {role, patterns: readonly RegExp[]}[]` (порядок = пріоритет; core — fallback). `classify.ts`: `export function classifyFile(path: string): SmartDiffRole` — нормалізує (`\`→`/`, зрізає `./`), перше правило, що збіглося. Жодних імпортів Fastify/контейнера/node:fs; без нових залежностей (RegExp, не glob-lib).
- **Скіли:** `typescript-expert` · **Залежить від:** S1, S2 · **Готово, коли:** S1 зелений.
- **Перевірка:** як S1

### S4. Сервіс + роут
- **Файли:** `server/src/modules/smart-diff/service.ts`, `server/src/modules/smart-diff/routes.ts` (нові); `server/src/modules/index.ts` (змінити); `server/README.md` (API-мапа, рядок модуля)
- **Дія:** `SmartDiffService(container).build(workspaceId, prId): Promise<SmartDiff>` через `container.reviewRepo` (getPull→`NotFoundError`, getPrFiles, reviewsForPull); логіка «останнє рев'ю на агента» — чиста `helpers.ts`-функція (новий файл) для unit-тесту. Роут як `intent/routes.ts`. Жодного `container.llm`.
- **Скіли:** `fastify-best-practices`, `zod` · **Залежить від:** S3 · **Готово, коли:** typecheck зелений.
- **Перевірка:** `cd server && pnpm typecheck`

### S5. Серверні тести роуту
- **Файли:** `server/test/smart-diff.it.test.ts` (новий), `server/test/routes-smoke.test.ts` (кейс 422)
- **Дія:** it: PR з pr_files (`pnpm-lock.yaml`, `src/a.ts`, `src/a.test.ts`, `README.md`, `tsconfig.json`) без рев'ю → 200, `SmartDiff.parse` ok, ролі у порядку, lock у boilerplate, `finding_lines` порожні; після вставки 2 рев'ю одного агента (старе/нове) + findings → лише нові `start_line`; PR іншого workspace → 404; `llm.calls.length === 0`.
- **Скіли:** `fastify-best-practices` · **Залежить від:** S4 · **Готово, коли:** обидва файли зелені (it — self-skip без Docker).
- **Перевірка:** `cd server && pnpm exec vitest run test/smart-diff.it.test.ts test/routes-smoke.test.ts`

### S6. Клієнт: хук і рядки
- **Файли:** `client/src/lib/hooks/smart-diff.ts` (новий), `client/src/lib/hooks/index.ts` (re-export), `client/messages/en/prReview.json`
- **Дія:** `useSmartDiff(prId, headSha)` — key `["smart-diff", prId, headSha]`, `api.get<SmartDiffResponse>`. Ключі `smartDiff`: `testsLabel`, `docsLabel`, `smartOrder`, `originalOrder`, `filesWithFindings`, `fileHasFindings`, `showComments`, `hideComments`, `unanchoredTitle`, `noReviewYet`, `sevBlocker`, `sevWarning`, `sevSuggestion` (тексти — notes §4).
- **Скіли:** `next-best-practices` · **Залежить від:** S2 · **Перевірка:** `cd client && pnpm typecheck`

### S7. diff-viewer: знахідки в рядках
- **Файли:** `client/src/components/diff-viewer/findings.ts` (новий: `DiffFindingsApi`, `topSeverity`), `comments.ts` (додати generic `partitionByKey<T>`; `partitionThreads` делегує, сигнатура та сама), `FileCard/FileCard.tsx`, `CodeLine/CodeLine.tsx`, `DiffViewer/DiffViewer.tsx`, `UnanchoredFindings/{UnanchoredFindings.tsx,index.ts}` (новий), `index.ts`, `styles.ts`
- **Дія:** `DiffViewer` отримує опційні `findings?: DiffFindingsApi` і `collapsed?: boolean` (FileCard стартує згорнутим). `DiffFindingsApi = { findings: FindingRecord[]; show: boolean; renderFinding(f): ReactNode; labels: { severity: Record<Severity,string>; fileDot: string; unanchored(n): string } }`. FileCard: знахідки файла → ключ `RIGHT:${start_line}` → `partitionByKey` з `renderedKeys`; крапка 6px (`var(--crit)`) біля шляху, окремо від `MessageSquare`; unanchored-блок у кінці, коли `show`. CodeLine: absolute-смужка 3px `SEV[top].c` + праворуч іконка `SEV[top].icon` і підпис (завжди видимі); під рядком `renderFinding` для кожної, коли `show`. API без `findings` → поведінка як зараз.
- **Скіли:** `react-best-practices`, `typescript-expert` · **Залежить від:** S6 · **Перевірка:** `cd client && pnpm typecheck`

### S8. SmartDiffView + DiffTab + live update
- **Файли:** `client/src/app/repos/[repoId]/pulls/[number]/_components/SmartDiffView/{SmartDiffView.tsx,index.ts,constants.ts,helpers.ts,styles.ts}` (нові), `DiffTab/DiffTab.tsx`, `page.tsx` (змінити)
- **Дія:** `helpers.ts`: `latestFindings(reviews)` (останнє `kind:'review'` на `agent_id`), `groupFiles(files, smartDiff)` (порядок ролей з відповіді, файли в порядку `pr.files`, невідомий шлях → core), `filesWithFindings(group, findings)`. `constants.ts`: `ROLE_LABEL_KEY`, `ROLE_COLOR` (CSS-змінні), `COLLAPSED_ROLES = ['docs','boilerplate']`. `SmartDiffView` (презентаційний, без хуків): тулбар Smart/Original (`Button active`), заголовок групи (sticky, `var(--bg-primary)`, клік — згортання) `label · ● N · N files`; тіло — `DiffViewer` з `collapsed` для COLLAPSED_ROLES; Original — один `DiffViewer` з `files`; `noReviewYet`, коли рев'ю 0 (без «● 0»); поки smart-diff вантажиться/помилка — Original без тулбару. DiffTab: `usePrReviews`, `useSmartDiff`, `useFindingAction`; `renderFinding` = `<FindingCard defaultExpanded onAction pending repoFullName headSha/>`; один `showComments` (старт `true`) для коментарів і знахідок; кнопка видима при `comments+findings > 0`; рядки — з `smartDiff`. page.tsx: передати `headSha`, `repoFullName`; ефект: `reviewRunning` true→false → `refetchReviews()`.
- **Скіли:** `next-best-practices`, `react-best-practices` · **Залежить від:** S7 · **Перевірка:** `cd client && pnpm typecheck`

### S9. Клієнтські тести
- **Файли:** `SmartDiffView/helpers.test.ts`, `SmartDiffView/SmartDiffView.test.tsx`, `client/src/components/diff-viewer/FileCard/FileCard.test.tsx` (нові)
- **Дія:** див. План тестування. Провайдер `NextIntlClientProvider` з `{prReview, shell}`; фікстури — константи модуля.
- **Скіли:** `react-testing-library` · **Залежить від:** S8 · **Перевірка:** `cd client && pnpm test`

## План тестування
| Рівень | Файл | Що перевіряє |
|---|---|---|
| server unit | `server/test/smart-diff-classify.test.ts` | таблиця шлях→роль, 3 спірні, нормалізація, `ROLE_ORDER` |
| server unit | `server/test/contracts.test.ts` | `SmartDiff` з ролями tests/docs |
| server unit | `server/test/routes-smoke.test.ts` | 422 на `/pulls/not-a-uuid/smart-diff` |
| server it | `server/test/smart-diff.it.test.ts` | контракт, порядок, lock→boilerplate, до/після рев'ю, latest-per-agent, tenancy 404, 0 LLM-викликів |
| client unit | `SmartDiffView/helpers.test.ts` | `latestFindings`, `groupFiles` (порядок GitHub у групі, невідомий шлях), `filesWithFindings` (2 файли/5 знахідок → 2) |
| client comp | `SmartDiffView/SmartDiffView.test.tsx` | 5 заголовків у порядку, docs/boilerplate згорнуті, «● N», noReviewYet, Original order = порядок `files` |
| client comp | `diff-viewer/FileCard/FileCard.test.tsx` | крапка ≠ лічильник коментарів, finding під рядком, підпис blocker, unanchored-блок, `show:false` ховає картки (смужка лишається) |

Фінальна перевірка — `scripts/gates.sh server client`.

## CI
- Не потрібні: нового крос-пакетного зв'язку немає (клієнт ходить HTTP; shared-копії вже в `paths:`).

## Передача рецензентам
- **Архітектура:** новий модуль без `repository.ts` (лише `container.reviewRepo`); групування на сервері vs клієнтська копія; render-prop FindingCard у крос-роутний diff-viewer; generic `partitionByKey`; правило «останнє рев'ю на агента» існує і на сервері (finding_lines), і на клієнті (картки) — notes §3.
- **Безпека:** tenancy роуту (`getPull(workspaceId)` до читання файлів/рев'ю); `reviewsForPull(prId)` без ws-фільтра — лише після перевірки PR; `path`/`rationale` з PR — untrusted, рендер через React/`Markdown` (як у FindingsTab); RegExp без катастрофічного backtracking.

## Відкриті питання
1. **Q1** Порожні групи (PR без docs) — показувати заголовок «0 files» чи ховати? **за замовчуванням: показувати всі 5 (AC1 буквально), приглушено, без тіла.**
2. **Q2** Перемикач коментарів зараз стартує «приховано»; з ним знахідки не видно без кліку. **за замовчуванням: старт «показано» для обох.**
3. **Q3** «Згорнуті» docs/boilerplate — група чи картки? **за замовчуванням: група згорнута, а при розгортанні її картки теж стартують згорнутими.**
