#!/usr/bin/env bash
# Write ONE review bundle for reviewer agents (architecture-reviewer, plan-verifier):
# diffstat + full diff of committed and uncommitted changes vs the base, including the
# contents of new untracked files. Reviewers read this file instead of re-discovering
# changes or opening whole files.
#
# Usage: scripts/review-diff.sh [base-ref] [pathspec ...]
#   base-ref  default: HEAD when the working tree has uncommitted changes (= the task's
#             own work), else main. A branch base is diffed from its merge-base with HEAD.
#   pathspec  limit the bundle (default: whole repo)
# Prints the absolute path of the bundle (inside .git/, never committed).
# Lockfiles, generated drizzle snapshots and .claude/worktrees are listed but not inlined.
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
OUTF="$(git rev-parse --absolute-git-dir)/devdigest-review.diff"
if [ $# -gt 0 ]; then BASE_REF=$1
elif [ -n "$(git status --porcelain -- . ':(exclude).claude/worktrees')" ]; then BASE_REF=HEAD
else BASE_REF=main; fi
[ $# -gt 0 ] && shift
BASE=$(git merge-base "$BASE_REF" HEAD)
if [ $# -gt 0 ]; then SPEC=("$@"); else SPEC=(.); fi

SKIP=(':(exclude).claude/worktrees' ':(exclude,glob)**/pnpm-lock.yaml'
      ':(exclude,glob)**/package-lock.json' ':(exclude,glob)**/migrations/meta/*_snapshot.json')

untracked() { git ls-files --others --exclude-standard -- "${SPEC[@]}" ':(exclude).claude/worktrees'; }

TMP_HEAD=$(mktemp); TMP_BODY=$(mktemp); trap 'rm -f "$TMP_HEAD" "$TMP_BODY"' EXIT
{
  echo "# Review bundle"
  echo "base: $BASE_REF @ $(git rev-parse --short "$BASE") · head: $(git rev-parse --abbrev-ref HEAD) @ $(git rev-parse --short HEAD) + working tree"
  echo "generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "How to read: start with Stat + Index, then Read this file with offset/limit at a file's line — not the whole bundle."
  echo
  echo "## Stat (tracked files, base → working tree)"
  git diff --stat=160 "$BASE" -- "${SPEC[@]}" ':(exclude).claude/worktrees'
  echo
  echo "## New untracked files"
  untracked | sed 's/^/- /'
  echo
  echo "## Not inlined (generated / lockfiles) — open only if needed"
  { git diff --name-only "$BASE" -- "${SPEC[@]}"; untracked; } | sort -u |
    grep -E '(pnpm-lock\.yaml|package-lock\.json|migrations/meta/.*_snapshot\.json)$' | sed 's/^/- /' || true
  echo
} >"$TMP_HEAD"
{
  git diff -U5 "$BASE" -- "${SPEC[@]}" "${SKIP[@]}"
  untracked | grep -vE '(pnpm-lock\.yaml|package-lock\.json|_snapshot\.json)$' |
    while IFS= read -r f; do git diff --no-index -U5 -- /dev/null "$f" || true; done
} >"$TMP_BODY"

# Index: "<line in bundle> <+added/-removed> <path>" — offsets account for header + index.
ENTRIES=$(grep -c '^diff --git' "$TMP_BODY" || true)
OFFSET=$(( $(wc -l <"$TMP_HEAD") + ENTRIES + 2 ))
{
  cat "$TMP_HEAD"
  echo "## Index (line → file)"
  awk -v off="$OFFSET" '
    function flush() { if (path != "") printf "- L%d  +%d/-%d  %s\n", start, add, del, path }
    /^diff --git / { flush(); start = NR + off; add = 0; del = 0; path = $NF; sub(/^b\//, "", path); next }
    /^\+\+\+ / || /^--- / { next }
    /^\+/ { add++ } /^-/ { del++ }
    END { flush() }' "$TMP_BODY"
  echo "## Diff"
  cat "$TMP_BODY"
} >"$OUTF"

LINES=$(wc -l <"$OUTF" | tr -d ' ')
[ "$LINES" -gt 6000 ] && echo "review-diff: WARNING — $LINES lines; narrow it with a pathspec or a closer base-ref" >&2
STAT=$(git diff --stat "$BASE" -- "${SPEC[@]}" ':(exclude).claude/worktrees' | tail -1 | sed 's/^ *//')
echo "$OUTF ($LINES lines; ${STAT:-no tracked changes}; $(untracked | wc -l | tr -d ' ') untracked)"
