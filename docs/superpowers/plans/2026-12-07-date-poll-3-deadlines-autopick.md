# Date poll, phase 3: deadlines and auto-pick implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- The host chooses between *Host picks* and *Auto-pick*. Auto-pick uses a *Most people* or *Fewest "no"* rule, with optional *Key people must be in* and *Minimum turnout* add-ons.
- A background sweep closes voting at the deadline and locks the winner.
- When no option qualifies, the host is handed the decision.

**Architecture:**
- A pure `pickWinner` in `packages/shared` is used by the server sweep and by both apps to show a live "If voting ended now" projection.
- `DatePollService.sweepDue()` runs every 30 seconds from `apps/api/src/index.ts`, next to the ticket sweep.
- The sweep claims each poll with a conditional `UPDATE ... WHERE status = 'open'`, so a poll is never processed twice.

**Tech Stack:** Same as phase 1.

**Spec:** `docs/superpowers/specs/2026-12-07-date-poll-design.md`
**Depends on:** phases 1 and 2.

## Global Constraints

- Everything in phase 1's Global Constraints applies.
- Score: Yes = 1, If needed = 0.5, checkbox = 1. Any remaining tie goes to the earliest start.
- *Key people*: up to 10 users. An option qualifies only if every key person answered `yes` or `maybe`. A key person who never voted blocks every option.
- *Minimum turnout*: an integer from 1 to 1000. It counts the `yes + maybe` people on the option.
- Auto-pick requires `deadlineAt`. A deadline always closes voting, in both modes.
- No winner means status `closed` and `outcome: "no_winner"`, with the leader (ranked by the rule, ignoring the add-ons) pre-selected for the host.

## Review Focus

1. **The API is down across the deadline.** The first sweep after restart must still close and auto-pick exactly once (test in Task 2: run `sweepDue` twice in a row).
2. **A host moves the deadline into the past, or switches to auto with no deadline.** Returns 400 `deadline_required` / `deadline_past` (test in Task 2).
3. **A key person is removed from the event, or deletes their account, while key.** Their id must drop out of `requiredUserIds` and not block forever. `toDto` filters out missing users, and so does `pickWinner`'s input (test in Task 2).
4. **Auto-pick with zero voters.** No lock happens, and the outcome is `no_winner` with reason `no_votes` (test in Task 1).
5. **A ballot that arrives in the same second the sweep runs.** It must be refused once the poll is no longer `open`. `submitBallot` re-checks status inside its transaction (test in Task 2: sweep, then a ballot returns 409).

---

### Task 1: Shared: `pickWinner` and auto-pick settings

**Files:**
- Modify: `packages/shared/src/date-poll.ts`, `packages/shared/src/event-form.ts`
- Test: `packages/shared/tests/date-poll.test.ts`, `packages/shared/tests/event-form.test.ts`

**Interfaces:**
- Consumes: `CandidateTally`, `rankTallies`, `DatePollRule` (phase 1).
- Produces:
  - `DATE_POLL_DECIDE_MODES = ["host", "auto"] as const`, `DatePollDecideMode`.
  - `DATE_POLL_NO_WINNER_REASONS = ["no_votes", "min_turnout", "required_people"] as const`.
  - `pickWinner(tallies: CandidateTally[], rule: DatePollRule, constraints: { requiredUserIds: string[]; minTurnout: number | null }): { winnerId: string | null; leaderId: string | null; reason: DatePollNoWinnerReason | null }`. When the required-people filter and the turnout filter both empty the list, `reason` reports the first one that emptied it: required people, then turnout.
  - `createDatePollSchemaAt` adds `decideMode` (default `"host"`), `rule` (default `"most_people"`), `requiredUserIds` (max 10, default `[]`) and `minTurnout` (int 1–1000, nullable, default null). Its refine rejects `decideMode: "auto"` without `deadlineAt`.
  - `updateDatePollSettingsSchema` adds the same four, all optional.
  - `DatePollDto` adds `decideMode`, `rule`, `requiredUsers: UserSummary[]`, `minTurnout: number | null`, `projectedWinnerOptionId: string | null`, `outcome: "locked" | "no_winner" | null` and `noWinnerReason: DatePollNoWinnerReason | null`.
  - The event form's `datePoll` adds `decideMode`, `rule`, `requiredUserIds: string[]` and `minTurnout: string` (text input). `EventFormMessages` adds `pollDeadlineRequiredForAuto` and `pollMinTurnoutInvalid`.

- [ ] **Step 1: Write the failing tests:**
  - `pickWinner returns the top-ranked option when constraints pass`
  - `pickWinner skips options a key person can't attend`: the best option has key person `k` as `no`, so the second option wins.
  - `pickWinner blocks everything when a key person never voted`: returns `{ winnerId: null, reason: "required_people", leaderId: <top by rule> }`.
  - `pickWinner enforces minimum turnout counting maybe`: minTurnout 3 with 2 yes and 1 maybe qualifies.
  - `pickWinner reports no_votes with no voters`
  - `auto mode needs a deadline` (schema)
  - Event-form tests: `auto mode without deadline shows pollDeadlineRequiredForAuto` and `minTurnout must be a whole number 1–1000`.
- [ ] **Step 2: Run `pnpm --filter @festita/shared test`.** Expected: FAIL on the new tests.
- [ ] **Step 3: Implement the interfaces above.**
- [ ] **Step 4: Run `pnpm --filter @festita/shared test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(shared): auto-pick rules and winner selection`.

---

### Task 2: API: settings columns, deadline sweep, auto-lock

**Files:**
- Modify: `apps/api/src/db/schema.ts`, `apps/api/src/db/client.ts`
- Modify: `apps/api/src/scheduling/service.ts`
- Modify: `apps/api/src/index.ts` (call `app.services.datePolls.sweepDue()` inside the existing 30-second `ticketSweep` interval at :37, with its own `.catch` logging `[festita-api] date poll sweep failed`)
- Test: `apps/api/tests/date-poll.test.ts` (new `describe("deadlines and auto-pick")`)

**Interfaces:**
- Consumes: `pickWinner`, `buildTallies` (shared).
- Produces:
  - `DatePollService.sweepDue(): Promise<{ closed: number; locked: number; noWinner: number }>`.
  - The internal lock is split out as `lockOption(evt: EventRow, poll: DatePollRow, optionId: string, actorId: string | null): Promise<void>`. The public `lock` checks the manager and delegates to it.
  - `DatePollDomainEvent.type` adds `"voting_closed"` (host mode at the deadline) and `"no_winner"`.

```sql
ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS decide_mode TEXT NOT NULL DEFAULT 'host';
ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS rule TEXT NOT NULL DEFAULT 'most_people';
ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS required_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS min_turnout INTEGER;
ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS outcome TEXT;
ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS no_winner_reason TEXT;
ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_date_polls_open_deadline ON date_polls(status, deadline_at);
```

- [ ] **Step 1: Write the failing tests.** They use the mutable `now` clock from phase 1 and call `app.services.datePolls.sweepDue()` directly.
  - `host mode: the sweep closes voting and does not lock`: status `closed`, the event is still `scheduling`, and `voting_closed` was emitted (capture it with an `onDomainEvent` spy passed through a new `AppConfig.onDatePollEvent?` hook).
  - `auto mode locks the winner at the deadline`: the event is `published` with `startsAt` set to the winner, and `outcome: "locked"`.
  - `auto mode hands over when no option qualifies`: minTurnout 5 with 2 voters gives status `closed`, `outcome: "no_winner"`, `noWinnerReason: "min_turnout"`, and `leaderOptionId` set.
  - `the host can still lock after no_winner`: returns 200.
  - `running the sweep twice processes each poll once`: the second call returns `{ closed: 0, locked: 0, noWinner: 0 }`.
  - `a ballot after the sweep is refused`: returns 409 `date_poll_closed`.
  - `switching to auto needs a deadline`: PATCH `{ decideMode: "auto" }` with no deadline returns 400 `deadline_required`. A past `deadlineAt` returns 400 `deadline_past`.
  - `required users that no longer exist are ignored`: delete the key user's account row. The DTO's `requiredUsers` is empty and auto-pick locks.
  - `projectedWinnerOptionId follows the rule live`: after ballots it matches `pickWinner`.
- [ ] **Step 2: Run `pnpm --filter @festita/api test -- date-poll`.** Expected: FAIL.
- [ ] **Step 3: Implement the columns, the `sweepDue` claim (`UPDATE date_polls SET status='closed', closed_at=now WHERE id=$1 AND status='open' RETURNING *` per due row), auto-lock through `lockOption(..., null)`, settings validation and DTO fields.**
- [ ] **Step 4: Run `pnpm --filter @festita/api test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(api): date poll deadlines and auto-pick sweep`.

---

### Task 3: Web: decide settings, projection and no-winner handoff

**Files:**
- Create: `apps/web/src/components/date-poll/DecideSettings.tsx` (used in `DatePollComposer` and in a host "Poll settings" dialog), `apps/web/src/components/date-poll/KeyPeoplePicker.tsx` (chooses from co-hosts, invitees and the host's friends, which the create form already loads for invites)
- Modify: `DatePollComposer.tsx`, `DatePollPanel.tsx`, `DateStub.tsx`, the i18n locales

- [ ] **Step 1: Build the UI.**
  - *How the date gets decided* is a two-option segmented control (pt-BR "Eu escolho" / "Escolha automática"; en "I'll pick" / "Pick automatically").
  - Auto reveals the rule radio with one-line explanations, *Key people* chips, a *Minimum turnout* number input, and a required deadline.
  - The panel header reads "Voting closes {{relative}}" with an absolute date in the event zone in `title`.
  - In auto mode, a projected-winner line reads "If voting ended now: {{date}}" ("Se a votação acabasse agora: {{date}}"). When `pickWinner` returns null, it reads "No date meets the rule yet" ("Nenhuma data bate a regra ainda").
  - Key people show a small marigold ring on their avatar in the stub's face strip.
  - The host sees a no-winner banner with the spec's copy, and its *Lock this date* button pre-selects `leaderOptionId`.
- [ ] **Step 2: Run `pnpm --filter @festita/web typecheck && pnpm --filter @festita/web test`.** Expected: PASS.
- [ ] **Step 3: Check by hand.** Create an auto poll with a deadline 2 minutes out and a minimum turnout of 3, vote with 2 users, wait for the sweep, and confirm the host sees the no-winner banner and can lock.
- [ ] **Step 4: Commit** with `feat(web): auto-pick settings, live projection and no-winner handoff`.

---

### Task 4: Mobile: same

**Files:**
- Create: `apps/mobile/components/date-poll/DecideSettings.tsx`, `apps/mobile/components/date-poll/KeyPeoplePicker.tsx`
- Modify: `apps/mobile/components/date-poll/DatePollComposer.tsx`, `DatePollPanel.tsx`, `DateStub.tsx`

- [ ] **Step 1: Build the same UI with RN primitives.**
- [ ] **Step 2: Run `pnpm --filter @festita/mobile typecheck && pnpm --filter @festita/mobile test`.** Expected: PASS.
- [ ] **Step 3: Repeat Task 3's manual check in Expo Go.**
- [ ] **Step 4: Commit** with `feat(mobile): auto-pick settings, live projection and no-winner handoff`.
