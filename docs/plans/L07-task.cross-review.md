# Cross-model plan review — OpenAI Codex CLI 0.177.4, model gpt-6.3-astra (2026-12-14)

Raw output, read-only sandbox. Disposition of each finding: `L07-task.notes.md` §10.


1. **[blocker] The cached SHA can describe a different diff from the one used for generation (AC-29).** PR-list synchronization updates `headSha` independently. Detail refresh deletes and reinserts files, then updates body and statistics without updating `headSha`. Reading the SHA at job start therefore does not establish a consistent snapshot. The client query key also ignores SHA changes.  
   **Evidence:** `docs/plans/L07-task.notes.md:19`, `server/src/modules/pulls/routes.ts:67–75,212–246`, `docs/plans/L07-task.md:119,137`.  
   **Fix:** Persist a coherent detail snapshot transactionally, establish which SHA owns the stored files, and prevent generation from mismatched snapshots. Include `headSha` in the client query key or invalidate on change. Test list refresh, detail refresh, and generation racing a push.

2. **[blocker] The 8,000-token guarantee is unproven (AC-17).** `truncateToTokens` estimates a character offset and appends a marker without checking the resulting token count. The notes additionally assume never-cut content always fits within approximately 1,500 tokens. Even normal Intent allows twenty 200-character scope items, whose token density varies considerably.  
   **Evidence:** `docs/plans/L07-task.notes.md:23–30`, `server/src/modules/project-context/helpers.ts:125–129`, `server/src/modules/project-context/service.ts:110–114`, `server/src/modules/intent/constants.ts:74–75`.  
   **Fix:** Use measured truncation with guaranteed progress, recount the fully rendered messages including wrappers and markers, and enforce a final hard limit before calling the provider. Define explicit behavior when mandatory content alone exceeds the budget. Test high-token-density Unicode and uneven document content.

3. **[major] Copying onboarding orphan detection violates the 90-second lifecycle (AC-3, AC-12).** Onboarding exempts every locally live job from expiration and immediately treats a non-local queued job as orphaned. The runner starts its timeout only after dequeue. A locally queued job can consequently block regeneration indefinitely, while another process can duplicate a fresh queued job.  
   **Evidence:** `server/src/modules/onboarding/service.ts:148–160`, `server/src/platform/jobs.ts:61–78`, `docs/plans/L07-task.md:130–134`.  
   **Fix:** Measure expiration from `scheduledAt` for both queued and running jobs, irrespective of `live`. Reject expired handlers before fact collection and immediately before the paid call. Test both locally queued and recently queued non-local jobs.

4. **[major] The latest-job guard and persistence are subject to races (AC-3, AC-7, AC-9).** The proposed guard, upsert and attempt update are separate operations. An older handler can pass its guard and overwrite a newer result. An attempt-update failure after a successful upsert can also report failure after replacing the last good brief. The onboarding mutex protects only one service instance.  
   **Evidence:** `docs/plans/L07-task.md:131–136`, `server/src/modules/onboarding/service.ts:119–137,222–242`, `server/src/modules/onboarding/repository.ts:78–85,106–112`.  
   **Fix:** Serialize admission per workspace/PR at the database boundary if multiple instances are supported. Make latest-job verification, conditional replacement and successful attempt recording atomic. Test delayed old handlers and rollback on attempt-write failure.

5. **[major] Grounding cannot reliably reconstruct the facts actually sent (AC-18, AC-23–26).** The assembler returns only user text, token count and truncation flags, while grounding requires the surviving Blast caller files and lines. The notes also define range-end clamping only for diff hunks, leaving Blast-only ranges underspecified.  
   **Evidence:** `docs/plans/L07-task.md:107–111`, `docs/plans/L07-task.notes.md:35–39`, `specs/2026-12-14-pr-brief.md:58–65`.  
   **Fix:** Return a typed projection of retained facts alongside the prompt. Keep full diff ranges separately for grounding, give diff files precedence over overlapping Blast files, and repair both Blast endpoints against retained caller lines. Strip `patch` at the extraction boundary and assert the sentinel is absent from the actual provider request, including context and deletion lines.

6. **[major] Project Context provenance and selection order are incomplete (AC-17, AC-19).** `resolveForRun` returns metadata only for included documents. Missing and skipped paths are logged, and a missing clone returns empty arrays. The enabled-agent query has no ordering, so the first five documents can vary.  
   **Evidence:** `server/src/modules/project-context/service.ts:17–23,87–108,115–133`, `server/src/modules/agents/repository.ts:66–70`, `docs/plans/L07-task.md:84–86,134`, `specs/2026-12-14-pr-brief.md:323–329`.  
   **Fix:** Establish deterministic agent and attachment ordering, retain skipped-path metadata, and derive final provenance from the post-budget selection. Stop reading further documents once the document budget is exhausted.

7. **[major] The proposed risk-kind fallback weakens the required schema (AC-20).** Zod `.catch('other')` accepts missing, incorrectly typed and unknown values. The internal model contract explicitly requires an enum. The existing shared `Risk.kind: string` does not relax that boundary.  
   **Evidence:** `docs/plans/L07-task.md:66,206`, `specs/2026-12-14-pr-brief.md:336–343`, `server/src/vendor/shared/contracts/brief.ts:50–56`.  
   **Fix:** Remove `.catch`, require the specified enum and nullable line fields, and test unknown, missing and malformed kinds through the real structured-output parser.

8. **[major] The 32 KB storage limit has no enforcement mechanism.** Risk and focus counts are capped, but `file_refs`, path lengths and skipped-document provenance remain unbounded. A `JSON.stringify(...).length` assertion also measures UTF-16 code units rather than UTF-8 bytes.  
   **Evidence:** `docs/plans/L07-task.md:111–113`, `server/src/vendor/shared/contracts/brief.ts:50–56`, `specs/2026-12-14-pr-brief.md:202,323–330`.  
   **Fix:** Deduplicate references, define deterministic byte-budget trimming that preserves grounding invariants, and check `Buffer.byteLength(JSON.stringify(record), 'utf8')` before persistence. Include long paths and multibyte fixtures.

9. **[major] Secret and document leakage tests need adversarial model output (AC-43).** Removing raw prompt fields from the record does not prevent the model from echoing a secret or attached-document content into summary, explanations or reasons. OpenAI validation errors also retain raw model output, and JobRunner persists thrown error messages.  
   **Evidence:** `docs/plans/L07-task.md:135–136,203`, `server/src/adapters/llm/openai.ts:135–137`, `server/src/platform/jobs.ts:98–105`, `specs/2026-12-14-pr-brief.md:146`.  
   **Fix:** Use sanitized fixed failure messages, avoid logging provider error objects, and establish an output leakage policy for known secrets and copied document excerpts. Test a provider that deliberately echoes the seeded secret and document sentinel.

10. **[major] IP-based throttling does not satisfy workspace tenancy (D19).** The plan explicitly substitutes IP for workspace. Multiple IPs can access the same default workspace, and test mode disables global rate limiting. The PR lookup itself is correctly workspace-scoped.  
    **Evidence:** `docs/plans/L07-task.md:209`, `server/src/modules/_shared/context.ts:9–22`, `server/src/app.ts:109–110`, `server/src/modules/reviews/repository/pull.repo.ts:9–18`.  
    **Fix:** Key the generation limiter by authenticated workspace ID and exercise it with rate limiting enabled. Verify the eleventh request returns 429 across different client IPs, alongside the foreign/unknown 404 tests.

11. **[major] Deep-link expansion can fail when Smart Diff loads asynchronously (AC-30–34).** `SmartDiffView` initially renders a plain viewer and subsequently replaces it with grouped viewers. An effect triggered only by a target change can run before groups exist, leaving the eventual target group collapsed. Separate component tests also miss the complete click-to-URL path.  
    **Evidence:** `client/src/app/repos/[repoId]/pulls/[number]/_components/SmartDiffView/SmartDiffView.tsx:48–55,100–140`, `docs/plans/L07-task.md:92–96,220–224`.  
    **Fix:** Resolve expansion when either the target or group data changes, propagate the target through every viewer branch, and distinguish a file-only target from an untargeted card. Add a page-level test covering delayed Smart Diff data, navigation, reload and Original mode.

12. **[minor] The one-call implementation is sound, but the proposed fake alone cannot verify transport retries (AC-14, AC-22).** OpenAI and Anthropic disable SDK retries when `maxRetries: 0`. OpenRouter disables SDK retries only when a positive `timeoutMs` is supplied. S6 supplies both, so no provider rewrite is needed.  
    **Evidence:** `server/src/adapters/llm/openai.ts:96–113`, `server/src/adapters/llm/anthropic.ts:99–122`, `reviewer-core/src/llm/openrouter.ts:67–74`, `server/test/llm-structured-retries.test.ts:38–51`.  
    **Fix:** Assert both request options at the brief boundary, retain the existing transport regression tests, and cover OpenRouter's single-attempt behavior with invalid output and HTTP 500. Check remaining job time before initiating the paid call.

13. **[minor] Phase ordering needs an explicit pre-implementation gate (AC-44).** S10 depends on completed implementation yet owns committing the spec and plan before implementation commits. The declared parallel file sets otherwise appear disjoint.  
    **Evidence:** `docs/plans/L07-task.md:73–90,154–178`, `docs/plans/L07-task.notes.md:4–10`.  
    **Fix:** Move the spec/plan commit into S0 before dispatching implementation work. Keep final verification in S10. Preserve single ownership of `brief.json` and avoid extracting a generic job framework or adding a cost UI in this feature.

**Verdict:** Request changes before implementation. The existing contracts, service boundaries, model selection and provider retry controls are largely suitable. The primary blockers are establishing a trustworthy SHA-to-diff snapshot and enforcing the actual input budget. Resolve those alongside atomic job replacement, retained-fact grounding and the identified acceptance-test gaps before approving parallel execution. No files were modified.