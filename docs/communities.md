# Communities

A community is a lasting group (a run club, a book club, a collective) that hosts many events and
has its own discussions and polls between them. People join a community once and see everything it
does in one place.

Status: product rules agreed 2026-12-07. Implemented on API, web and mobile (2026-12-08).

## Product rules

| Topic | Rule |
| --- | --- |
| Hosting | An event has an optional `community_id`. When it is set, the **community is the host**: it is shown as the host and community roles decide who can manage the event. `events.host_id` stays as "created by". Personal (user-hosted) events still exist. |
| Roles | Four fixed roles: **owner** (exactly one), **admin**, **moderator**, **member**. |
| Event permissions | Owners and admins create, edit, cancel and check people in at community events. Moderators and members cannot. |
| Payouts | A community has its **own payout account**. Only the owner can connect or change it. Ticket sales for community events pay into it. Admins can view sales. |
| Event visibility | Community events can be **Public**, **Members only** or **Invite-only**. The default follows the community: public and approval communities default to Public, invite-only communities to Members only. |
| Visibility: public | Listed in the directory. Anyone can read everything. Joining is instant. |
| Visibility: approval | Listed in the directory. Anyone sees the profile (name, description, member count, upcoming public events). Discussions and polls are members only. Joining sends a plain request (no questions) that a moderator or admin approves or declines. |
| Visibility: invite-only | Not listed. The page shows only "you need an invite". Joining is by invite link or direct invite. |
| Invites | Admins and moderators create invite links (optional expiry and maximum uses, can be revoked) and invite users directly by handle or from their friends (the invite arrives in the inbox). In public and approval communities, members can share the normal page link. |
| Bans | A banned user cannot rejoin or request to join. |
| Limits | A user can own up to 10 communities. The slug is chosen by the creator and is unique. It can be renamed, and old slugs redirect. |
| Archiving | Deleting a community archives it (hidden, read-only). Deletion is blocked while upcoming events have paid tickets sold. Otherwise upcoming events are cancelled and attendees are notified. Past events and data are kept. The owner must transfer ownership before leaving. |

## Community page

Four tabs: **Feed**, **Events**, **Members**, **About**.

| Topic | Rule |
| --- | --- |
| Feed | Threads, polls and announcements, sorted by latest activity. |
| Threads | Title and body in plain text, with links detected automatically and `@handle` mentions. Up to 4 images on a thread and 1 on a reply. Replies are one level deep. Reactions use the event chat set (`CHAT_REACTIONS`). |
| Polls | A post type in the feed (can be replied to, pinned and reacted to). Optional multiple choice, closing date, and hiding results until you vote. Event polls stay separate. |
| Announcements | An admin-only post type that is pinned. |
| Posting setting | Who can start threads and polls: "All members" (the default) or "Moderators and admins only". Replies and votes are always open to members. |
| Moderation | Moderators and admins remove posts and replies, pin and lock threads, and remove or ban members. Members can report a post to that community's moderators. Anyone signed in can also report a post, reply or the community itself to Festita (reviewed at `/admin/denuncias`), and block its author; blocked people's posts and replies are hidden from the blocker. |
| Identity | Cover and avatar (uploaded, or one of the cover presets) plus one accent from a curated set of about 8 that work with the Festita brand. The rest of the interface stays Festita. |

## Notifications

A new in-app inbox (a bell with an unread count) on web and mobile. No push or email in v1: remote
push on Android does not work in Expo Go.

These notify: new community events, announcements, replies to your thread, `@mentions`, join
request decisions, and invites. Moderators are also notified of new join requests and reports.
Ordinary new threads only show as an unread dot (from `last_seen_at` on the membership). Each
community can be muted.

## Surfaces

| Surface | Rule |
| --- | --- |
| Platforms | API, web and mobile ship together. |
| Web | `/comunidades` is the directory (search plus category and city filters, indexed). `/c/$slug` is the community page. |
| Mobile | The **Map tab becomes Communities**: your communities in a horizontal strip on top (unread dots, "Create community" at the end), the directory below. Discover gets a List / Map toggle. |
| SEO | Each public or approval community's `/c/$slug` page is indexed (Organization JSON-LD, upcoming events) and listed in the sitemap. Invite-only communities and all discussion content are `noindex`. There are no city landing pages for communities. |
| Discovery | Communities have a category (from the event categories) and a home city. Community search uses Postgres full-text search on a denormalized `search_text`, as events do. |

## Technical defaults

* Tables were added as hand-written statements, which now live in the baseline migration
  (`apps/api/src/db/migrations/0001_baseline.ts`). New schema changes go in new migrations; see
  [`docs/database.md`](database.md).
* Live updates: `GET /api/v1/communities/:slug/stream` uses the same SSE refetch-on-ping pattern as
  the event chat (`apps/api/src/lib/sse.ts`).
* Images use the existing upload pipeline (`apps/api/src/lib/storage.ts`).
