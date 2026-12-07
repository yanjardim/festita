# Date poll, phase 4: notifications implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People hear about date polls without opening the event. This adds an in-app notification list with an unread badge on web and mobile, and Expo push on mobile, for:
- poll opened
- deadline in 24h
- date locked
- no winner
- voting closed

**Architecture:**
- A new `apps/api/src/notifications/` module stores in-app notifications and push tokens, and sends push through a `PushSender` interface. Production uses Expo's push HTTP API, and tests use an in-memory fake.
- Date-poll domain events (phases 1–3) are routed to recipients by `notifications/date-poll-recipients.ts`.
- The 24h reminder is one more step in `DatePollService.sweepDue()`.

**Tech Stack:** Same as phase 1, plus `expo-notifications` and `expo-device` on mobile.

**Spec:** `docs/superpowers/specs/2026-12-07-date-poll-design.md`
**Depends on:** phases 1–3.

## Global Constraints

- Everything in phase 1's Global Constraints applies.
- **Prerequisite:** remote push does not work in Expo Go on Android (Expo SDK 53 and later). iOS Expo Go works. Android needs a development build (`eas build --profile development`), and `getExpoPushTokenAsync` needs an EAS `projectId` in `app.json` → `extra.eas.projectId`. Without one, registration must no-op silently. In-app notifications still work everywhere.
- Install mobile modules only with `npx expo install expo-notifications expo-device`, so their versions match Expo Go. Then clear the Metro cache and restart the acoplar mobile service.
- Push text is localized on the server from the locale stored with each push token (`pt-BR` default). In-app notifications store `type` + `payload`, and clients render them with i18n.
- A user is never notified about their own action, and never twice for the same `(user, event, type, pollId)`.
- No email in this phase.

## Review Focus

1. **Expo answers `DeviceNotRegistered` for a token.** That token must be deleted, not retried forever (test in Task 1).
2. **The same user is both an invitee and a voter on lock.** They get exactly one "date locked" notification (test in Task 2).
3. **A deadline less than 24h after poll creation.** The reminder must not fire before anyone could vote. Skip it when `deadlineAt - createdAt < 24h` (test in Task 2).
4. **Expo push is down or slow.** The sweep and the lock request must not fail or block. Push sends are fire-and-forget after the DB commit, and errors are logged (test in Task 1: a throwing sender still lets `notify` resolve).
5. **A signed-out device still holds a push token.** Sign-out must call `DELETE /me/push-tokens` and the server must delete the token, so the next user of that phone doesn't get the previous user's pushes (test in Task 1).

---

### Task 1: API notifications module

**Files:**
- Create: `apps/api/src/notifications/service.ts`, `apps/api/src/notifications/push.ts`, `apps/api/src/notifications/copy.ts`, `apps/api/src/notifications/routes.ts`
- Modify: `apps/api/src/db/schema.ts`, `apps/api/src/db/client.ts`, `apps/api/src/app.ts` (`AppConfig.pushSender?: PushSender`, wiring, `services.notifications`)
- Modify: `packages/shared/src/schemas.ts` (DTOs and schemas below)
- Test: `apps/api/tests/notifications.test.ts`

**Interfaces:**
- Produces:
  - Shared:
    - `NOTIFICATION_TYPES = ["date_poll_opened", "date_poll_deadline_soon", "date_poll_locked", "date_poll_no_winner", "date_poll_voting_closed"] as const`.
    - `NotificationDto { id: string; type: NotificationType; eventSlug: string; eventTitle: string; payload: { startsAt?: string; timezone?: string; deadlineAt?: string }; readAt: string | null; createdAt: string }`.
    - `registerPushTokenSchema = z.object({ token: z.string().min(10).max(200), platform: z.enum(["ios", "android"]), locale: z.enum(SUPPORTED_LOCALE_CODES) })`. Define `SUPPORTED_LOCALE_CODES = ["pt-BR", "en"]` in shared, because `@festita/i18n` is not an API dependency.
  - `interface PushSender { send(messages: PushMessage[]): Promise<Array<{ token: string; ok: boolean; deviceNotRegistered: boolean }>> }`, where `PushMessage = { token: string; title: string; body: string; data: { url: string } }`.
  - `class ExpoPushSender implements PushSender`: POSTs to `https://exp.host/--/api/v2/push/send` in chunks of 100, with `Accept-Encoding: gzip`.
  - `class MemoryPushSender implements PushSender { sent: PushMessage[]; failTokens: Set<string> }`, exported for tests.
  - `NotificationsService`, with constructor `(db: AppDb, push: PushSender, opts: { now: () => Date; publicWebUrl: string })` and method `notify(input: { userIds: string[]; type: NotificationType; eventId: string; pollId: string; payload: NotificationDto["payload"]; excludeUserId?: string | null }): Promise<number>`. It returns the number of in-app rows inserted, after dedupe by a unique `dedupe_key = type:eventId:pollId:userId`. The push for those users goes out after the insert, without awaiting delivery in the request path.
  - `pushCopy(type: NotificationType, locale: "pt-BR" | "en", vars: { eventTitle: string; date?: string }): { title: string; body: string }` in `copy.ts`. Its strings come from the spec copy table plus:
    - "Vote na data: {{eventTitle}}" / "Vote on a date: {{eventTitle}}"
    - "Falta 1 dia pra votar" / "1 day left to vote"
    - "Votação encerrada. Escolha a data." / "Voting closed. Pick the date."
  - Routes:
    - `POST /api/v1/me/push-tokens` (upserts by token and reassigns it to the caller).
    - `DELETE /api/v1/me/push-tokens` with body `{ token }`.
    - `GET /api/v1/me/notifications?limit=30`, returning `{ notifications: NotificationDto[]; unreadCount: number }`.
    - `POST /api/v1/me/notifications/read` with body `{ ids?: string[] }` (omitted means all).

```sql
CREATE TABLE IF NOT EXISTS push_tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'pt-BR',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_push_tokens_user ON push_tokens(user_id);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key TEXT NOT NULL UNIQUE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
```

- [ ] **Step 1: Write the failing tests:**
  - `registers a token and moves it to the latest user`: the same token posted by u2 belongs to u2.
  - `notify writes one row per user and dedupes repeats`: calling it twice returns 1, then 0.
  - `notify skips the excluded actor`
  - `notify sends localized push to each token`: an `en` token gets the English title.
  - `deletes tokens Expo reports as not registered`
  - `a throwing sender does not fail notify`
  - `unread count and mark-read`
  - `sign-out token delete stops pushes`
- [ ] **Step 2: Run `pnpm --filter @festita/api test -- notifications`.** Expected: FAIL.
- [ ] **Step 3: Implement the module.** `index.ts` passes `new ExpoPushSender()` only when `PUSH_ENABLED !== "false"`, and otherwise a `MemoryPushSender`.
- [ ] **Step 4: Run `pnpm --filter @festita/api test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(api): notifications module with Expo push`.

---

### Task 2: API: route date-poll events to people, and the 24h reminder

**Files:**
- Create: `apps/api/src/notifications/date-poll-recipients.ts`
- Modify: `apps/api/src/app.ts` (`DatePollService` `onDomainEvent` calls `routeDatePollEvent`, then the phase 3 `config.onDatePollEvent` test hook), `apps/api/src/scheduling/service.ts` (reminder step in `sweepDue`, `reminder_sent_at` column, and `poll_opened` emitted after the event-create transaction commits, so invites already exist)
- Test: `apps/api/tests/notifications.test.ts` (new `describe("date poll notifications")`)

**Interfaces:**
- Consumes: `NotificationsService.notify`, `DatePollDomainEvent`.
- Produces: `routeDatePollEvent(db: AppDb, notifications: NotificationsService, e: DatePollDomainEvent): Promise<void>`. Recipients:
  - `poll_opened`: invitees (`event_invites.invitee_user_id`), excluding the actor.
  - `deadline_soon`: invitees and RSVPed users (`rsvps.user_id`), minus `date_poll_responses`.
  - `date_locked`: respondents, invitees and `unconfirmed` RSVPs, excluding the actor (the system actor is null, so nobody is excluded).
  - `no_winner` / `voting_closed`: host and co-hosts.
  - The sweep adds `"deadline_soon"` to `DatePollDomainEvent.type`. Add the column with `ALTER TABLE date_polls ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ`. The claim is `UPDATE ... SET reminder_sent_at = now WHERE id = $1 AND reminder_sent_at IS NULL AND status = 'open' AND deadline_at - created_at >= interval '24 hours' AND deadline_at - now <= interval '24 hours' RETURNING id`.

- [ ] **Step 1: Write the failing tests** (`MemoryPushSender` and mutable clock):
  - `invitees hear when a poll opens`
  - `the reminder goes only to people who haven't voted, once`
  - `no reminder when the deadline is under 24h after creation`
  - `date locked notifies voters, invitees and unconfirmed guests once each`
  - `hosts hear about no_winner and voting_closed`
- [ ] **Step 2: Run `pnpm --filter @festita/api test -- notifications`.** Expected: FAIL.
- [ ] **Step 3: Implement the recipients and the reminder claim.**
- [ ] **Step 4: Run `pnpm --filter @festita/api test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(api): date poll notifications and 24h reminder`.

---

### Task 3: API client and web inbox

**Files:**
- Modify: `packages/api-client/src/client.ts`. Adds:
  - `listNotifications(limit?: number): Promise<{ notifications: NotificationDto[]; unreadCount: number }>`
  - `markNotificationsRead(ids?: string[]): Promise<void>`
  - `registerPushToken(input: RegisterPushTokenInput): Promise<void>`
  - `deletePushToken(token: string): Promise<void>`
- Create: `apps/web/src/components/NotificationsMenu.tsx`
- Modify: `apps/web/src/components/Header.tsx`, `apps/web/src/components/MobileBottomNav.tsx`, the i18n locales (a `notifications` namespace with one line per type, interpolating the event title and the date formatted in its zone)

- [ ] **Step 1: Build the menu.** It is a bell button whose `aria-label` includes the unread count. The badge is a hibiscus dot with the count (shown as "9+" above 9). The list comes from `dropdown-menu.tsx`, and each item links to `/e/{slug}`. Opening the menu marks everything read. The menu polls every 60 seconds while the tab is visible.
- [ ] **Step 2: Run `pnpm --filter @festita/web typecheck && pnpm --filter @festita/web test`.** Expected: PASS.
- [ ] **Step 3: Check by hand.** Invite user B to a new poll event, sign in as B, see the badge, open it, follow the link.
- [ ] **Step 4: Commit** with `feat(web): notifications inbox`.

---

### Task 4: Mobile push registration and inbox

**Files:**
- Create: `apps/mobile/lib/push.ts`, `apps/mobile/app/notifications.tsx`
- Modify: `apps/mobile/app/_layout.tsx` (notification tap → `router.push(data.url path)`), `apps/mobile/lib/auth.tsx` (sign-out deletes the token), `apps/mobile/app/(tabs)/_layout.tsx` (badge on the profile tab), `apps/mobile/components/date-poll/DatePollPanel.tsx` and `DatePollComposer.tsx` (ask for permission in context: after the first ballot save, and after creating a poll)
- Modify: `apps/mobile/package.json` (through `npx expo install expo-notifications expo-device`)
- Test: `apps/mobile/tests/mobile.test.ts`

**Interfaces:**
- Produces:
  - `registerForPushIfPermitted(client: ApiClient, locale: SupportedLocale): Promise<"registered" | "denied" | "unavailable">`. It returns `"unavailable"` when `!Device.isDevice`, when there is no `projectId`, or in Android Expo Go (`Constants.executionEnvironment === "storeClient" && Platform.OS === "android"`).
  - `notificationUrlToRoute(url: string): string | null` maps `https://…/e/{slug}` to `/event/{slug}` and returns null for anything else.

- [ ] **Step 1: Write the failing tests** for `notificationUrlToRoute`: an event URL maps, a foreign host maps to null, and a trailing slash and query are ignored.
- [ ] **Step 2: Run `pnpm --filter @festita/mobile test`.** Expected: FAIL.
- [ ] **Step 3: Install the modules with `npx expo install`, then implement the push helper, tap routing, the inbox screen (the same list as web) and the badge.**
- [ ] **Step 4: Run `pnpm --filter @festita/mobile test && pnpm --filter @festita/mobile typecheck`.** Expected: PASS. Then clear Metro, restart acoplar mobile, and on an iOS device in Expo Go check that a poll-opened push arrives and the tap opens the event.
- [ ] **Step 5: Commit** with `feat(mobile): push registration and notifications inbox`.
