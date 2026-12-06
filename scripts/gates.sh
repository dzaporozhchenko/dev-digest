#!/usr/bin/env bash
# Run the repo's gates (typecheck + tests) once per code state and cache the result,
# so the implementer, plan-verifier and the main session do not re-run identical suites.
#
# Usage: scripts/gates.sh [--check] [--no-it] [pkg ...]
#   pkg      server | client | reviewer-core | mcp | e2e. Default: packages touched by the
#            working tree vs HEAD, expanded by dependency edges (reviewer-core -> server,
#            server/src/vendor/shared -> reviewer-core, mcp). Nothing touched -> all but e2e, mcp.
#   --check  if the code hash is unchanged since the last run and that run covered the
#            requested packages, print the cached summary instead of re-running.
#   --no-it  skip server *.it.test.ts (no Docker).
#
# Output: one line per gate (PASS | FAIL | SKIP); on FAIL the tail of its log.
# Logs and the cache live in "$(git rev-parse --git-dir)/devdigest-gates/" — never committed.
# Exit: 0 all passed · 1 a gate failed · 2 nothing failed but a gate was skipped.
set -uo pipefail
export NO_COLOR=1 FORCE_COLOR=0 CI=1

ROOT=$(git rev-parse --show-toplevel) || exit 1
cd "$ROOT" || exit 1
OUT="$(git rev-parse --absolute-git-dir)/devdigest-gates"
mkdir -p "$OUT"
PKGS_ALL="reviewer-core server client mcp e2e"

check=0; it=1; req=""
for a in "$@"; do
  case "$a" in
    --check) check=1 ;;
    --no-it) it=0 ;;
    server|client|reviewer-core|mcp|e2e) req="$req $a" ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) echo "gates: unknown argument '$a'" >&2; exit 64 ;;
  esac
done

changed_files() {
  { git diff HEAD --name-only -- $PKGS_ALL; git ls-files --others --exclude-standard -- $PKGS_ALL; } | sort -u
}

has() { case " $1 " in *" $2 "*) return 0 ;; esac; return 1; }

if [ -z "$req" ]; then
  files=$(changed_files)
  for p in $PKGS_ALL; do
    printf '%s\n' "$files" | grep -q "^$p/" && req="$req $p"
  done
  printf '%s\n' "$files" | grep -q '^server/src/vendor/shared/' && req="$req reviewer-core mcp"
  has "$req" reviewer-core && req="$req server"
  [ -z "$req" ] && req="reviewer-core server client"
fi
pkgs=""
for p in $PKGS_ALL; do has "$req" "$p" && pkgs="$pkgs $p"; done
pkgs=${pkgs# }

code_hash() {
  {
    git rev-parse HEAD
    git diff HEAD --binary -- $PKGS_ALL
    git ls-files --others --exclude-standard -z -- $PKGS_ALL |
      while IFS= read -r -d '' f; do printf '\n== %s\n' "$f"; cat "$f"; done
  } | shasum -a 256 | cut -c1-16
}
hash=$(code_hash)

if [ "$check" = 1 ] && [ -f "$OUT/last" ]; then
  c_hash=$(sed -n 's/^hash=//p' "$OUT/last")
  c_pkgs=$(sed -n 's/^pkgs=//p' "$OUT/last")
  c_it=$(sed -n 's/^it=//p' "$OUT/last")
  hit=1
  [ "$c_hash" = "$hash" ] || hit=0
  for p in $pkgs; do has "$c_pkgs" "$p" || hit=0; done
  if has "$pkgs" server && [ "$it" = 1 ] && [ "$c_it" != 1 ]; then hit=0; fi
  if [ "$hit" = 1 ]; then
    echo "gates: CACHED — code hash $hash unchanged since $(sed -n 's/^at=//p' "$OUT/last") (pkgs: $c_pkgs)"
    sed -n '/^---$/,$p' "$OUT/last" | sed '1d'
    exit "$(sed -n 's/^status=//p' "$OUT/last")"
  fi
fi

echo "gates: code hash $hash · pkgs: $pkgs$([ "$it" = 0 ] && echo ' · --no-it')"
results=""; failed=0; skipped=0

record() { echo "$1"; results="$results$1"$'\n'; }

run() { # run <label> <dir> <cmd...>
  local label=$1 dir=$2; shift 2
  local log="$OUT/$(printf '%s' "$label" | tr -c 'a-zA-Z0-9' '_').log"
  local t0=$SECONDS rc counts
  ( cd "$dir" && "$@" ) >"$log" 2>&1; rc=$?
  counts=$(grep -E '^ +Tests +[0-9]' "$log" | tail -1 | sed -E 's/^ +Tests +//; s/ +\([0-9]+\)$//')
  if [ "$rc" = 0 ]; then
    record "PASS $label${counts:+ — $counts} ($((SECONDS - t0))s)"
  else
    failed=1
    record "FAIL $label${counts:+ — $counts} ($((SECONDS - t0))s) · log: $log"
    echo "---- tail of $log"; tail -40 "$log"; echo "----"
  fi
}

need_deps() { # need_deps <dir> <install hint>
  [ -d "$1/node_modules" ] && return 0
  failed=1; record "FAIL $1 — node_modules missing; run: $2"; return 1
}

for p in $pkgs; do
  case "$p" in
    reviewer-core)
      need_deps reviewer-core "cd reviewer-core && npm ci" || continue
      run "reviewer-core typecheck" reviewer-core npm run typecheck
      run "reviewer-core test" reviewer-core npm test ;;
    server)
      need_deps server "cd server && pnpm install --frozen-lockfile" || continue
      need_deps reviewer-core "cd reviewer-core && npm ci" || continue
      run "server typecheck" server pnpm typecheck
      run "server unit" server pnpm exec vitest run --exclude '**/*.it.test.ts'
      if [ "$it" = 0 ]; then
        skipped=1; record "SKIP server integration — --no-it"
      elif ! docker info >/dev/null 2>&1; then
        skipped=1; record "SKIP server integration — Docker unavailable"
      else
        run "server integration" server pnpm exec vitest run .it.test
      fi ;;
    client)
      need_deps client "cd client && npx -y pnpm@10 install --frozen-lockfile" || continue
      run "client typecheck" client npx -y pnpm@10 typecheck
      run "client test" client npx -y pnpm@10 test ;;
    mcp)
      # mcp type-checks @devdigest/shared from server/src/vendor/shared, whose `zod` (v3)
      # resolves from server/node_modules by file location.
      need_deps server "cd server && pnpm install --frozen-lockfile" || continue
      need_deps mcp "cd mcp && npm ci" || continue
      run "mcp typecheck" mcp npm run typecheck
      run "mcp test" mcp npm test ;;
    e2e)
      need_deps e2e "cd e2e && npm ci" || continue
      run "e2e typecheck" e2e npm run typecheck ;;
  esac
done

status=0; [ "$skipped" = 1 ] && status=2; [ "$failed" = 1 ] && status=1
# The code may have changed while gates ran (e.g. a generated file); cache only a stable state.
if [ "$(code_hash)" = "$hash" ]; then
  { echo "hash=$hash"; echo "pkgs=$pkgs"; echo "it=$it"; echo "status=$status"
    echo "at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"; echo "---"; printf '%s' "$results"; } >"$OUT/last"
else
  echo "gates: code changed during the run — result not cached"
fi
echo "gates: $([ $status = 0 ] && echo PASS || ([ $status = 2 ] && echo 'PASS with skips' || echo FAIL))"
exit "$status"
