# Date poll, phase 2: existing events and "See everyone" implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hosts can start a date poll on an event that already has a date. The old date stays live until a new one is locked, and a changed date asks every `going`/`maybe` guest to reconfirm. Everyone can open a "See everyone" matrix of who answered what.

**Architecture:**
- Extends phase 1's `DatePollService` with `startOnExistingEvent` and `cancel`, and makes `lock` aware of dated events.
- Adds a new RSVP status `unconfirmed`.
- The matrix is derived on the client from `DatePollDto` with a shared pure helper.

**Tech Stack:** Same as phase 1.

**Spec:** `docs/superpowers/specs/2026-12-07-date-poll-design.md`
**Depends on:** `2026-12-07-date-poll-1-foundation.md` (all tasks merged).

## Global Constraints

- Everything in phase 1's Global Constraints applies.
- The old date stays live, listed and in calendars while a poll runs on a dated event. The event's `status` and `startsAt` do not change until lock.
- Events with paid tickets sold can't start a date poll. "Sold" means any `ticket_orders.status = 'paid'` row for the event (same query as `apps/api/src/services/ticketing.ts:283-286`).
- Decision recorded here: an `unconfirmed` RSVP **keeps its seat** for capacity counts, so nobody loses their place because the host moved the date. It doesn't count as attending in calendar feeds or `goingCount`.

## Review Focus

1. **Locking the same date the event already has.** RSVPs must stay untouched and no reconfirm prompt is shown (test in Task 2).
2. **A full event where `going` guests become `unconfirmed`.** Waitlisted guests must not be promoted into those seats (test in Task 2).
3. **Starting a poll on a cancelled or already-started event.** Returns 409 `event_not_pollable` (test in Task 2).
4. **Cancelling the poll on a `scheduling` event.** That would leave a dateless event with no way to get a date. Returns 409 `date_poll_required` (test in Task 2).
5. **Confirming as `going` from `unconfirmed`.** Must reuse the held seat and not join the waitlist, even when the event is full (test in Task 2).

---

### Task 1: Shared contracts: `unconfirmed` RSVP and voter matrix

**Files:**
- Modify: `packages/shared/src/schemas.ts` (`RSVP_STATUSES` :35)
- Modify: `packages/shared/src/date-poll.ts`
- Test: `packages/shared/tests/date-poll.test.ts`

**Interfaces:**
- Produces:
  - `RSVP_STATUSES = ["going", "maybe", "cant_go", "waitlisted", "unconfirmed"] as const`. The public RSVP request schema keeps rejecting `unconfirmed`, because only the server sets it.
  - `startDatePollSchemaAt(now: Date)`, an alias of `createDatePollSchemaAt` for the existing-event route. Same shape.
  - `toVoterMatrix(poll: DatePollDto): { people: UserSummary[]; cells: Record<string, Record<string, DatePollAnswer | null>> }`. People are sorted by display name, and `cells[userId][optionId]` holds their answer.

- [ ] **Step 1: Write the failing tests:**
  - `toVoterMatrix lists each voter once across options`
  - `toVoterMatrix leaves a cell null for an option the voter didn't answer`
  - `toVoterMatrix returns no people when voters are hidden (totals only)`
  - `the RSVP request schema rejects unconfirmed`
- [ ] **Step 2: Run `pnpm --filter @festita/shared test`.** Expected: FAIL on the 4 tests.
- [ ] **Step 3: Implement the contracts above.**
- [ ] **Step 4: Run `pnpm --filter @festita/shared test`.** Expected: PASS. Then run `pnpm typecheck` and fix every exhaustive `RsvpStatus` switch in `apps/*`, rendering `unconfirmed` with the new i18n key `attendance.unconfirmed` (pt-BR "Precisa confirmar", en "Needs to confirm").
- [ ] **Step 5: Commit** with `feat(shared): unconfirmed RSVPs and voter matrix`.

---

### Task 2: API: polls on dated events, cancel, and reconfirmation on lock

**Files:**
- Modify: `apps/api/src/scheduling/service.ts`, `apps/api/src/scheduling/routes.ts`
- Modify: `apps/api/src/services/events.ts`: `goingCount` keeps counting `going` only, and seat counting (capacity checks and `reconcileWaitlist` :1191) counts `going + unconfirmed`.
- Modify: `apps/api/src/app.ts`: RSVP handler (:1000-1100). Changing from `unconfirmed` to `going` keeps the seat without a capacity check.
- Test: `apps/api/tests/date-poll.test.ts` (new `describe("date polls on events that already have a date")`)

**Interfaces:**
- Consumes: phase 1 `DatePollService`, `DatePollError`, `startDatePollSchemaAt`.
- Produces:
  - `DatePollService.startOnExistingEvent(evt: EventRow, input: CreateDatePollInput, actorId: string): Promise<string>`. Throws `DatePollError` with `date_poll_exists` (409), `tickets_sold` (409) or `event_not_pollable` (409, when cancelled, scheduling, or `startsAt <= now`).
  - `DatePollService.cancel(evt: EventRow, actorId: string): Promise<void>`. Sets status `cancelled`. Throws `date_poll_required` (409) when the event is `scheduling`.
  - `lock(...)` on a dated event: when the new `startsAt` differs from the old one, every `going` and `maybe` RSVP becomes `unconfirmed` in the same transaction. Emits `date_locked` with `changed: boolean`.
  - Routes, all manager only and returning `{ datePoll }`, except DELETE, which returns 204:
    - `POST /api/v1/events/:slug/date-poll`
    - `DELETE /api/v1/events/:slug/date-poll`
  - `DatePollDomainEvent` adds `changed?: boolean` on `date_locked`.

- [ ] **Step 1: Write the failing tests:**
  - `starts a poll on a dated event and keeps it listed`: after POST, discovery still lists the slug and the detail has `startsAt` unchanged and `datePoll.status: "open"`.
  - `refuses a second active poll`: returns 409 `date_poll_exists`.
  - `refuses when paid tickets are sold`: create a paid event, buy one ticket and settle (helpers from `paid-events.test.ts`), then POST returns 409 `tickets_sold`.
  - `refuses cancelled or started events`: returns 409 `event_not_pollable`.
  - `locking a different date asks going and maybe guests to reconfirm`: two `going` and one `maybe` all become `unconfirmed`, and `cant_go` stays.
  - `locking the same date leaves RSVPs untouched`.
  - `unconfirmed guests keep their seats`: capacity 2, two `going` and one `waitlisted`. After the lock, the waitlisted guest is still `waitlisted`. Then one unconfirmed guest RSVPs `going` and gets `going`, not `waitlisted`.
  - `cancelling a poll on a scheduling event is refused`: returns 409 `date_poll_required`.
  - `cancelling a poll on a dated event hides it`: the detail has `datePoll: null`.
- [ ] **Step 2: Run `pnpm --filter @festita/api test -- date-poll`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement the service methods, routes and seat counting above.**
- [ ] **Step 4: Run `pnpm --filter @festita/api test`.** Expected: all PASS, including `paid-events.test.ts` and `api.test.ts` capacity tests.
- [ ] **Step 5: Commit** with `feat(api): date polls on existing events with reconfirmation`.

---

### Task 3: API client

**Files:**
- Modify: `packages/api-client/src/client.ts`

**Interfaces:**
- Produces: `startDatePoll(slug: string, input: CreateDatePollInput): Promise<{ datePoll: DatePollDto }>` and `cancelDatePoll(slug: string): Promise<void>`.

- [ ] **Step 1: Add both methods.**
- [ ] **Step 2: Run `pnpm --filter @festita/api-client typecheck`.** Expected: PASS.
- [ ] **Step 3: Commit** with `feat(api-client): start and cancel date polls`.

---

### Task 4: Web: "Ask your guests", "See everyone", reconfirm banner

**Files:**
- Create: `apps/web/src/components/date-poll/AskGuestsDialog.tsx` (wraps phase 1's `DatePollComposer`), `apps/web/src/components/date-poll/VoterMatrixDialog.tsx`
- Modify: `apps/web/src/routes/e.$slug_.manage.tsx` (date section: the *Ask your guests* entry, and *Cancel poll* while open), `apps/web/src/routes/e.$slug.tsx` (host entry, and a "This date may change" note while a poll runs on a dated event), `apps/web/src/components/date-poll/DatePollPanel.tsx` ("See everyone" button), `apps/web/src/components/date-poll/DateConfirmBanner.tsx` (also shown when `myRsvp.status === "unconfirmed"`)
- Modify: `packages/i18n/src/locales/pt-BR.ts`, `en.ts`

**Interfaces:**
- Consumes: `toVoterMatrix`, `startDatePoll`, `cancelDatePoll`.

- [ ] **Step 1: Build the components.**
  - The matrix is a `<table>` with a sticky first column. Column headers are compact stubs (weekday and day number). Cells show the glyph and color together (✓ hibiscus, ~ marigold, ✕ graphite at 40%) plus a visually hidden answer label.
  - When totals are hidden, the dialog shows counts only, with "The host is showing totals only" ("O anfitrião está mostrando só os totais").
  - The dialog sits inside a `<dialog>` from `components/ui/dialog.tsx`. On screens under 640px it is a full-height sheet that scrolls horizontally.
- [ ] **Step 2: Run `pnpm --filter @festita/web typecheck && pnpm --filter @festita/web test`.** Expected: PASS.
- [ ] **Step 3: Check by hand with the `run` skill:**
  - Start a poll from the manage page on a dated event that has RSVPs.
  - Vote as two users and open "See everyone".
  - Lock a different date, and confirm the guest sees the reconfirm banner and the RSVP chip reads "Needs to confirm".
- [ ] **Step 4: Commit** with `feat(web): date polls on existing events and the voter matrix`.

---

### Task 5: Mobile: same

**Files:**
- Create: `apps/mobile/components/date-poll/AskGuestsSheet.tsx`, `apps/mobile/components/date-poll/VoterMatrixSheet.tsx`
- Modify: `apps/mobile/app/manage/*` (date section), `apps/mobile/app/event/[slug].tsx`, `apps/mobile/components/date-poll/DatePollPanel.tsx`, `apps/mobile/components/date-poll/DateConfirmBanner.tsx`

- [ ] **Step 1: Build the components.** The matrix is a horizontal `ScrollView` with a fixed name column. Each cell needs `accessibilityLabel` set to "{name}: {answer}".
- [ ] **Step 2: Run `pnpm --filter @festita/mobile typecheck && pnpm --filter @festita/mobile test`.** Expected: PASS.
- [ ] **Step 3: Repeat Task 4's manual check in Expo Go,** after restarting the acoplar mobile service with the Metro cache cleared.
- [ ] **Step 4: Commit** with `feat(mobile): date polls on existing events and the voter matrix`.
