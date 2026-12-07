# Date poll, phase 5: availability grid, suggestions and two rounds implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adds the last parts of the spec:
- The **availability grid** voting style, with slot sizes of 30 minutes, 1 hour or day parts.
- **Guest suggestions** that a host approves.
- **Day first, then time**: two rounds, where the host picks the style again for round 2.

**Architecture:**
- All time-zone math lives in pure shared functions, `zonedToUtc` and `generateGridSlots`. The server sends the canonical slot list as ISO strings, so clients only format and never convert zones.
- Grid candidates become `CandidateTally[]`, so the phase 3 `pickWinner` and the auto-pick sweep work unchanged.
- Round 2 is a new `date_polls` row with `round = 2` and `parent_poll_id`.

**Tech Stack:** Same as phase 1. No new dependencies: grid painting uses pointer events on web and `PanResponder` on mobile.

**Spec:** `docs/superpowers/specs/2026-12-07-date-poll-design.md`
**Depends on:** phases 1–4.

## Global Constraints

- Everything in phase 1's Global Constraints applies.
- Day parts in the event's zone:
  - morning 09–12
  - afternoon 12–18
  - evening 18–22
  - night 22–02 (it belongs to the day it starts on)
- Grid limits:
  - The range is 1–14 days.
  - `dayStartHour` is 0–23 and `dayEndHour` is 1–24, with end > start. Both apply to `30m`/`1h` only.
  - `durationMinutes` is 30–720 and a multiple of the slot size. It is required for `30m`/`1h`.
- Locking a grid candidate sets `endsAt = startsAt + durationMinutes`. For a day part, `startsAt` is the part's start and `endsAt` is its end.
- Suggestions are list styles only. A user can have at most 3 pending suggestions per poll. Active plus pending options can't exceed 12. A suggestion from a host or co-host is approved right away.
- Two rounds: round 1 is a list style with whole-day options sent as `day: "YYYY-MM-DD"`. Locking round 1 never sets the event date. Round 2 inherits the decide settings, needs a new deadline when auto, and must be about the locked day.

## Review Focus

1. **A DST change inside the grid range** (for example `America/Sao_Paulo` in the past, or `Europe/Lisbon` on 2027-03-28). Local times that don't exist are skipped, local times that repeat appear once, and slots stay ordered (test in Task 1).
2. **Painting slots outside the grid, or from a different poll.** Returns 400 `invalid_slot` (test in Task 2).
3. **A grid candidate whose length runs past `dayEndHour`.** It is never offered. A 3h event in a 18–23 grid has its last candidate at 20:00 (test in Task 1).
4. **A guest suggests a time that already exists, or the list is already at 12.** Returns 409 `duplicate_option` / `options_full` (test in Task 3).
5. **The round 1 auto-pick locks a day while the host is offline.** The event stays `scheduling`, the host gets a "pick times" notification, and nobody can vote on round 1 again (test in Task 4).

---

### Task 1: Shared grid math and schemas

**Files:**
- Create: `packages/shared/src/zoned-time.ts`
- Modify: `packages/shared/src/date-poll.ts`
- Test: `packages/shared/tests/zoned-time.test.ts`, `packages/shared/tests/date-poll.test.ts`

**Interfaces:**
- Produces:
  - `zonedToUtc(local: { year: number; month: number; day: number; hour: number; minute: number }, timeZone: string): Date | null`. Returns null when the local time doesn't exist in that zone. Implement it by guessing the UTC time, reading the zone's offset back with `Intl.DateTimeFormat(..., { timeZone, hourCycle: "h23" }).formatToParts`, correcting once, and checking that the round-trip matches.
  - `GRID_SLOT_SIZES = ["30m", "1h", "day_part"] as const`.
  - `DAY_PARTS = [{ id: "morning", start: 9, end: 12 }, { id: "afternoon", start: 12, end: 18 }, { id: "evening", start: 18, end: 22 }, { id: "night", start: 22, end: 26 }] as const`.
  - `gridConfigSchema = z.object({ slotSize, rangeStart: /^\d{4}-\d{2}-\d{2}$/, rangeEnd, dayStartHour?, dayEndHour?, durationMinutes? })`, with the refines from Global Constraints.
  - `generateGridSlots(cfg: GridConfig, timeZone: string): Array<{ start: string; end: string; dayKey: string; part?: DayPartId }>`.
  - `gridCandidates(cfg: GridConfig, slots: ReturnType<typeof generateGridSlots>, availability: Array<{ userId: string; slots: string[] }>): CandidateTally[]`.
    - For `30m`/`1h`, there is one candidate per slot start, provided the consecutive slots covering `durationMinutes` all exist on the same `dayKey`. `yes` holds users free for every covered slot, and `no` holds the other respondents.
    - For `day_part`, there is one candidate per slot.
  - `createDatePollSchemaAt` widens:
    - `style` becomes all of `DATE_POLL_STYLES`.
    - `grid: gridConfigSchema.optional()` is required when `style === "grid"`, and then `options` must be empty.
    - `twoStep: z.boolean().default(false)`.
    - When `twoStep`, `style` must not be grid and every option is `{ day: "YYYY-MM-DD" }`.
    - Options become a union: `{ startsAt, endsAt?, allDay? } | { day }`.
  - `suggestDateOptionSchema = z.object({ startsAt: iso, endsAt: iso.nullable().optional() })`.
  - `submitAvailabilitySchema = z.object({ slots: z.array(z.string().datetime({ offset: true })).max(14 * 48) })`.
  - `startRoundTwoSchemaAt(now)`: the same as the create schema minus `twoStep`, with options required to fall on the parent day (checked on the server).
  - `lockDatePollSchema = z.union([z.object({ optionId: z.string() }), z.object({ startsAt: iso })])`.
  - `DatePollDto` adds:
    - `twoStep: boolean`
    - `parentDay: string | null`
    - `grid: { slotSize; durationMinutes: number | null; slots: Array<{ start: string; end: string; dayKey: string; part?: DayPartId }>; heat: Record<string, number>; mySlots: string[]; candidates: Array<{ startsAt: string; endsAt: string; counts: { yes: number; no: number }; voters: UserSummary[] }> } | null`. `candidates` holds the top 5 by rule.
    - `pendingSuggestions: DatePollOptionDto[]`. It is only filled for managers, and for the suggester's own suggestions.

- [ ] **Step 1: Write the failing tests:**
  - `zonedToUtc converts São Paulo 20:00 to 23:00Z`
  - `zonedToUtc returns null for a skipped local time` (Europe/Lisbon 2027-03-28 01:30)
  - `generateGridSlots makes 1h slots 18–23 over 2 days` (10 slots, ordered)
  - `generateGridSlots skips the missing hour on a DST change` (Lisbon range 2027-03-28, 00–04, `1h`, 3 slots)
  - `day parts make four slots per day and night ends at 02:00 next day`
  - `gridCandidates never runs past dayEndHour` (3h in 18–23 gives starts 18, 19 and 20 only)
  - `gridCandidates counts only users free for the whole length`
  - `two-step options must be days`
  - `grid style requires grid config and no options`
- [ ] **Step 2: Run `pnpm --filter @festita/shared test`.** Expected: FAIL.
- [ ] **Step 3: Implement the interfaces above.**
- [ ] **Step 4: Run `pnpm --filter @festita/shared test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(shared): availability grid math, two-step and suggestion schemas`.

---

### Task 2: API availability grid

**Files:**
- Modify: `apps/api/src/db/schema.ts`, `apps/api/src/db/client.ts`, `apps/api/src/scheduling/service.ts`, `apps/api/src/scheduling/routes.ts`
- Test: `apps/api/tests/date-poll-grid.test.ts`

**Interfaces:**
- Consumes: `generateGridSlots`, `gridCandidates`, `pickWinner`.
- Produces:
  - `DatePollService.submitAvailability(evt: EventRow, userId: string, slots: string[]): Promise<void>`. It replaces the caller's slots, upserts `date_poll_responses`, and returns 400 `invalid_slot` for any slot not in `generateGridSlots`.
  - `lock` accepts `{ startsAt }` for grid polls. The value must equal a candidate `startsAt`, or the call returns 400 `invalid_option`.
  - `sweepDue` auto-pick uses `gridCandidates` for grid polls.
  - Route: `PUT /api/v1/events/:slug/date-poll/availability`.

```sql
ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS grid_config JSONB;
CREATE TABLE IF NOT EXISTS date_poll_availability (
  poll_id TEXT NOT NULL REFERENCES date_polls(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot_start TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (poll_id, user_id, slot_start)
);
```

- [ ] **Step 1: Write the failing tests:**
  - `creates a grid poll and returns its slots`
  - `saves availability and builds the heatmap`: `heat[slot]` equals the number of free users.
  - `rejects a slot outside the grid`: returns 400 `invalid_slot`.
  - `locks a grid candidate and sets endsAt from the length`
  - `locks a day part with the part's start and end`
  - `auto-pick locks the best grid candidate at the deadline`
- [ ] **Step 2: Run `pnpm --filter @festita/api test -- date-poll-grid`.** Expected: FAIL.
- [ ] **Step 3: Implement the grid features above.**
- [ ] **Step 4: Run `pnpm --filter @festita/api test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(api): availability grid date polls`.

---

### Task 3: API suggestions

**Files:**
- Modify: `apps/api/src/scheduling/service.ts`, `apps/api/src/scheduling/routes.ts`, `apps/api/src/notifications/date-poll-recipients.ts`, `packages/shared/src/schemas.ts` (`NOTIFICATION_TYPES` adds `"date_poll_suggestion"`), `apps/api/src/notifications/copy.ts` ("{{name}} sugeriu uma data" / "{{name}} suggested a date")
- Test: `apps/api/tests/date-poll.test.ts` (new `describe("suggestions")`)

**Interfaces:**
- Produces:
  - `DatePollService.suggest(evt, userId, input: SuggestDateOptionInput): Promise<string>`. Returns the option id. Status is `pending`, or `active` when the caller is a manager. Emits `suggestion_added`.
  - `DatePollService.reviewSuggestion(evt, actorId, optionId, decision: "approve" | "reject"): Promise<void>`.
  - Routes:
    - `POST /api/v1/events/:slug/date-poll/suggestions`
    - `POST /api/v1/events/:slug/date-poll/suggestions/:optionId/approve`
    - `POST /api/v1/events/:slug/date-poll/suggestions/:optionId/reject`
  - Errors: `suggestions_not_supported` (400, grid), `duplicate_option` (409), `options_full` (409), `too_many_suggestions` (409, more than 3 pending), `date_poll_closed` (409).

- [ ] **Step 1: Write the failing tests:**
  - `a guest suggestion stays hidden until approved`: other guests don't see it, and the suggester sees it under `pendingSuggestions`.
  - `approving makes it votable and notifies nobody but the hosts`
  - `rejected suggestions disappear`
  - `a host suggestion is active immediately`
  - `refuses duplicates, a full list, a 4th pending suggestion, and grid polls`
- [ ] **Step 2: Run `pnpm --filter @festita/api test -- date-poll`.** Expected: FAIL.
- [ ] **Step 3: Implement suggestions.**
- [ ] **Step 4: Run `pnpm --filter @festita/api test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(api): guest date suggestions with host approval`.

---

### Task 4: API two rounds

**Files:**
- Modify: `apps/api/src/db/schema.ts`, `apps/api/src/db/client.ts`, `apps/api/src/scheduling/service.ts`, `apps/api/src/scheduling/routes.ts`, `apps/api/src/notifications/date-poll-recipients.ts`, `packages/shared/src/schemas.ts` (`NOTIFICATION_TYPES` adds `"date_poll_day_locked"`), `apps/api/src/notifications/copy.ts` ("Dia fechado. Agora escolha o horário." / "Day locked. Now pick the time.")
- Test: `apps/api/tests/date-poll.test.ts` (new `describe("day first, then time")`)

**Interfaces:**
- Produces:
  - Columns: `ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS two_step BOOLEAN NOT NULL DEFAULT FALSE` and `ADD COLUMN IF NOT EXISTS parent_poll_id TEXT REFERENCES date_polls(id) ON DELETE CASCADE`.
  - Round 1 `{ day }` options are stored as `starts_at = zonedToUtc(day 00:00, evt.timezone)`, with `all_day = true`.
  - When `lockOption` runs on a round-1 two-step poll, it sets the poll to `locked` without touching the event and emits `day_locked`. Hosts and co-hosts are notified.
  - `DatePollService.startRoundTwo(evt, actorId, input): Promise<string>`. Requires a locked round 1 with no round 2 yet (409 `round_two_exists`), and requires every option or grid slot to be on the locked day in the event zone (400 `outside_locked_day`). Emits `poll_opened` to round-1 respondents and invitees.
  - Route: `POST /api/v1/events/:slug/date-poll/round-two`.
  - `activePollFor` returns the highest round.

- [ ] **Step 1: Write the failing tests:**
  - `round 1 locks a day without dating the event`
  - `round 2 must stay on the locked day`
  - `locking round 2 dates the event`
  - `auto-picked round 1 notifies hosts to start round 2`
  - `round 1 refuses ballots after the day is locked`
- [ ] **Step 2: Run `pnpm --filter @festita/api test -- date-poll`.** Expected: FAIL.
- [ ] **Step 3: Implement the two rounds.**
- [ ] **Step 4: Run `pnpm --filter @festita/api test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(api): day-first, then-time date polls`.

---

### Task 5: API client, web UI and mobile UI

**Files:**
- Modify: `packages/api-client/src/client.ts`. Adds:
  - `submitAvailability(slug, slots)`
  - `suggestDateOption(slug, input)`
  - `reviewDateSuggestion(slug, optionId, decision)`
  - `startRoundTwo(slug, input)`
  - `lockDatePoll(slug, target: { optionId } | { startsAt })`. This replaces the phase 1 signature, so update its callers.
- Create (web): `apps/web/src/components/date-poll/AvailabilityGrid.tsx`, `GridComposer.tsx`, `SuggestDateDialog.tsx`, `SuggestionReviewList.tsx`, `RoundTwoComposer.tsx`
- Create (mobile): the same names under `apps/mobile/components/date-poll/`
- Modify (both apps): `DatePollComposer` (style picker with four choices, each with a one-line description), `DatePollPanel` (renders the grid style, the suggest button, the pending list for hosts, and the round 2 prompt for hosts after a day is locked), the i18n locales

- [ ] **Step 1: Build the web UI:**
  - **AvailabilityGrid:** a CSS grid with days as columns and slots as rows (day parts appear as four tall rows). Painting is pointer-down, then drag to toggle every cell crossed to the value of the first cell. It is also keyboard operable: arrows move, Space toggles, and each cell has `aria-pressed` and a label "{day} {time}". It switches between "My availability" and "Everyone" (the hibiscus heatmap with 5 opacity steps and a legend). Candidates are shown as date stubs below, and hosts lock from there.
  - **Two-step:** round 1 stubs show only the weekday and day number. After the lock, hosts see "Now pick the time for {{day}}" with `RoundTwoComposer`, a list or one-day grid with the style chosen again.
- [ ] **Step 2: Build the mobile UI.** The grid uses `PanResponder`, cells of at least 44pt, and a horizontal scroll by day, with painting turned off while scrolling (a long press starts painting). Every cell has `accessibilityRole="checkbox"`.
- [ ] **Step 3: Run `pnpm typecheck && pnpm test`.** Expected: PASS.
- [ ] **Step 4: Check by hand on web (375px and 1280px) and in Expo Go:**
  - A grid poll with 1h slots, painted by two users, then locked from a candidate.
  - A day-part poll.
  - A guest suggestion that the host approves.
  - A two-step poll through both rounds.
- [ ] **Step 5: Commit** with `feat(apps): availability grid, suggestions and two-round date polls`.
