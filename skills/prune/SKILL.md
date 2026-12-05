---
name: prune
description: Slim down and consolidate a codebase — especially one built largely by AI agents — by removing dead code, unused features and dependencies, duplicates, needless abstraction, over-defensive bloat, and drifted docs, and by refactoring tangled or scattered structure while preserving active behavior. Use when the user invokes prune, asks for a cleanup, slimming, or simplification/refactoring pass over a project, or says the codebase has grown bloated or tangled. Not for polishing a single recent diff, speculative rewrites, or feature work.
---

# Prune

Agents add code far more readily than they delete or unify it. Across sessions, projects accumulate parallel helpers, redundant guards, abandoned paths, pass-through layers, and tangled modules with no clear owner.

Fight that entropy with targeted deletion and **subtractive, consolidating refactoring** — aiming for a net reduction in what a reader must understand (fewer concepts, paths, branches, and dependencies), while keeping active behavior unchanged unless the user explicitly approves removing a feature.

## Scope and Taste

- **Consolidate, don't speculate.** Focus on removing dead weight and simplifying real structure: converging duplicate implementations onto one owner, flattening unnecessary layers, untangling cycles or god modules, and simplifying logic weighed down by accumulated special cases. Splitting a god module or clarifying a boundary may occasionally add a file or lines locally when coupling and cognitive load clearly drop.
- **Skip low-value churn.** Avoid speculative abstractions for hypothetical futures, helpers extracted for just two call sites, cosmetic renaming or formatting churn, and sweeping architecture rewrites (propose big rewrites separately).
- **Respect the workspace.** Work on the current branch without creating branches or worktrees, and leave uncommitted user changes untouched. Survey the whole repo by default; honor narrower scopes while still checking references repo-wide before removing or reshaping shared code.

## Protected Boundaries

Deleting unused internal code, features, and internal APIs is in scope. Protect these three boundaries:

- **Inventory assets:** Copied or vendored component libraries (e.g. `components/ui/`, shadcn/ui), generated code, vendored third-party sources, and asset packs. Never prune their unused members or refactor their internals; update generated code at its source. Application code reimplementing an asset is a good candidate to replace with the asset.
- **External contracts:** Published exports, HTTP/RPC endpoints, CLI/config/env interfaces, webhooks, remote flags, database migrations, and persisted data formats. Zero in-repo callers proves nothing — confirm with the user before changing them.
- **Agent instruction files:** `AGENTS.md`, `CLAUDE.md`, and similar files shape every future session. Never edit them silently; always propose changes and wait for explicit user approval.

When unsure whether something is protected or intentional complexity, ask rather than guessing.

## Where to Look

Prioritize root causes over leaf symptoms — when several smells stem from missing ownership or a missing boundary, address the structure instead of trimming symptoms one by one.

- **Dead weight:** Unreachable code, unused or trivial dependencies, unused internal features and APIs.
- **Duplication & leftovers:** Parallel implementations, abandoned migration/legacy paths, obsolete shims, settled flags, and drifted docs or scratch artifacts.
- **Over-engineering & noise:** Redundant guards and no-op `try/catch` wrappers, single-implementation abstractions, pass-through layers, mock-only tests, and narrative change-history comments.
- **Structural tangles:** Cycles, scattered ownership, god modules (`git log` churn hotspots), missing boundaries, and framing debt.

Use project or ephemeral static-analysis and dependency tools (e.g. `knip`, `vulture`, `deadcode`, `madge`, `jscpd`) where helpful without adding project dependencies. Treat tool output as leads, verify against dynamic reachability (framework conventions, reflection, configs, CI/deploy scripts), and back every proposal with concrete evidence.

## Workflow

Scale depth and ceremony to the repository size and risk of the changes.

1. **Baseline.** Read agent instructions for repo conventions and constraints, note any dirty user changes, and check what verification is available and feasible (build, typecheck, lint, tests, and whether local runtime or end-to-end checks can be run safely). Run the baseline checks and flag up front if coverage is weak or key checks fail.
2. **Survey & triage (read-only).** Explore the codebase and separate provably safe mechanical cleanups from judgment calls (feature/API/test removals, guard or abstraction simplification, structural refactors, agent-instruction updates). Present one concise proposal ordered by payoff per risk — covering root cause, target shape, trade-offs, and verification plan for larger refactors — and confirm once before editing (unless the user asked to run safe cleanups directly).
3. **Execute.** Clear dead code first, then apply approved refactors. Keep changes cleanly revertible, verify as you go (when refactoring thinly tested behavior, capture current observable behavior before reshaping it), and remove the full trail of deleted code. **Land refactors completely or revert** — never leave old and new paths coexisting via shims, and revert unexpected regressions instead of patching around them. Enforce newly established rules in an existing linter when available.
4. **Verify & review.** Proving nothing broke matters more than reading the diff.
   - **Verify at the highest safe, practical fidelity:** Run the full automated suite (build, typecheck, lint, tests, structural checks) as the baseline, not the ceiling — static checks and mocked unit tests often miss runtime wiring failures. Match verification depth to change risk and environment feasibility: when changes touch runtime behavior, wiring, or user-facing flows and the system can be run locally at reasonable cost, actually exercise affected paths end-to-end (boot the app/service, run real CLI commands, call local endpoints, or walk key UI flows). Where full E2E is impractical, unavailable, or disproportionate to a purely local change, verify at the highest practical layer (integration tests, startup/dry-run checks, built-package smoke imports, or before/after behavior comparisons). Keep all verification strictly safe and isolated: use local, fixture, ephemeral, or read-only checks, never touch production or external live state, and clean up temporary artifacts.
   - **Independent review:** Pair verification with an adversarial diff review in a fresh, read-only context (without passing your own justifications) to catch what tests miss: subtle behavior drift, hidden dynamic reachability, unjustified guard removals, protected-boundary violations, and incomplete migrations or leftovers. Revert or fix valid findings (proposing boundary or instruction changes instead of leaving unapproved edits), then re-verify.
5. **Report.** Summarize concisely in the reply rather than writing report files into the repo: net impact, verification results (distinguishing end-to-end vs. unit/static checks, plus any gaps or why E2E was not feasible), review outcomes, deferred items worth revisiting, and any proposed convention updates for agent instructions or linters (applying instruction edits only after approval).
