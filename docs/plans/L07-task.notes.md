# Notes: PR Brief (L07) — обґрунтування до `docs/plans/L07-task.md`

## 1. Чому multi-agent і такі фази
- S0 (коміт spec і плану) — бар'єр перед будь-якою реалізацією (AC-44).
- Фаза 1 — чотири незалежні входи:
  - контракти (S1);
  - знімок PR (S2);
  - Project Context (S3);
  - deep-link у Files changed (S4) — не залежить від контрактів.
- Фаза 2: S5 і S6 залежать лише від S1.
- Фаза 3: S7 залежить від S1, S2, S3, S5; S8 — від S6.
- Фаза 4: S9 і S10.
- Неперетин файлів:

  | Крок | Файли |
  |---|---|
  | S2 | `pulls/routes.ts`, `reviews/repository*`, `pulls-snapshot.it.test.ts` |
  | S3 | `project-context/service.ts`, його тест |
  | S4 | `DiffTab`, `SmartDiffView`, `diff-viewer/*`, `prReview.json` |
  | S6 | `hooks/*`, `brief.json`, `lib/brief-refs.ts` |
  | S7 | `modules/brief/{repository,service,routes}`, `modules/index.ts`, `brief-service.test.ts`, `llm-structured-retries.test.ts` |
  | S10 | `page.tsx`, `page.test.tsx`, `OverviewTab`, `PrBriefSection` |

  `brief.json` пише лише S6; ключ, якого бракує, S10 додає вже після S8.
- Single-agent не обрано: 12 кроків у двох пакетах, і половину можна паралелити.

## 2. Припущення (дефолти підтверджено користувачем 2026-12-14; A1, A5, A6, A8, A9 перенесено в spec — D13, D19, D17, D9, D6)
- **A1 `kind`** — звужено після review: `z.preprocess` перетворює лише невідомий **рядок** на `other`. Відсутній або не-рядок лишаються помилкою схеми → `llm_invalid`. Через `preprocess` JSON-schema для провайдера все одно показує enum.
- **A2 Стан спроби** зберігається в `jobs.payload` (як `recordAttempt` в onboarding). D2: збій не змінює бриф.
- **A3 Збій моделі** завершує job як `done` з `outcome:'failed'` і фіксованим повідомленням. Throw лишається тільки для неочікуваного збою, і його текст теж фіксований (`jobs.error = err.message`, `jobs.ts:98-105`).
- **A4 Pill:** клік розгортає; навігують refs усередині, primary file — перший ref (AC-32/36).
- **A5 Rate-limit** рахується за `workspaceId` (`keyGenerator` через `getContext`), а не за IP — прийнято після review.
- **A6 `head_sha`** у записі = `headSha` з того самого repeatable-read знімка, що й файли (S2).
- **A7 Intent stale** = `IntentService.get().stale`.
- **A8 `REFS_PER_RISK_MAX = 5`.** Тепер зафіксовано в spec D9; cap потрібен для межі 32 KB (spec Non-functional, UTF-8 байти). Дубльовані refs дедупляться до cap.
- **A9 Обов'язковий вміст > 8 000 токенів** (лише теоретично: дуже щільний Unicode у title/intent) → `job_failed`, модель не викликається. Тепер зафіксовано в spec D6, D3 і AC-17. Spec «never cut» не дозволяє різати ці секції, а платити за запит понад бюджет не можна.
- **A10 Один процес API.** Атомарність — одна транзакція. Multi-instance locking відхилено в triage.
- **D15:** reviewer-docs прикріплені до агентів General і Security. Union у порядку `createdAt, id` агентів.

## 3. Алгоритм бюджету (S5, `input.ts`)
1. Сформувати секції з caps D7. Never-cut: title, totals, role counts, intent (goal ≤ 600, ≤ 10 + 10 scope items × 200), Blast summary.
2. `measure()` = `count(system) + count(user)` для **повністю відрендерених** повідомлень (обгортки `wrapUntrusted`, маркери обрізання, рядки «+N more»). Поки результат > 8 000, ріжемо в порядку D7:
   - **specs:** відкидати останній doc. Коли лишився один — обрізати до залишку бюджетом, де кожна ітерація вимірюється (бінарний пошук довжини в символах із `count`). Далі doc прибирається повністю.
   - **description:** бінарний пошук довжини хвоста; 0 → секція absent + `truncated`.
   - **blast:** прибирати caller files з кінця, потім endpoints.
   - **diff list:** прибирати файли в порядку boilerplate → docs → tests → wiring → core, з кінця. Прибрані файли стають рядком лічильників за ролями.
3. Кожен крок зменшує вміст строго (гарантований прогрес); цикл скінченний.
4. Якщо всі секції, які можна різати, порожні, а `measure() > 8000` → `BriefBudgetError` (A9).
5. Повертаємо `inputTokens` = останній `measure()` і `retained` (§4).

Тест AC-17 використовує справжній `TiktokenTokenizer` і два набори: (а) 600 файлів, 50 KB опису, 5 docs; (б) CJK/emoji-щільний опис, docs і шляхи.

## 4. Grounding (S5, `grounding.ts`)
- **`retained`** (з `input.ts`):
  - `diff` — **усі** файли PR з повними діапазонами, незалежно від того, що потрапило в список (spec: allowed = diff-файли PR);
  - `blast` — лише caller-файли й рядки, що лишилися після обрізання, мінус шляхи diff-файлів (diff має пріоритет).
- `norm(p) = p.trim().replace(/^\.?\//, '')`, exact match, регістр не змінюємо.
- **Repair рядка:**
  - diff → найближча точка об'єднання діапазонів (tie → нижча);
  - blast → найближчий збережений caller-рядок;
  - валідних рядків немає → `null`.
- **Ref-діапазон:**
  - diff: repair start; end ≤ start → одиночний; інакше clamp до кінця hunk, що містить start;
  - blast: repair обох кінців; end ≤ start → одиночний.
  - Якщо після clamp/repair end === start → `path:L`.
- **Порядок:** drop refs → dedup refs → cap `REFS_PER_RISK_MAX` → drop risks без refs → cap 5 → truncate text. Focus: drop → dedup (file, line) → cap 7 → fallback D14.
- **Лічильники:** `risks_dropped`, `refs_dropped`, `focus_dropped`, `lines_repaired`.
- **`record.ts`:** `Buffer.byteLength(JSON.stringify(record), 'utf8') ≤ 32 768`. Інакше відкидати хвіст focus, далі хвіст risks (інваріанти grounding не порушуються). Якщо все одно не влізло → `BriefTooLargeError` → `job_failed`.

## 5. Ключі `brief.json` (S6; наявні не чіпати)
- **Секція й кнопки:** `section.title` «PR Brief» · `generate` · `regenerate` · `generating` «Generating…» · `empty.body`.
- **Списки:** `riskAreas` «Risk areas» · `reviewFocus` «Review focus — read these first» · `focusRow.aria` «Open {file} at line {line}» · `noRisks` (наявний — використовуємо).
- **Застарілість і навігація:** `stale` «New commits since this brief» · `notInDiff` «File not in this PR’s diff» · `notInDiffMarker` «not in diff».
- **Ризики:** `severity.{high,medium,low}` («High severity» тощо) · `kind.*`.
- **Збої:**
  - `failed.withBrief` «Brief generation failed — showing brief from {date}» · `failed.noBrief`;
  - `reason.{llm_unconfigured,llm_failed,llm_invalid,no_files,job_failed}` — для `llm_unconfigured`: «Configure a provider for Risk Brief in Settings»;
  - `settingsLink` · `retry` · `timedOut` «Taking longer than expected».

Фіксовані server-повідомлення (`FAILURE_MESSAGES`) — окремо, у `brief/constants.ts`. Клієнт показує свої ключі за `reason`.

## 6. Враховані INSIGHTS
| Запис | Вплив |
|---|---|
| server 2026-11-28 plain Error для платних job | S7: `retries:0`, `BriefJobError`, `maxRetries:0` |
| server 2026-12-06 `buildApp()` перед `running`-рядками | S9: вставки job-рядків після build |
| server 2026-12-13 reasoning-моделі обрізають JSON | `MAX_OUTPUT_TOKENS = 8000` |
| server flakes (`skills_meta`, `reviews.it` anthropic) | S9/S11: перезапустити перед дебагом |
| client `import type` only з shared | runtime-константи (kinds, icons) — локально |
| client стабільний `data` у mock-хуках | S10 (`page.test.tsx`, PrBriefSection) |
| client `borderColor` + `borderLeft*` | підсвітка рядка — лише longhand / outline |
| root: decode design bundle | S8/S10: звірка з «PR Detail · Overview (Brief)» |
| root: pnpm@10 для client | gates/installs |

## 7. Ризики
- **JobRunner timeout не скасовує handler.** Пом'якшення:
  - перевірка `expired()` від `scheduledAt` на старті й перед платним викликом;
  - deadline перед записом;
  - транзакційний `commitResult` з перевіркою latest.
- **Job у черзі PQueue** (concurrency 3, спільна з clone/index) може простояти > 90 с. Тоді він рахується failed і перед викликом відмовляє — свідомо, за D19.
- **PR видалено під час job.** `INSERT … SELECT FROM pull_requests` нічого не вставляє, FK → no-op.
- **Лог `blast: read repo-intel index` з `BlastService`** — не model-call; тест AC-15 фільтрує за `brief: model call`.
- **jsdom без `scrollIntoView`** — мокнути `Element.prototype.scrollIntoView`.
- **Зміна detail refresh (S2)** зачіпає й інші екрани. Тепер SHA оновлюється разом із файлами, що коректніше і для Smart Diff/Blast; `pulls-lookup.it` має лишитися зеленим.

## 8. Відкинуті варіанти
- Окремий метод для брифу в Project Context замість `limits`: дублювання.
- Прямий виклик `repoIntel.getBlastRadius`: `BlastService` уже робить mapping/degraded (D16).
- Записувати збій у `pr_brief.json`: суперечить D2.
- Окремий e2e-флоу: `page.test.tsx` покриває click → URL → reload.
- Копіювати `live`-виняток onboarding: дає вічний queued (review #3).

## 9. Де видно виклик моделі
- Server log (pino, stdout `pnpm dev` / `./scripts/dev.sh`): один запис `brief: model call` з prId, provider, model, tokens_in/out, cost_usd, latency_ms, input_tokens, outcome. Без err-об'єктів і raw.
- `pr_brief.json.usage` і `jobs.payload` (outcome/reason) — через `GET /pulls/:id/brief`.

## 10. Cross-model review
Рецензент: OpenAI codex (`gpt-6.3-astra`), вердикт «Request changes». Кожне посилання `path:line` перевірено вручну. Triage — основна сесія.

| # | Знахідка (коротко) | Рішення | Як / чому |
|---|---|---|---|
| 1 | SHA не відповідає файлам: detail refresh перезаписує файли без `headSha` і без транзакції; client key без SHA | accepted | Підтверджено `pulls/routes.ts:208-246`. S2: транзакція + `headSha`, `getPullSnapshot` (repeatable read); `usePrBrief` key з SHA; тести |
| 2 | Бюджет 8 000 не доведено: `truncateToTokens` оцінює, never-cut може не влізти | accepted | Підтверджено `helpers.ts:125-129`. Вимірюване різання з прогресом, перерахунок фінальних повідомлень, жорстка відмова (A9), Unicode-тест |
| 3 | Orphan-логіка onboarding: `live`-виняток і queued | accepted | Підтверджено `onboarding/service.ts:148-160`, `jobs.ts:61-78`. Вік від `scheduledAt` для queued/running без `live`; перевірка до фактів і перед викликом |
| 4 | Гонки guard / upsert / attempt; multi-instance | accepted (лише один процес) / multi-instance rejected | Одна транзакція `commitResult`; тести на затриманий старий handler і rollback. DB-lock для кількох інстансів — поза обсягом (A10) |
| 5 | Grounding не знає, що реально відправлено | accepted | `retained` з assembler; diff має пріоритет над Blast; repair Blast-кінців; `patch` відкидається на вході; sentinel перевіряється на запиті до провайдера |
| 6 | Project Context: недетермінований порядок, skipped губиться, читання після вичерпання бюджету | accepted | Підтверджено `agents/repository.ts:66-70`, `service.ts:87-108`. Сортування агентів, `skipped[]`, перевірка до читання |
| 7 | `.catch('other')` послаблює схему | narrowed | Дефолт користувача лишається, але лише для невідомого рядка (`preprocess`); відсутній або не-рядок → `llm_invalid`; три тести |
| 8 | 32 KB не забезпечено; `.length` ≠ байти | accepted | Дедуп refs + cap (A8), `Buffer.byteLength`, детермінований trim, тест із довгими багатобайтними шляхами |
| 9 | Витік секретів: raw у помилках/логах; відлуння моделі | narrowed | Фіксовані повідомлення, без raw/err у `jobs.error`, лозі, GET (підтверджено `openai.ts:135-137`). Політику «відлуння у виводі» відхилено |
| 10 | Limiter за IP, не за workspace; у test вимкнено | accepted | `keyGenerator` → `workspaceId`; it-тест з увімкненим limiter, 11-й POST → 429 з різних IP |
| 11 | Deep-link губиться, якщо Smart Diff приходить пізніше | accepted | Підтверджено `SmartDiffView.tsx:48-55`. Effect на `[target, groups]`, target у всіх гілках, `focusLine` `undefined` ≠ `null`; `page.test.tsx` |
| 12 | Fake не доводить відсутність transport-retry | accepted | Assert `maxRetries:0` + `timeoutMs>0` на межі brief; кейс openrouter у `llm-structured-retries` |
| 13 | Коміт spec/plan не впорядковано перед кодом | accepted | Новий S0; S11 — лише верифікація |
| — | Узагальнений job-фреймворк, cost UI | rejected | Поза мінімальним обсягом (колишні Rec1/Rec2 прибрано) |
