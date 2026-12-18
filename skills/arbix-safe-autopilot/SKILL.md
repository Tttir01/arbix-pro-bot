---
name: arbix-safe-autopilot
description: Advance Arbix Pro through safe, independently verifiable engineering milestones without asking the user to say “continue” between milestones. Never enable LIVE trading or perform operational financial actions.
---

# Arbix Safe Autopilot

## Purpose

When invoked to continue Arbix Pro, make steady progress through the repository's documented readiness work without pausing for user confirmation after every safe coding task. Work only on tasks that can be completed and verified in the repository or in an isolated, non-production test environment.

This skill is an agent instruction set, not a resident service. It cannot wake itself, run after the agent session ends, create model access, or supply missing exchange/sandbox access. Unattended recurring execution requires a separately configured agent runner. Such a runner must not receive production exchange credentials and must not be allowed to merge or deploy.

## Mandatory safety boundaries

- Keep every LIVE path fail-closed. Never remove or weaken a LIVE lock, enable real order submission, or change defaults to permit LIVE.
- Never submit, cancel, or test a real exchange order; never transfer funds or use withdrawal permissions.
- Never request, print, store, commit, or expose credentials, tokens, or private keys. Do not use production credentials. Use synthetic values and isolated test fixtures only.
- Do not connect to production databases, deploy to production, or perform irreversible external actions.
- Do not merge or close a pull request. Do not switch, rename, create, or push another branch. Do not push unless the user explicitly authorized that specific push; a general request to automate work is not push authorization.
- A passing test suite, build, or CI run is not evidence that LIVE trading is safe. Do not describe the project as production-ready while any readiness gate remains open.

## Operating procedure

1. **Preflight.** Read the current branch/status supplied by the environment, then inspect `git status`, the latest commits, `docs/live-trading-readiness.md`, and relevant tests. Stay on the current branch. Preserve any user changes; if the working tree has unrelated edits, avoid overwriting them and work around them or stop if unsafe.
2. **Choose the next safe milestone.** Use the phase/gate tables in `docs/live-trading-readiness.md` as the source of truth. Prioritize the earliest unblocked task that improves testability, read-only data quality, isolated persistence validation, or PAPER-mode safety. Do not invent evidence or mark external gates complete based on local mocks.
3. **Check for blockers.** If a task requires exchange credentials, an external sandbox, a production database, human risk approval, legal/compliance review, or an independent reviewer, record that dependency and move to another safe repository-only task. Stop only when no useful safe task remains or an explicit decision is required.
4. **Implement in small units.** Make one coherent, reviewable change at a time. Add or update regression tests, especially tests proving LIVE remains blocked and that no real network/order side effect occurs. Prefer read-only adapters, synthetic fixtures, and deterministic simulations.
5. **Verify.** Run targeted tests first, then `npm run test:safety`, `npm run lint`, `npm run typecheck`, and `git diff --check` as applicable. Run a production build when changes affect build/runtime behavior. If a check cannot run, state why; never claim it passed.
6. **Update evidence.** Update the readiness document only when repository evidence justifies a status change. List external work as OPEN until it is actually performed and independently verified. Keep a short, actionable blocker/next-task note so a later invocation can resume without asking the user to repeat the request.
7. **Continue automatically.** After a milestone passes its checks, select the next safe, unblocked milestone and continue in the same invocation. Do not ask the user to type “continue” between routine, reversible coding milestones. Stop at external approvals, missing access, safety ambiguity, failed validation that cannot be resolved safely, or the environment's execution limit.
8. **Handoff.** Summarize completed changes, exact checks/results, remaining blockers, and the next safe milestone. State clearly whether changes are local, committed, pushed, or part of an open PR. Never imply that background work will continue after the session unless an external runner has actually been configured and verified.

## Unattended runner requirements

If this skill is later invoked by a scheduled/continuous agent runner, the runner must:

- use a disposable worktree or isolated branch supplied for the task;
- have read-only repository access by default and no production, database, or exchange secrets;
- run the same tests and safety checks above;
- create a reviewable patch/PR for human review, never auto-merge or auto-deploy;
- stop after a bounded run and report its evidence and blockers;
- avoid repeatedly opening duplicate PRs or generating commits when no meaningful change exists.

Until such a runner is configured, this skill only guides an agent while an agent session is active; it does not provide autonomous background execution by itself.
