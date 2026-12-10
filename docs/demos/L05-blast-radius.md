# Demo: Blast radius — what a PR can break, on the PR Overview and in Claude Code (L05)

Scenario for the `demo-video` skill (`/demo-video` on branch `L05-blast-radius`, or
`/demo-video docs/demos/L05-blast-radius.md`). Each `## Video N` section becomes one file in
`demo/L05-blast-radius/` (git-ignored): `0N-<name>.mp4`. Lines starting `Caption:` appear on screen.
Steps marked **(changes data)** change the dev DB. The `**Status:**` line under each video is
written by the skill (`scripts/mark.mjs`); a video marked ✅ is skipped unless you ask to re-record it.

Common setup: stack running (`./scripts/dev.sh`), 1440×900, dark theme. Target length: 1–2 min
per video. Captions are in Ukrainian and read as one narration: introduce the block, then the summary, then the changed helper; a caption tied to a click appears with the click. Concatenate the videos into `all.mp4` for the PR description.

**Test PR:** `dzaporozhchenko/dev-digest` **#13 "refactor(context): freeze the per-request tenancy
context"** (`/repos/fd6bac26-1498-433a-938c-cce84e894ab3/pulls/13`, not to be merged). It changes
the shared helper `getContext` (`server/src/modules/_shared/context.ts`). As of 2026-12-07 the map
shows 2 symbols · 8 callers · 27 endpoints · 0 crons; `getContext` has 8 callers (the route plugins
of repo-intel, settings, reviews, agents, pulls, repos, polling, workspace) and `RequestContext`
has none. No imported repo has cron jobs, so the cron counter shows 0. Index of the repo: `full`
at `92268dc9`, which is also the sha the `file:line` links point at.

Why the GitHub part is a separate video: `file:line` links open GitHub in a new tab, and the
recorder films only the first tab. Video 1 ends on the click; Video 2 starts on the page that
click opens (same URL).

Acceptance criteria covered: P1 all (the MCP item via the Note below) · P2 degraded + reason in
the UI, declaring file not among callers, limits from the server, no model call · P3 collapsible
tree, Tree / Graph toggle with a working graph, rank order, separate cron chips, Resync next to the badge, labels from `blast.json`.

---

## Video 1 — Blast radius: who calls the changed helper, and which endpoints it reaches

**Status:** ✅ recorded 2026-12-07 · [01-blast-radius-map.mp4](../../demo/L05-blast-radius/01-blast-radius-map.mp4) · 65 s

**Preconditions:** test PR #13 is imported and its files are fetched; repo index status `full`.
**Changes data:** nothing.

1. Open PR #13 (`/repos/fd6bac26-1498-433a-938c-cce84e894ab3/pulls/13`), tab **Overview**; scroll so the **Blast radius** block fills the screen.
   Caption: Ось вигляд нового компонента — Blast radius на вкладці Overview сторінки PR
2. Hold on the stats row: 2 symbols · 8 callers · 27 endpoints · 0 cron/jobs.
   Caption: Як бачимо з підсумку, у цьому PR змінено 2 символи: у них 8 викликачів, зачеплено 27 ендпоінтів, кронів немає
3. Hover `getContext()` — "8 callers".
   Caption: Змін зазнав спільний хелпер getContext — під ним усі місця, звідки його викликають
4. Hover the first caller `server/src/modules/repo-intel/routes.ts:38`.
   Caption: Кожен викликач показано як файл:рядок — це роут-модулі, що імпортують getContext
5. Hover the endpoint chips.
   Caption: Під викликачами — HTTP-ендпоінти, які зачепить зміна в getContext
6. Click **1 symbol without callers** — the caption appears with the click; `RequestContext` shows up.
   Caption: Символи без викликачів (тут — тип RequestContext) зібрано в один рядок, щоб не засмічувати дерево
7. Click **Collapse getContext**, then **Expand getContext**.
   Caption: Кожен символ згортається й розгортається; найважливіші, за rank, — зверху
8. Click **Graph**; scroll so the whole graph and its legend are visible (`getContext` → 8 caller nodes → endpoint nodes, "+19 more").
   Caption: Той самий результат можна переглянути як граф: змінений символ → викликачі → ендпоінти
9. Hover the graph.
   Caption: Наприклад, settingsRoutes веде до GET /settings, GET /settings/secrets-status і PUT /settings
10. Hold, then hold again without a caption (3 s).
    Caption: Решту ендпоінтів згорнуто у «+19 more», щоб граф лишався читабельним
11. Click **Tree**.
    Caption: Повернімося до дерева й відкриймо одного з викликачів у коді
12. Click `server/src/modules/settings/routes.ts:29` (the caption is shown right before the click: after it the browser switches to the new GitHub tab, which the recorder does not film).
    Caption: Клік на файл:рядок відкриває саме цей рядок у GitHub

## Video 2 — Blast radius: the callers in code on GitHub

**Status:** ✅ recorded 2026-12-07 · [02-callers-on-github.mp4](../../demo/L05-blast-radius/02-callers-on-github.mp4) · 18 s

**Preconditions:** the repo is public on GitHub (it is).
**Changes data:** nothing.

1. Open `https://github.com/dzaporozhchenko/dev-digest/blob/92268dc92dc69b7cdfa94104276b46e0662a3c73/server/src/modules/settings/routes.ts#L29` (the URL the click in Video 1 opened).
   Caption: Ось settings/routes.ts, рядок 29: обробник GET /settings викликає getContext(container, req)
2. Hold on the highlighted line.
   Caption: Тобто це справжній споживач зміненої функції, а не одна з її власних залежностей
3. Open the second caller, `…/server/src/modules/agents/routes.ts#L156`.
   Caption: Другий викликач — agents/routes.ts:156: роут так само бере workspaceId із getContext

## Video 3 — Blast radius: no callers, and an incomplete index

**Status:** ✅ recorded 2026-12-07 · [03-no-callers-and-degraded.mp4](../../demo/L05-blast-radius/03-no-callers-and-degraded.mp4) · 19 s

**Preconditions:** `dzaporozhchenko/dev-digest` PR #3 is imported (one changed symbol, no callers);
seeded `acme/payments-api` PR #482 exists and its repo index is `degraded` with reason `no_data`.
**Changes data:** nothing.
**Not filmed:** clicking **Resync** — it starts a re-index job of the seeded repo.

1. Open PR #3 (`/repos/fd6bac26-1498-433a-938c-cce84e894ab3/pulls/3`), tab **Overview**.
   Caption: Тепер граничні стани. У PR #3 змінений символ ніхто не викликає — і блок прямо про це пише
2. Open `acme/payments-api` PR #482 (`/repos/b96ec3d9-9692-4f03-9e9f-8302cdf0112e/pulls/482`).
   Caption: А тут індекс репозиторію неповний: замість порожньої карти — позначка з причиною від сервера
3. Hover **Resync**.
   Caption: Поруч — кнопка Resync, що запускає перебудову індексу цього репозиторію

## Video 4 — Blast radius: the same map in Claude Code via MCP

**Status:** ✅ recorded 2026-12-07 · [04-claude-code-mcp.mp4](../../demo/L05-blast-radius/04-claude-code-mcp.mp4) · 41 s

**Preconditions:** a real headless Claude Code run was captured first:
`claude -p "Покажи карту впливу (blast radius) для PR #13 у dzaporozhchenko/dev-digest. …" --mcp-config .mcp.json --strict-mcp-config --allowedTools mcp__devdigest__get_blast_radius --output-format stream-json --verbose`
(a fresh MCP server from the branch code). Its transcript is rendered verbatim into
`demo/L05-blast-radius/cc/index.html` (raw run: `cc/claude-p-run.jsonl`) and served with
`python3 -m http.server 3900 --bind 127.0.0.1` from that folder. The browser recorder cannot film
a terminal, so the page replays the real transcript; its header says so.
**Changes data:** nothing (the `claude -p` run itself costs ~$0.31 of model usage).

1. Open `http://127.0.0.1:3900/index.html` — the prompt, "MCP server devdigest: connected".
   Caption: Тепер те саме в Claude Code: просимо карту впливу для PR #13 (реальний прогін, текст не редагувався)
2. Hover the tool call `devdigest - get_blast_radius (MCP) {"repo": …, "pr_number": 13}`.
   Caption: Claude викликає MCP-інструмент get_blast_radius — він лише читає дані
3. Hover the tool result.
   Caption: Інструмент повертає відповідь того самого роута GET /pulls/:id/blast, що й сторінка
4. Scroll to the answer: the 8 callers table and "Ендпоінти (27)".
   Caption: У відповіді — ті самі 2 символи, 8 викликачів файл:рядок і 27 ендпоінтів
5. Open PR #13 in DevDigest, scroll to the **Blast radius** block.
   Caption: Порівняймо з блоком на сторінці PR: карта та сама — 2 / 8 / 27 і ті самі вісім викликачів
6. Hold 10 s on the closing sentence (why no model and no re-parse).
   Caption: Карта не потребує ні моделі, ні нового парсингу: repo-intel ще при клонуванні розібрав репозиторій (ast-grep) і зберіг у Postgres символи, посилання й граф імпортів, тож роут лише читає їх SQL-запитами — детерміновано, за десятки мілісекунд.
