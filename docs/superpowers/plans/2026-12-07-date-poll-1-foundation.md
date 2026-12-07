# Date poll, phase 1: foundation implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A host can create an event whose date is decided by a poll. Signed-in guests vote with *Yes / If needed / No* or checkboxes, and the host locks the winning option, which becomes the event's date. This works on web and mobile.

**Architecture:**
- A pure domain module in `packages/shared` (constants, Zod schemas, DTOs, tallying) is shared by the API and both apps.
- The API gets a `scheduling/` module (service and routes) modelled on `payments/`, with new `date_poll_*` tables. `events.starts_at` becomes nullable and a new event status `scheduling` is added.
- The UI is a date-stub component set on web and mobile.

**Tech Stack:** TypeScript, Zod 3, Drizzle on Postgres/PGlite, Hono, Vitest, React (TanStack Start/Router, Tailwind v4) on web, React Native/Expo on mobile, i18next.

**Spec:** `docs/superpowers/specs/2026-12-07-date-poll-design.md`

## Global Constraints

- pt-BR is the default locale. Every new string goes in both `packages/i18n/src/locales/pt-BR.ts` and `en.ts`, using the spec's copy table verbatim.
- Invariant: `events.status = 'scheduling'` ⇔ `events.starts_at IS NULL`.
- 2–12 options per list poll. Options must be in the future and have distinct start times.
- Only signed-in users vote. Only the host and co-hosts create, edit, lock or cancel a date poll.
- A `scheduling` event is never paid and never appears in discovery, search, recommendations, the sitemap, calendar feeds or IndexNow.
- Show every date in the event's `timezone` (`Intl.DateTimeFormat` with `timeZone`). Add a local-time hint when the device zone is different.
- Use the existing tokens and Plus Jakarta Sans only. No new fonts or colors outside `@festita/design-tokens`.
- Schema changes use idempotent `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ... IF EXISTS` statements appended to `SCHEMA_STATEMENTS` in `apps/api/src/db/client.ts`, mirrored in `apps/api/src/db/schema.ts`.
- Mobile runs in Expo Go: add no native modules in this phase.

## Review Focus

1. **Deadline set after the earliest option.** People would vote on a date that has already passed. The create schema rejects `deadlineAt >= earliest option startsAt` (test in Task 1).
2. **Editing the date of a `scheduling` event from the manage page.** This would break the invariant. `PATCH /events/:slug` with `startsAt` returns 409 `date_poll_open` (test in Task 4).
3. **Voting after the deadline passed but before anyone loaded the page.** Close is lazy: the ballot returns 409 `date_poll_closed` once `now >= deadlineAt` (test in Task 3).
4. **A ballot naming an option from another poll, or a pending or rejected option.** The ballot returns 400 `invalid_option` (test in Task 3).
5. **A `scheduling` event reaching per-event ICS, the "My schedule" sort or recommendations.** These would crash on a null `startsAt`. ICS returns 409 and the schedule lists it in `upcoming` first (test in Task 4).

---

### Task 1: Shared date-poll domain module

**Files:**
- Create: `packages/shared/src/date-poll.ts`
- Modify: `packages/shared/src/index.ts` (re-export)
- Test: `packages/shared/tests/date-poll.test.ts`

**Interfaces:**
- Produces (all exported from `@festita/shared`):
  - `DATE_POLL_STYLES = ["yes_maybe_no", "checkbox", "grid"] as const`, `DatePollStyle`. The list-style subset is `LIST_DATE_POLL_STYLES = ["yes_maybe_no", "checkbox"] as const`, `ListDatePollStyle`.
  - `DATE_POLL_ANSWERS = ["yes", "maybe", "no"] as const`, `DatePollAnswer`.
  - `DATE_POLL_STATUSES = ["open", "closed", "locked", "cancelled"] as const`, `DatePollStatus`.
  - `DATE_POLL_RULES = ["most_people", "fewest_no"] as const`, `DatePollRule`.
  - `DATE_POLL_RESULTS_VISIBILITY = ["names", "totals"] as const`, `DatePollResultsVisibility`.
  - `DATE_POLL_OPTION_STATUSES = ["active", "pending", "rejected"] as const`, `DatePollOptionStatus`.
  - `DATE_POLL_LIMITS = { minOptions: 2, maxOptions: 12 } as const`.
  - `datePollOptionInputSchema`: `{ startsAt: iso-with-offset, endsAt?: iso | null, allDay: boolean (default false) }`.
  - `createDatePollSchemaAt(now: Date)`: a factory, because "in the future" depends on the clock. It returns `z.object({ style: z.enum(LIST_DATE_POLL_STYLES), options: datePollOptionInputSchema[] (min 2, max 12), deadlineAt: iso | null (default null), resultsVisibility (default "names") })` with a `superRefine` that rejects past options, duplicate `startsAt`, and `deadlineAt <= now` or `deadlineAt >= earliest option`. Also export `CreateDatePollInput = z.infer<ReturnType<typeof createDatePollSchemaAt>>`.
  - `submitDatePollBallotSchema`: `{ answers: Array<{ optionId: string; answer: DatePollAnswer }> }` (max 12).
  - `updateDatePollSettingsSchema`: `{ resultsVisibility?, deadlineAt?: iso | null }`, `UpdateDatePollSettingsInput`.
  - `lockDatePollSchema`: `{ optionId: string }`.
  - `CandidateTally { id: string; startsAt: string; yes: string[]; maybe: string[]; no: string[] }` (user ids).
  - `buildTallies(style: ListDatePollStyle, options: Array<{ id: string; startsAt: string }>, ballots: Array<{ userId: string; answers: Record<string, DatePollAnswer> }>): CandidateTally[]`.
  - `tallyScore(t: CandidateTally): number`.
  - `rankTallies(tallies: CandidateTally[], rule: DatePollRule): CandidateTally[]`.
  - `leadingOptionId(tallies: CandidateTally[], rule: DatePollRule): string | null`.
  - DTOs: `DatePollOptionDto`, `DatePollDto` (fields below).

```ts
export interface DatePollOptionDto {
  id: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  status: DatePollOptionStatus;
  suggestedBy: UserSummary | null;
  counts: { yes: number; maybe: number; no: number; score: number };
  /** Empty when the poll shows totals only and the viewer can't manage it. */
  voters: { yes: UserSummary[]; maybe: UserSummary[]; no: UserSummary[] };
  myAnswer: DatePollAnswer | null;
}
export interface DatePollDto {
  id: string;
  round: 1 | 2;
  style: DatePollStyle;
  status: DatePollStatus;
  deadlineAt: string | null;
  resultsVisibility: DatePollResultsVisibility;
  options: DatePollOptionDto[];
  respondentCount: number;
  hasResponded: boolean;
  leaderOptionId: string | null;
  lockedOptionId: string | null;
  canManage: boolean;
  createdAt: string;
}
```

- [ ] **Step 1: Write the failing tests**

```ts
describe("buildTallies", () => {
  const opts = [{ id: "a", startsAt: "2027-01-09T23:00:00.000Z" }, { id: "b", startsAt: "2027-01-08T23:00:00.000Z" }];
  it("counts a missing checkbox as no for someone who submitted", () => {
    const [a, b] = buildTallies("checkbox", opts, [{ userId: "u1", answers: { a: "yes" } }]);
    expect(a).toMatchObject({ yes: ["u1"], no: [] });
    expect(b).toMatchObject({ yes: [], no: ["u1"] });
  });
  it("keeps yes/maybe/no for yes_maybe_no", () => {
    const [a] = buildTallies("yes_maybe_no", opts, [
      { userId: "u1", answers: { a: "yes", b: "no" } },
      { userId: "u2", answers: { a: "maybe", b: "yes" } },
    ]);
    expect(a).toMatchObject({ yes: ["u1"], maybe: ["u2"], no: [] });
    expect(tallyScore(a!)).toBe(1.5);
  });
});
describe("rankTallies", () => {
  it("most_people breaks score ties by earliest start", () => {
    const t = [
      { id: "late", startsAt: "2027-01-10T00:00:00Z", yes: ["u1"], maybe: [], no: [] },
      { id: "early", startsAt: "2027-01-09T00:00:00Z", yes: ["u2"], maybe: [], no: [] },
    ];
    expect(rankTallies(t, "most_people").map((x) => x.id)).toEqual(["early", "late"]);
  });
  it("fewest_no prefers fewer no, then higher score", () => {
    const t = [
      { id: "x", startsAt: "2027-01-09T00:00:00Z", yes: ["u1", "u2"], maybe: [], no: ["u3"] },
      { id: "y", startsAt: "2027-01-10T00:00:00Z", yes: ["u1"], maybe: ["u2"], no: [] },
    ];
    expect(rankTallies(t, "fewest_no")[0]!.id).toBe("y");
  });
  it("has no leader when nobody voted", () => {
    expect(leadingOptionId([{ id: "a", startsAt: "2027-01-09T00:00:00Z", yes: [], maybe: [], no: [] }], "most_people")).toBeNull();
  });
});
describe("createDatePollSchemaAt", () => {
  const now = new Date("2027-01-01T00:00:00Z");
  const base = { style: "yes_maybe_no", options: [{ startsAt: "2027-01-09T23:00:00Z" }, { startsAt: "2027-01-10T23:00:00Z" }] };
  it("rejects fewer than 2 and more than 12 options", () => {
    expect(createDatePollSchemaAt(now).safeParse({ ...base, options: base.options.slice(0, 1) }).success).toBe(false);
    const many = Array.from({ length: 13 }, (_, i) => ({ startsAt: `2027-02-${String(i + 1).padStart(2, "0")}T20:00:00Z` }));
    expect(createDatePollSchemaAt(now).safeParse({ ...base, options: many }).success).toBe(false);
  });
  it("rejects past options and duplicate starts", () => {
    expect(createDatePollSchemaAt(now).safeParse({ ...base, options: [{ startsAt: "2026-12-31T00:00:00Z" }, base.options[0]] }).success).toBe(false);
    expect(createDatePollSchemaAt(now).safeParse({ ...base, options: [base.options[0], base.options[0]] }).success).toBe(false);
  });
  it("rejects a deadline at or after the earliest option", () => {
    expect(createDatePollSchemaAt(now).safeParse({ ...base, deadlineAt: "2027-01-09T23:00:00Z" }).success).toBe(false);
    expect(createDatePollSchemaAt(now).safeParse({ ...base, deadlineAt: "2027-01-05T12:00:00Z" }).success).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @festita/shared test -- date-poll`
Expected: FAIL, module `../src/date-poll` not found.

- [ ] **Step 3: Implement `packages/shared/src/date-poll.ts` to the interfaces above and re-export it from `index.ts`**

Ranking:
- `most_people` sorts by score descending, then by `startsAt` ascending.
- `fewest_no` sorts by `no.length` ascending, then by score descending, then by `startsAt` ascending.
- `leadingOptionId` returns the first ranked id only when at least one tally has `yes.length + maybe.length > 0`.

Schema error messages are plain English. The UI validates with its own localized form schema (Task 2).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @festita/shared test -- date-poll`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/date-poll.ts packages/shared/src/index.ts packages/shared/tests/date-poll.test.ts
git commit -m "feat(shared): date poll domain, schemas and tallying"
```

---

### Task 2: Shared event contracts for dateless events

**Files:**
- Modify: `packages/shared/src/schemas.ts` (`EVENT_STATUSES` :32, `createEventSchema` :292, `updateEventSchema` :327, `EventCardDto.startsAt` :515, `EventDetailDto` near :691, `EventRealtimePacket` :709)
- Modify: `packages/shared/src/event-form.ts`
- Test: `packages/shared/tests/event-form.test.ts`, `packages/shared/tests/shared.test.ts`

**Interfaces:**
- Consumes: `createDatePollSchemaAt`, `CreateDatePollInput`, `DatePollDto`, `ListDatePollStyle` (Task 1).
- Produces:
  - `EVENT_STATUSES = ["published", "cancelled", "scheduling"] as const`. `updateEventSchema.status` stays `z.enum(["published", "cancelled"])`, because hosts can't set `scheduling` by hand.
  - `createEventSchema` gains `datePoll: z.unknown().nullable().optional()`, validated by the API with `createDatePollSchemaAt(now)`. `startsAt` becomes `.optional()`. A `superRefine` requires exactly one of `startsAt` / `datePoll` and rejects `ticketing` together with `datePoll`.
  - `EventCardDto.startsAt: string | null`.
  - `EventDetailDto.datePoll: DatePollDto | null`.
  - `EventRealtimePacket["type"]` gains `"date_poll_updated"`.
  - Event form: `EventFormValues` gains `dateMode: "fixed" | "poll"` and `datePoll: { style: ListDatePollStyle; options: Array<{ startsAt: Date | null }>; deadlineAt: Date | null; resultsVisibility: "names" | "totals" }`. `EventFormMessages` gains `pollOptionsMin: string`, `pollOptionPast: string`, `pollOptionDuplicate: string`, `pollDeadlineAfterOption: string`, `pollPaid: string`.
  - `toCreateEventRequest(v, timezone)`: with `dateMode: "poll"`, it emits `datePoll` (dropping null options) and no `startsAt`/`ticketing`.

- [ ] **Step 1: Write the failing tests** in `event-form.test.ts`:
  - `poll mode skips the start-time requirement`: values with `dateMode: "poll"`, `startsAt: null` and two future options parse successfully.
  - `poll mode needs two filled options`: one option produces an issue at path `["datePoll", "options"]` with `pollOptionsMin`.
  - `poll mode rejects paid admission`: `admission: "paid"` produces an issue at `["admission"]` with `pollPaid`.
  - `toCreateEventRequest emits datePoll and no startsAt`: the output has `startsAt === undefined`, `datePoll.options.length === 2` and `ticketing === null`.

  In `shared.test.ts`:
  - `createEventSchema requires exactly one of startsAt or datePoll`: both present fails, neither fails.
  - `createEventSchema rejects ticketing with datePoll`.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @festita/shared test`
Expected: FAIL on the 6 new tests.

- [ ] **Step 3: Implement the contract changes above.** The form's poll-option checks reuse the same rules as `createDatePollSchemaAt`: future, distinct, and a deadline before the earliest option. Their messages come from `EventFormMessages`.

- [ ] **Step 4: Run `pnpm --filter @festita/shared test`**. Expected: PASS. Then run `pnpm typecheck` and expect failures only in `apps/*`, which Tasks 3–7 fix.

- [ ] **Step 5: Commit** with `feat(shared): dateless event contracts and poll mode in the event form`.

---

### Task 3: API date-poll tables, service and routes

**Files:**
- Modify: `apps/api/src/db/schema.ts` (`events.startsAt` drops `.notNull()`; add the tables below)
- Modify: `apps/api/src/db/client.ts` (append SQL to `SCHEMA_STATEMENTS`)
- Create: `apps/api/src/scheduling/service.ts`, `apps/api/src/scheduling/routes.ts`
- Modify: `apps/api/src/app.ts` (`AppConfig.clock?: () => Date`; construct the service; register routes; create-event path :605-700; `services` export :2108)
- Modify: `apps/api/src/services/events.ts` (`getEventDetailBySlug` :940 fills `datePoll`)
- Test: `apps/api/tests/date-poll.test.ts` (copy the `req` / `json` / `registerUser` / `createEvent` helpers from `tests/paid-events.test.ts:22-95`)

**Interfaces:**
- Consumes: Task 1 schemas and tallying, Task 2 contracts.
- Produces:
  - Row types: `EventRow = typeof events.$inferSelect` and `DatePollRow = typeof datePolls.$inferSelect` (Drizzle tables `datePolls`, `datePollOptions`, `datePollResponses`, `datePollAnswers`).
  - `class DatePollError extends Error { code: string; status: 400 | 401 | 403 | 404 | 409 }`.
  - `class DatePollService`, with constructor `(db: AppDb, opts: { now: () => Date; onChanged: (slug: string) => void; onDomainEvent?: (e: DatePollDomainEvent) => void })` and methods:
    - `createForEvent(evt: EventRow, input: CreateDatePollInput, actorId: string): Promise<string>` (returns the poll id).
    - `activePollFor(eventId: string): Promise<DatePollRow | null>` (latest poll with status ≠ `cancelled`).
    - `toDto(poll: DatePollRow, viewerUserId: string | null, canManage: boolean): Promise<DatePollDto>`.
    - `submitBallot(evt: EventRow, userId: string, answers: Array<{ optionId: string; answer: DatePollAnswer }>): Promise<void>`.
    - `updateSettings(evt: EventRow, actorId: string, patch: UpdateDatePollSettingsInput): Promise<void>`.
    - `lock(evt: EventRow, actorId: string, optionId: string): Promise<void>`.
    - `effectiveStatus(poll: DatePollRow): DatePollStatus` (returns `closed` when `open` and `now >= deadlineAt`).
  - `type DatePollDomainEvent = { type: "poll_opened" | "date_locked"; eventId: string; slug: string; pollId: string; actorId: string | null }`. Later phases extend the union. `actorId` is null for system actions such as the phase 3 sweep.
  - `registerDatePollRoutes(app: Hono, deps: { db; datePolls: DatePollService; requireSession; loadEventDetail })`. All routes return `{ datePoll: DatePollDto }`, and errors return `{ error, code }`:
    - `POST /api/v1/events/:slug/date-poll/ballot`, body `submitDatePollBallotSchema`. Replaces the caller's whole ballot.
    - `PATCH /api/v1/events/:slug/date-poll`, body `updateDatePollSettingsSchema`. Manager only.
    - `POST /api/v1/events/:slug/date-poll/lock`, body `lockDatePollSchema`. Manager only.
  - `app.services.datePolls`.

```sql
ALTER TABLE events ALTER COLUMN starts_at DROP NOT NULL;
CREATE TABLE IF NOT EXISTS date_polls (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  round INTEGER NOT NULL DEFAULT 1,
  style TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  deadline_at TIMESTAMPTZ,
  results_visibility TEXT NOT NULL DEFAULT 'names',
  locked_option_id TEXT,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_date_polls_event ON date_polls(event_id);
CREATE TABLE IF NOT EXISTS date_poll_options (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL REFERENCES date_polls(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  all_day BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active',
  suggested_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_date_poll_options_poll ON date_poll_options(poll_id);
CREATE TABLE IF NOT EXISTS date_poll_responses (
  poll_id TEXT NOT NULL REFERENCES date_polls(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  responded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (poll_id, user_id)
);
CREATE TABLE IF NOT EXISTS date_poll_answers (
  poll_id TEXT NOT NULL REFERENCES date_polls(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL REFERENCES date_poll_options(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer TEXT NOT NULL,
  PRIMARY KEY (option_id, user_id)
);
```

- [ ] **Step 1: Write the failing integration tests.** Construct the app with `clock: () => now`, where `let now = new Date("2027-01-01T12:00:00Z")` is mutable in the test.
  - `creates a scheduling event from a date poll`: POST `/api/v1/events` with `datePoll` (two options, `yes_maybe_no`) returns 201. The event has `status: "scheduling"`, `startsAt: null`, and `datePoll.options.length === 2` with `status: "open"`.
  - `rejects a paid date-poll event`: `datePoll` together with `ticketing` returns 400.
  - `a signed-out viewer sees the poll but can't vote`: GET detail without a token has `datePoll` with `hasResponded: false`. POST ballot without a token returns 401.
  - `replaces the whole ballot on each submit`: u1 submits `{a: yes, b: no}` then `{a: maybe}`. In the DTO, option a has `counts.maybe === 1` and option b has `myAnswer: null`, and `respondentCount === 1`.
  - `rejects an option from another poll`: returns 400 `invalid_option`.
  - `closes voting lazily at the deadline`: set `now` past `deadlineAt`. The ballot returns 409 `date_poll_closed`, and the DTO shows `status: "closed"`.
  - `totals-only hides names from guests but not hosts`: after PATCH `resultsVisibility: "totals"`, a guest gets `voters.yes = []` with `counts.yes = 1`, and the host gets the name.
  - `only managers can lock`: a guest gets 403 `not_manager`. A co-host locking option b returns 200, the event has `status: "published"` and `startsAt === option b startsAt`, and the poll has `status: "locked"` and `lockedOptionId: b`.
  - `locked polls refuse ballots`: returns 409 `date_poll_closed`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @festita/api test -- date-poll`
Expected: FAIL (404s, because the routes don't exist yet).

- [ ] **Step 3: Implement the tables, `DatePollService` and the routes.** Locking runs in one `db.transaction`. It sets the poll's `status/locked_option_id/locked_at` and the event's `starts_at`, `ends_at` (option `endsAt`, else keep it null) and `status = 'published'` when it was `scheduling`, then calls `onChanged(slug)` and `onDomainEvent({ type: "date_locked", ... })`. Creating an event with `datePoll` inserts it with `status: "scheduling"` and `startsAt: null`, calls `createForEvent` in the same transaction, and skips the IndexNow ping. `onChanged` is wired to `sseHub.publish(slug, "date_poll_updated")`.

- [ ] **Step 4: Run `pnpm --filter @festita/api test`.** Expected: all files PASS, including the existing ones.

- [ ] **Step 5: Commit** with `feat(api): date poll tables, service and routes`.

---

### Task 4: Guard every date-dependent API path

**Files:**
- Modify: `apps/api/src/services/events.ts`. Card/detail mapping at :432 and :1139 becomes `startsAt?.toISOString() ?? null`. Suggestions at :862-899 skip null starts.
- Modify: `apps/api/src/services/recommendations.ts`: candidates only where `status = 'published'`.
- Modify: `apps/api/src/services/ticketing.ts`: `salesOpen` is false and checkout returns 409 `event_has_no_date` when `startsAt` is null. `updateTicketing` to paid on a `scheduling` event returns 409 `date_poll_open`.
- Modify: `apps/api/src/app.ts`:
  - Sitemap :745: already filtered by `published`, just type the null.
  - Event PATCH :805: `startsAt` on a `scheduling` event returns 409 `date_poll_open`.
  - Per-event ICS :1642-1700: 409 `{ error: "This event doesn't have a date yet.", code: "event_has_no_date" }`.
  - My schedule :1657-1676: a null `startsAt` goes in `upcoming`/`hosting`/`invited` (never `past`) and sorts first.
  - IndexNow: never ping `scheduling` events.
- Test: `apps/api/tests/date-poll.test.ts` (new `describe("dateless events stay out of date-based surfaces")`)

**Interfaces:**
- Consumes: Task 3's `createEvent` helper with `datePoll`.
- Produces: error code `event_has_no_date`, used by web/mobile in Tasks 6–7.

- [ ] **Step 1: Write the failing tests:**
  - `excludes scheduling events from discovery, search and sitemap`: GET `/api/v1/events?…`, the search endpoint and `/api/v1/sitemap/events` don't contain the slug.
  - `refuses ICS for a scheduling event`: returns 409 `event_has_no_date`.
  - `lists scheduling events first in my schedule`: the host's `hosting[0].slug` is the scheduling event, and `past` doesn't contain it.
  - `refuses a direct startsAt edit while the poll is open`: PATCH returns 409 `date_poll_open`.
  - `refuses paid ticketing while scheduling`: returns 409 `date_poll_open`.

- [ ] **Step 2: Run `pnpm --filter @festita/api test -- date-poll`.** Expected: the new tests FAIL. The ICS and schedule tests fail with 500s from `null.toISOString()`.

- [ ] **Step 3: Implement the guards above.** Then run `pnpm --filter @festita/api typecheck` and fix every remaining `startsAt` null error by the same rule: skip dateless rows in date math, and emit `null` in DTOs.

- [ ] **Step 4: Run `pnpm --filter @festita/api test && pnpm --filter @festita/api typecheck`.** Expected: PASS with 0 type errors.

- [ ] **Step 5: Commit** with `fix(api): keep dateless events out of date-based surfaces`.

---

### Task 5: API client methods

**Files:**
- Modify: `packages/api-client/src/client.ts` (next to `createPoll` :564)

**Interfaces:**
- Produces:
  - `submitDatePollBallot(slug: string, answers: Array<{ optionId: string; answer: DatePollAnswer }>): Promise<{ datePoll: DatePollDto }>`
  - `updateDatePollSettings(slug: string, patch: UpdateDatePollSettingsInput): Promise<{ datePoll: DatePollDto }>`
  - `lockDatePoll(slug: string, optionId: string): Promise<{ datePoll: DatePollDto }>`
  - The existing `createEvent` accepts the widened `CreateEventInput`.

- [ ] **Step 1: Add the three methods,** following the `votePoll` pattern (:574).
- [ ] **Step 2: Run `pnpm --filter @festita/api-client typecheck`.** Expected: PASS.
- [ ] **Step 3: Commit** with `feat(api-client): date poll methods`.

---

### Task 6: Web: poll composer, date stubs and lock flow

**Files:**
- Create: `apps/web/src/components/date-poll/DateStub.tsx`, `DatePollPanel.tsx`, `DatePollComposer.tsx`, `LockDateDialog.tsx`, `DateConfirmBanner.tsx`
- Modify: `packages/i18n/src/format.ts` (zoned helpers below, shared with mobile in Task 7)
- Modify: `apps/web/src/routes/create.tsx` ("when" row :566. `RowId` field map :81 adds `dateMode`/`datePoll` to `when`)
- Modify: `apps/web/src/routes/e.$slug.tsx` (render the panel above the RSVP dock while `event.datePoll` is open or closed. Pass `startsAt` null through SEO: no `startDate`, plus `noindex`)
- Modify: `apps/web/src/lib/seo.ts:249`, `apps/web/src/components/EventCard.tsx`, `apps/web/src/routes/calendar.tsx`, `apps/web/src/routes/e.$slug_.manage.tsx`, `apps/web/src/components/EventHub.tsx` (SSE `date_poll_updated` triggers a refetch)
- Modify: `packages/i18n/src/locales/pt-BR.ts`, `en.ts` (new `datePoll` namespace. `common.dateTbd` holds "Data a definir" / "Date to be decided")
- Test: `packages/i18n/tests/zoned.test.ts`. `packages/i18n` has no test setup yet, so add `vitest` and a `"test": "vitest run"` script mirroring `packages/shared/package.json`.

**Interfaces:**
- Consumes: Task 5 client methods, `DatePollDto`, `leadingOptionId`.
- Produces:
  - `formatZonedStubParts(iso: string, timeZone: string, locale: string): { weekday: string; day: string; month: string; time: string }` in `packages/i18n/src/format.ts`.
  - `formatLocalHint(iso: string, eventZone: string, locale: string, deviceZone?: string): string | null` (null when the zones match).

- [ ] **Step 1: Write the failing test.** `formatZonedStubParts("2027-01-09T23:00:00Z", "America/Sao_Paulo", "pt-BR")` returns `{ weekday: "sáb.", day: "9", month: "jan.", time: "20:00" }`. `formatLocalHint` with the device in `Europe/Lisbon` returns a string containing `23:00`. With the device in the same zone it returns null.
- [ ] **Step 2: Run `pnpm --filter @festita/i18n test`.** Expected: FAIL.
- [ ] **Step 3: Implement the two helpers, then the components to the spec's visual direction:**
  - `DateStub` uses a CSS mask with radial notches for the perforation, a `font-display` weight-800 tabular day number, and a `role="radiogroup"` three-segment toggle with the labels from the copy table. Checkbox style renders a single `role="checkbox"`. It shows the leader notch with the visible text *Leading*.
  - `DatePollPanel` is a horizontal scroll-snap row under 640px and a wrapping grid above it. It holds a draft ballot locally and saves it with one button ("Save my answers" / "Salvar respostas").
  - `LockDateDialog` confirms the chosen stub.
  - The lock tear-off animation is 400ms and respects `prefers-reduced-motion`.
  - `DateConfirmBanner` shows *Date locked: {{date}}. Are you in?* to respondents without an RSVP, reusing the existing RSVP actions.
  - In the create form, the "when" row is a two-option segmented control (*Pick a date* / *Let guests vote*). Poll mode shows `DatePollComposer`, with option rows built on `DateCalendarPicker`, an add button disabled at 12, an optional deadline and a totals-only switch.
- [ ] **Step 4: Run `pnpm --filter @festita/i18n test && pnpm --filter @festita/web typecheck`.** Expected: PASS. Then launch with the `run` skill and check by hand:
  - Create a poll event at 375px and 1280px.
  - Vote as a second user.
  - Lock as the host.
  - Confirm the event shows the date and the banner appears for the voter.
- [ ] **Step 5: Commit** with `feat(web): date poll composer, date stubs and lock flow`.

---

### Task 7: Mobile: same flow

**Files:**
- Create: `apps/mobile/components/date-poll/DateStub.tsx`, `DatePollPanel.tsx`, `DatePollComposer.tsx`, `LockDateSheet.tsx`, `DateConfirmBanner.tsx`
- Modify: `apps/mobile/app/(tabs)/create.tsx` (when row), `apps/mobile/app/event/[slug].tsx` (panel. `date_poll_updated` in `lib/event-stream.ts` triggers a refetch), and every card or detail spot that formats `startsAt` (found by typecheck)
- Test: `packages/shared/tests/date-poll.test.ts` (ballot-draft reducer below)

**Interfaces:**
- Consumes: Tasks 5–6.
- Produces: `ballotDraftReducer(state: Record<string, DatePollAnswer>, action: { optionId: string; answer: DatePollAnswer | null }): Record<string, DatePollAnswer>`, exported from `packages/shared/src/date-poll.ts` so both apps share it. A `null` answer deletes the key.

- [ ] **Step 1: Write the failing tests:** `ballotDraftReducer` sets, replaces and deletes.
- [ ] **Step 2: Run `pnpm --filter @festita/shared test`.** Expected: FAIL.
- [ ] **Step 3: Implement the reducer, then build the RN components, using `formatZonedStubParts`/`formatLocalHint` from `@festita/i18n`.** Stubs go in a horizontal `FlatList` with `snapToInterval`, and the perforation is drawn with `react-native-svg` (already used by the logo). Every toggle segment needs `accessibilityRole="radio"` and `accessibilityState={{ checked }}`. The lock tear-off uses `Animated` and respects `AccessibilityInfo.isReduceMotionEnabled`.
- [ ] **Step 4: Run `pnpm test && pnpm typecheck`.** Expected: PASS. Then restart the mobile service in acoplar with the Metro cache cleared, and repeat Task 6's manual check in Expo Go.
- [ ] **Step 5: Commit** with `feat(mobile): date poll composer, date stubs and lock flow`.
