# Demo: Blast radius — what a PR can break, on the PR Overview and in Claude Code (L05)

Scenario for the `demo-video` skill (`/demo-video` on branch `L05-blast-radius`, or
`/demo-video docs/demos/L05-blast-radius.md`). Each `## Video N` section becomes one file in
`demo/L05-blast-radius/` (git-ignored): `0N-<name>.mp4`. Lines starting `Caption:` appear on screen.
Steps marked **(changes data)** change the dev DB. The `**Status:**` line under each video is
written by the skill (`scripts/mark.mjs`); a video marked ✅ is skipped unless you ask to re-record it.

Common setup: stack running (`./scripts/dev.sh`), 1440×900, dark theme. Target length: 1–2 min
per video. Captions are in Ukrainian. Concatenate the videos into `all.mp4` for the PR description.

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

**Status:** ✅ recorded 2026-12-07 · [01-blast-radius-map.mp4](../../demo/L05-blast-radius/01-blast-radius-map.mp4) · 74 s

**Preconditions:** test PR #13 is imported and its files are fetched; repo index status `full`.
**Changes data:** nothing.

1. Open PR #13 (`/repos/fd6bac26-1498-433a-938c-cce84e894ab3/pulls/13`), tab **Overview**.
   Caption: PR #13 змінює спільний хелпер getContext — що від нього залежить?
2. Scroll to the **Blast radius** block. Hold on the stats row: 2 symbols · 8 callers · 27 endpoints · 0 cron/jobs.
   Caption: Підсумок: 2 змінені символи, 8 викликачів, 27 ендпоінтів, 0 кронів
3. Hover `getContext()` — "8 callers".
   Caption: Під символом — його викликачі у форматі файл:рядок
4. Hover the first caller `server/src/modules/repo-intel/routes.ts:38`.
   Caption: Це роут-модулі, які імпортують getContext — а не файл, де він оголошений
5. Hover the endpoint chips under the callers.
   Caption: Під викликачами — HTTP-ендпоінти, які зачіпає ця зміна
6. Click **1 symbol without callers**. `RequestContext` appears.
   Caption: Символи без викликачів не засмічують дерево — вони в одному згорнутому рядку
7. Click **Collapse getContext**, then **Expand getContext**.
   Caption: Дерево згортається й розгортається; символи впорядковані за rank
8. Click **Graph**. Scroll so the whole graph and its legend are visible: `getContext` → 8 caller
   nodes → endpoint nodes, the rest folded into "+19 more".
   Caption: Другий вигляд — граф: змінений символ → викликачі → зачеплені ендпоінти
9. Hover the graph.
   Caption: settingsRoutes веде до GET /settings, GET /settings/secrets-status, PUT /settings
10. Hold on the graph without a caption (3 s).
    Caption: Решту ендпоінтів згорнуто у «+19 more», щоб граф лишався читабельним
11. Click **Tree** to switch back.
12. Click `server/src/modules/settings/routes.ts:29`.
   Caption: Клік на файл:рядок відкриває саме цей рядок у GitHub (нова вкладка)

## Video 2 — Blast radius: the callers in code on GitHub

**Status:** ✅ recorded 2026-12-07 · [02-callers-on-github.mp4](../../demo/L05-blast-radius/02-callers-on-github.mp4) · 18 s

**Preconditions:** the repo is public on GitHub (it is).
**Changes data:** nothing.

1. Open `https://github.com/dzaporozhchenko/dev-digest/blob/92268dc92dc69b7cdfa94104276b46e0662a3c73/server/src/modules/settings/routes.ts#L29` (the URL the click in Video 1 opened).
   Caption: settings/routes.ts:29 — GET /settings викликає getContext(container, req)
2. Hold on the highlighted line 29.
   Caption: Це справжній споживач зміненої функції, а не її власна залежність
3. Open the second caller, `…/server/src/modules/agents/routes.ts#L156`.
   Caption: agents/routes.ts:156 — ще один роут, що бере workspaceId із getContext

## Video 3 — Blast radius: no callers, and an incomplete index

**Status:** ✅ recorded 2026-12-07 · [03-no-callers-and-degraded.mp4](../../demo/L05-blast-radius/03-no-callers-and-degraded.mp4) · 27 s

**Preconditions:** `dzaporozhchenko/dev-digest` PR #3 is imported (one changed symbol, no callers);
seeded `acme/payments-api` PR #482 exists and its repo index is `degraded` with reason `no_data`.
**Changes data:** nothing.
**Not filmed:** clicking **Resync** — it starts a re-index job of the seeded repo.

1. Open PR #3 (`/repos/fd6bac26-1498-433a-938c-cce84e894ab3/pulls/3`), tab **Overview**, scroll to **Blast radius**.
   Caption: Коли викликачів немає — зрозумілий текст, а не порожній блок
2. Open `acme/payments-api` PR #482 (`/repos/b96ec3d9-9692-4f03-9e9f-8302cdf0112e/pulls/482`), scroll to **Blast radius**.
   Caption: Індекс неповний — окрема позначка з причиною від сервера
3. Hover **Resync**.
   Caption: Поруч — Resync: перебудувати індекс репозиторію одним кліком
4. Hold.
   Caption: Карта без моделі й без парсингу: роут один раз читає готовий індекс repo-intel

## Video 4 — Blast radius: the same map in Claude Code via MCP

**Status:** ✅ recorded 2026-12-07 · [04-claude-code-mcp.mp4](../../demo/L05-blast-radius/04-claude-code-mcp.mp4) · 42 s

**Preconditions:** a real headless Claude Code run was captured first:
`claude -p "Покажи карту впливу (blast radius) для PR #13 у dzaporozhchenko/dev-digest. …" --mcp-config .mcp.json --strict-mcp-config --allowedTools mcp__devdigest__get_blast_radius --output-format stream-json --verbose`
(a fresh MCP server from the branch code). Its transcript is rendered verbatim into
`demo/L05-blast-radius/cc/index.html` (raw run: `cc/claude-p-run.jsonl`) and served with
`python3 -m http.server 3900 --bind 127.0.0.1` from that folder. The browser recorder cannot film
a terminal, so the page replays the real transcript; its header says so.
**Changes data:** nothing (the `claude -p` run itself costs ~$0.31 of model usage).

1. Open `http://127.0.0.1:3900/index.html` — the prompt, "MCP server devdigest: connected".
   Caption: Claude Code: «покажи карту впливу PR #13» — реальний прогін, без редагування
2. Hover the tool call `devdigest - get_blast_radius (MCP) {"repo": …, "pr_number": 13}`.
   Caption: Агент викликає MCP-інструмент get_blast_radius (readOnlyHint: true)
3. Hover the tool result.
   Caption: Інструмент лише читає той самий роут GET /pulls/:id/blast, що й сторінка
4. Scroll to the answer: the 8 callers table and "Ендпоінти (27)".
   Caption: Відповідь: 2 символи, 8 викликачів, 27 ендпоінтів — ті самі файл:рядок
5. Open PR #13 in DevDigest, scroll to the **Blast radius** block.
   Caption: А це блок на сторінці PR: та сама карта — 2 / 8 / 27 і ті самі 8 викликачів
6. Hold.
   Caption: Без моделі й без повторного парсингу: роут один раз читає готовий індекс repo-intel
