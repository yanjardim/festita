# Date poll: let guests vote on when an event happens

Agreed with the product owner on 2026-12-07. The five implementation plans in `docs/superpowers/plans/2026-12-07-date-poll-*.md` build this.

## Problem

People planning a get-together with friends usually have to ask "when works for everyone?" before they know the date. Festita requires a fixed start time, so that conversation happens in WhatsApp, outside the app. A date poll keeps it in Festita, next to the event it is about.

## Where it starts

- **Create form:** the "When" row has two choices: *Pick a date* (today's behavior) or *Let guests vote*. Choosing *Let guests vote* replaces the date fields with the poll composer.
- **Existing event:** hosts and co-hosts see *Not sure about the date? Ask your guests* on the manage page and on the event page.
- Each event has at most one active date poll.

## While the date is open

- `events.starts_at` can be null. A new event status `scheduling` means "date to be decided". The invariant is: `status = 'scheduling'` ⇔ `starts_at IS NULL`.
- A `scheduling` event never appears in discovery, search, recommendations, the sitemap, IndexNow pings or calendar feeds. Its page has no calendar button, no structured-data `startDate`, and `noindex`.
- A `scheduling` event is always free. Paid ticketing can be turned on after the date is locked.
- On an **existing** event, the old date stays live (listed, in calendars, on the page) until a new date is locked. If the locked date is different from the old one, every `going` and `maybe` RSVP becomes `unconfirmed`, and those guests are asked to confirm. Events with paid tickets sold can't start a date poll.

## Voting styles (the host picks one per poll)

1. **Yes / If needed / No**: the host lists options, and each voter answers every one. pt-BR: *Pode ser* / *Se precisar* / *Não dá*. en: *Works* / *If needed* / *Can't*.
2. **Checkboxes**: the host lists options, and each voter checks every one that works. An unchecked option counts as *No* for someone who submitted a ballot.
3. **Availability grid**: the host sets a range of days, the daily hours and a slot size (`30m`, `1h` or `day_part`). For `30m` and `1h`, the host also sets the event length, and the app ranks start times where people are free for the whole length. Day parts are morning 09–12, afternoon 12–18, evening 18–22 and night 22–02, in the event's time zone. Each day part is one candidate, and locking one sets the start to the beginning of that part. The host can then edit the time.
4. **Day first, then time**: round 1 votes on whole days in style 1 or 2. Once the day is locked, the host starts round 2 for times on that day and picks its style again (1, 2 or a one-day grid).

There are 2–12 options per list poll. Every option must be in the future and listed only once.

## Voters

- Only signed-in users can vote. Signed-out viewers see the poll read-only with *Sign in to vote*.
- Names are visible by default. The host can switch the poll to totals only, and then only hosts and co-hosts see names.
- Voters can change their ballot until voting closes.
- Voters can suggest an extra option, which appears for everyone only after a host or co-host approves it. This doesn't apply to the grid style.

## Deciding

- The host chooses between **Host picks** and **Auto-pick**, with an optional deadline. A deadline always closes voting. Auto-pick requires a deadline.
- Auto-pick rule:
  - **Most people**: highest score wins (Yes = 1, If needed = 0.5, checkbox or grid availability = 1).
  - **Fewest "no"**: fewest *No* answers wins, with ties broken by score.
  - Any remaining tie goes to the earliest start.
- Optional add-ons:
  - **Key people must be in**: the host marks up to 10 guests, and only options where every one of them answered *Yes* or *If needed* can win. A key person who never voted blocks every option.
  - **Minimum turnout**: the winner needs at least N people answering *Yes* or *If needed*.
- If no option meets the rule at the deadline, voting closes and the host is told to decide. The leading option, ranked by the rule without the add-ons, is pre-selected.
- In Host picks mode, the app highlights the leading option but never chooses it.

## After the date is locked

- The event gets the date: `status` becomes `published` (or stays `published` on an existing event), and `startsAt`/`endsAt` are set from the option. For a grid start time, `endsAt` is the start plus the event length.
- No one is RSVPed automatically. Everyone who voted, plus anyone whose RSVP became `unconfirmed`, sees *Date locked: {date}. Are you in?* with the normal RSVP choices.

## Notifications

- **In-app:** a banner on the event page (poll open, deadline soon, date locked, are you in?) and an unread badge fed by a notifications list.
- **Push:** Expo push on mobile. This is a new notifications module with stored push tokens.
- **Notifications sent:**
  - Poll opened: to invitees.
  - Deadline in 24h: to invitees and RSVPed users who haven't voted.
  - Date locked: to voters, invitees and `unconfirmed` RSVPs.
  - No winner: to hosts and co-hosts.
  - Date suggested: to hosts and co-hosts.
  - Day locked, start the time round: to hosts and co-hosts.
- A scheduled job runs deadlines, auto-pick and reminders every 30 seconds, next to the ticket sweep.

## Time zone

Every option is shown in the event's time zone. When the viewer's device is in a different zone, a small hint adds their local time.

## Visual direction

The design uses Festita's existing tokens (hibiscus `#F22E5B`, marigold `#FFB800`, pine `#0B1F1E`, porcelain `#F8F6F1`) and Plus Jakarta Sans. No new typefaces.

- **Date stub**: each option is a tear-off calendar stub.
  - Top half: the weekday, a very large day number (weight 800, tabular figures), and the month and time below it. The stub has perforations: a dashed line between the halves with half-circle notches cut into both edges.
  - Bottom half: a three-segment toggle (or a single check for checkboxes), and under the stub a strip of faces of who answered *Yes*. *If needed* faces are shown at 50% opacity.
  - The leading option gets a marigold notch on its top-right corner and the text *Leading* (pt-BR: *Na frente*). Ranking is never shown with color alone.
  - A locked stub turns pine with porcelain text and moves to the front.
- Stubs scroll horizontally on phones and wrap into a grid on wider screens.
- **See everyone**: a dialog or sheet with a matrix: people in rows, a compact stub header per column, and cells marked with a glyph and color together (✓ hibiscus, ~ marigold, ✕ muted).
- **Grid heatmap**: hibiscus at opacity steps of 0, 0.25, 0.5, 0.75 and 1, by share of voters free. Painting works by drag on the web and pan on mobile, and every cell can also be tapped.
- The page has one moment of motion: when a date is locked, the winning stub tears off along its perforation (about 400ms) and settles as the event date. `prefers-reduced-motion` replaces this with a crossfade.

## Copy (pt-BR first, en second)

| Purpose | pt-BR | en |
|---|---|---|
| Create mode choice | Escolher a data / Deixar a galera votar | Pick a date / Let guests vote |
| Event without date | Data a definir | Date to be decided |
| Ask on existing event | Na dúvida da data? Pergunte pros convidados | Not sure about the date? Ask your guests |
| Answers | Pode ser / Se precisar / Não dá | Works / If needed / Can't |
| Lock action / toast | Fechar esta data / Data fechada | Lock this date / Date locked |
| Confirm prompt | Data fechada: {{date}}. Você vai? | Date locked: {{date}}. Are you in? |
| Signed out | Entre para votar | Sign in to vote |
| Leader badge | Na frente | Leading |
| Totals-only switch | Mostrar só os totais | Show totals only |
| No winner (host) | Nenhuma data bateu sua regra. Escolha uma. | No date met your rule. Pick one. |
