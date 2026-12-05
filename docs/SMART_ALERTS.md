# "Do this now" card and smart Telegram alerts

Times are Eastern (America/Detroit). Everything here runs on the Cloudflare
free plan and costs $0.

## What it does

- **Home card.** The top of the organizer's Home shows the one most urgent
  task, with "+N more" for the rest. Refund requests stay above it, as before.
- **Telegram.** The same words, with a link, at the times below. If the
  organizer already tapped the card's button, Telegram stays quiet.
- **One brain.** `nextTasks()` in `shared/tasks.ts` makes the list for both the
  card and Telegram, so they can't disagree.

**Courts gate the alerts.** CourtReserve opens each date 14 days ahead at
7:00 AM, and courts also free up later when people cancel. A game only
counts as having a court once it shows Booked (the CourtReserve sync fills it in).
Until then it gets no last call, no cancel warning or follow-up, no game-day
cancel check, and no cancel-court steps on the card. Those start after the
tap, and only for alert times still ahead. If you book after a time has
passed, that alert is skipped, never sent late.

Every time comes from the game's own start time, end time and cancellation
deadline (default 12 hours before play, editable per booking). Nothing
assumes 8:00 PM. Each rule is one named constant at the top of
`shared/tasks.ts`. "Before" is counted on the wall clock, so the Sun Nov 1
clock change doesn't shift anything.

| Rule (constant) | 7:00 PM game | 7:30 PM game | 8:00 PM game |
| --- | --- | --- | --- |
| Night-before last call, booked only: 25 h before the start (`NIGHT_LAST_CALL_BEFORE_START_MIN`) | 6:00 PM day before | 6:30 PM | 7:00 PM |
| Cancel warning, booked and under 4: 10 h before the deadline (`CANCEL_WARNING_BEFORE_DEADLINE_MIN`) | 9:00 PM night before | 9:30 PM | 10:00 PM |
| Cancel follow-up: 30 min later (`CANCEL_FOLLOWUP_AFTER_WARNING_MIN`) | 9:30 PM | 10:00 PM | 10:30 PM |
| Game-day check: deleted in Zip 11 (Nov 7, 2026; it was already off under Texts round 2). | | | |
| Morning-of no-court check, 4+ in: deadline + 15 min (`NO_COURT_CHECK_AFTER_DEADLINE_MIN`) | 7:15 AM | 7:45 AM | 8:15 AM |
| Finalize: 10:30 PM game night, or 5 min after the end if later (`FINALIZE_REMINDER_TIME`, `FINALIZE_AFTER_END_MIN`; Zip 8, was 5 min after the end) | 10:30 PM | 10:30 PM | 10:30 PM |
| Booking heads-up and follow-up, 14 days before (`COURT_OPENS_TIME` 7:00 AM, `BOOKING_HEADS_UP_BEFORE_OPEN_MIN` 15, `BOOKING_FOLLOWUP_AFTER_OPEN_MIN` 30) | 6:45 AM and 7:30 AM | same | same |

What each task shows and sends, most urgent first:

| Task | Card | Telegram |
| --- | --- | --- |
| Cancel checklist (booked, under 4, from the cancel warning) | 1. Cancel the court + **Court canceled**<br>2. Cancel the session<br>3. Text everyone it's canceled<br>On game day the words name the deadline: "Tonight: only 3 players in. Cancel court before 7:00 AM." | Cancel warning ("Tuesday: only 3 players in. Cancel court: ...").<br>Follow-up only while the game is not canceled on the site.<br>(The old game-day check was deleted in Zip 11.) |
| Court opens today (the game exactly 14 days out, not booked) | "Thu Nov 26 opens at 7:00 AM (Thanksgiving)." (after 7:00, "opened"), on Home: the court card "Court still needs to be booked" with **Book a court** | 6:45 AM: "Thu Nov 26 opens at 7:00 AM (Thanksgiving). Book: ..." (the Book link only; Zip 131). 7:30 AM: one reminder if still not booked |
| No court, 4 or more in, starts within 24 h | "Tonight: 5 in, no court yet. Check CourtReserve for an opening." (on Home: the court card) | At the deadline + 15 min, silent once booked |
| Night before (booked) | "Tuesday: 3 players in, need a 4th." + **Text the group**, or "Tuesday: 5 players in." + **Text the group to confirm**. Either way, Messages opens with no recipients | At the last call, unless the text button was already tapped |
| Booked after the last call | One time: "Court booked for tonight. Text the group the game is on." + Check-in text, no recipients | None |
| After the game | **Finalize who played**. After that, the existing "Final price" card has the post-game note | At the finalize time, if 4 or more played and it isn't finalized yet |
| Other games with no court (next 2 only) | "Court still needs to be booked" + **Book a court** (Waitlist and Not booked alike) | None |

**Changing a game's time.** Gear > Edit booking > Change time or date. The
end moves with the start (same length). Saving opens the existing Moved text
for the signed-up players and asks "Is the court booked for the new time?
Yes / No". The answer sets the court status. Every alert time is worked out
again from the new time:

- on the same day, alerts not sent yet move to the new time, and alerts
  already sent are never sent again
- moved to another day, it counts as a new game: its alerts and card taps
  start over
- the card always shows the current situation.

**Usual time for new games.** Set it in Settings > Schedule (Usual start time
and Usual end time). It only shapes Tue and Thu games created after the change.
Existing games keep their times, and no day ever gets a second game.


Not sent for canceled games, past games, the demo, or Pretend it's.

## With "Texts and alerts, round 2" on (TEXTS_R2, switched on for everyone in Settings)

Off at ship. Everything above is the OFF behavior and stays exactly as written. With the switch on for everyone, the clock (the
`/api/cron/tick` the Worker knocks on) and the Home cards use `textsR2` in `shared/tasks.ts` and change like this. The clock
Worker itself (`worker/cron.ts`) is not touched: it still only knocks every 5 minutes, and the site reads the switch in the same
database trip it already makes.

| Alert | OFF (today) | ON |
| --- | --- | --- |
| Night-before last call | "Tuesday: 5 players in. Text the group to confirm" | "Tomorrow: 5 players in. Text the group to confirm" / "Tomorrow: 3 players in, need a 4th. Text the group" (the link opens the new check-in / need-players text) |
| Cancel warning, cancel follow-up | "Tuesday: ..." | "Tomorrow: ..." (same words after the day) |
| Game-day check (45 min before cancel-by) | deleted in Zip 11: never sent | **not sent** (the Home card still reads the same) |
| Booking heads-up (game 14 days out, not booked) | 6:45 AM | **6:55 AM** (the clock ticks every 5 minutes, so an exact 6:58 is not possible; a missed tick still sends it up to an hour late) |
| Booking reminder | 7:30 AM if the game is not Booked | 7:30 AM **only while the game is Not booked** (skips Booked, Waitlist and Canceled) |
| No court yet (4 or more in) | 15 min after cancel-by (8:15 AM for an 8 PM game) | **30 min before cancel-by, never before 7:00 AM** (7:30 AM for an 8 PM game; 7:00 AM for a 7 PM game). Never before the 24-hour window opens. Words: "Tonight: 5 in, no court yet. Check CourtReserve for an opening" ("Today:" for a daytime game) |
| Finalize | "Tuesday: finalize who played" | "Tonight: finalize who played" ("Today:" for a daytime game) |
| Someone dropped / game fell below 4 | "Ryan dropped out of Tue Nov 3, 8:00 PM (9 hrs before). 3 in now, under 4." | "Ryan dropped out of tomorrow's 8:00 PM game (9 hrs before). 3 in now, under 4." ("tonight's game" on game day); with late fees on and a debt made: "... Ryan owes $14." |
| Test smart alert | sample "Tuesday: 3 players in, need a 4th. ..." | sample "Tomorrow: 3 players in, need a 4th. ..." |

The Home "no court yet" card and the booking card appear at the same new times as their alerts. Refund requests and cash-out
withdrawals are unchanged. Every alert is still sent once per game (whichever wording was live when it went), a missed one still
goes out if it is less than an hour late, a tick sends at most 5, and nothing is sent for a canceled game.

## With "Alerts cleanup" on (ALERTS_CLEANUP, Zip 123, ships OFF; code: shared/alertsCleanup.ts, server/alertsCleanup.ts)
Fewer, smarter Telegrams. Off: every Telegram is exactly as above. On (the code is the truth):
- **Booking pings quiet when the calendar shows the court.** The booking-day heads-up and reminder, and Second Chance's "Book it now", are not sent for a game whose Eastern date has a booking in the last good CourtReserve calendar copy (only while CourtReserve sync is on). This covers "Not booked" set by hand while the calendar still shows the booking. The copy is at most one clock run (5 minutes) old.
- **Removed:** "No court yet" and "Finalize who played" send no Telegram. Their Home cards stay.
- **Drops:** a drop (a tap, the organizer removing a guest) pings only when it leaves the game under 4 (the only-me rule: a game with only the organizer counts 0). 5 to 4 and 6 to 5 say nothing.
- **Cancel warning in steps** for a booked game under 4, from the game's own cancel-by (start minus 12 hours, or the time saved on the booking):
  - early, 24 hours before cancel-by: "Tue Dec 8, 7:30 PM: only 3 in. Cancel by Tue 7:30 AM to avoid the fee. Cancel court: <CourtReserve>"
  - last call, 10 hours before cancel-by (the old warning's time): "Last call. " then the same words
  - follow-up, 30 minutes after the last call, only while the game is not canceled and still under 4: "Tue Dec 8, 7:30 PM: still only 3 in. Court canceled? Now cancel the game and text everyone: <admin>"
  - Never for a canceled game, a game back to 4 or more, a past game, or an early or last call once "Court canceled" is tapped. The cancel card on Home opens with the early step.
- **One message per game per clock run.** Pings for the same game due on the same run (a smart alert, a Second Chance ping, a game-day text, a CourtReserve game alert) go out as one Telegram: "Tue Dec 8, 7:30 PM, 2 things open:" then each ping on its own line. Never two games in one message. Each ping keeps its own once-only claim; the 20 an hour cap counts the one message. Pings due at different times of day are separate messages.
- **Tournament waiting list:** when a paid player moves up into a spot (someone backed out, was taken off, or Alex confirmed or marked a payment), one Telegram per move up: "The Cold Open: Rowan moved up from the waiting list into a spot.\nText to send: Hi Rowan, a spot opened for The Cold Open on Thu Dec 10 at 7:30 PM, you’re in\nOpen it in Messages: <link>". Only with a phone saved; the phone is never in the Telegram. The link opens admin Home's sheet (/admin?spot=<tournament>.<player>), which opens Messages to that player. Not sent for the player's own tap.
- **No Telegram, two admin Home cards** (very top): "<name>: every score is in" (Finish it scrolls to End tournament; gone once ended) and "Prizes are more than the ticket money" once a paid player got a refund and the prizes set now cost more than the confirmed ticket money (Change prizes opens the Prizes sheet; nothing moves by itself).
- **Not coming** on a tournament night (Player left) sends no Telegram and charges no late fee (tests/alerts-cleanup.test.ts).
- Cost: the clock reads the switch row in its one existing trip (one more question; none with the kill switch off). Admin Home and the 5 second check: the same trips; one more small read (did anyone get ticket money back) only while the switch is on.

## How it runs

```
Cloudflare cron (every 5 min)
  -> Worker "pickleball-alerts-clock" (worker/cron.ts, no public address)
     -> POST https://pickleball-club-9h0.pages.dev/api/cron/tick  (header X-Cron-Secret)
        -> server/tasks.ts cronTick: read games from D1, quick check
           (mayAlertSoon), and only for games that pass: counts and marks,
           nextTasks(), send what came due in the last 60 minutes and wasn't sent
```

- **Quick check.** Most ticks nothing is due. Before any time zone work,
  `mayAlertSoon()` in `shared/tasks.ts` asks, with plain arithmetic, whether
  each game could have an alert due now (90 minutes of slack around every
  alert time, more than a clock change can move one). Games that can't are
  skipped, so most ticks stop after one read. A game's alerts depend only on
  that game, so this never changes what is sent or when.
  `tests/tick-fast.test.ts` proves it: the old and new code give the same
  cards and alerts every 5 minutes Oct 14 to Nov 27, and 150 random games in
  every zone across four clock changes never lose a due alert. If you change
  an alert rule, keep `mayAlertSoon()` in step (that test fails if not).

- The Worker holds no Telegram token and reads no data. The site sends with
  the Telegram secrets it already had. Both sides share one random secret,
  `CRON_SECRET`, set on the Pages project and on the Worker.
- **Once only.** Before sending, the tick writes a `sent` row into
  `task_log`. A unique index allows one per game and alert, so two ticks at
  once can't both send.
- **Failures.** A failed send gives its row back and writes a `failed` row
  with the reason.
  - It is retried at most every 15 minutes, up to 3 tries, and only inside
    the 60-minute window.
  - A tick stops at its first failure, so a Telegram outage can't use up the
    hour's alert budget that player alerts share.
  - If Telegram is too slow to answer, the message may still have arrived.
    The row is kept, so the alert is never sent twice.
  - `failed` rows older than 30 days are pruned.
- **Limits.** At most 5 alerts per tick. The existing cap of 20 Telegram
  messages an hour still applies.
- **Kill switch.** Settings > Alerts > Smart alerts. The main "Telegram
  alerts to me" switch also silences them. "Send TEST smart alert" sends one
  message that starts with "TEST".
- **Tappable words.** Telegram shows no raw addresses. Right before
  sending, each "words: https://..." becomes those words as a tappable link
  to the same address, but only where a tap does the job: "Text the group"
  opens the direct text link, "Cancel court", "Book" and "Check CourtReserve
  for an opening" open CourtReserve. Words that pointed at /admin ("Then tap
  I booked it", "finalize who played", the cancel follow-up) stay as plain
  words; the "Open site" button under every message opens /admin. With
  GO_LINKS off, "Text the group" is plain words too. The alert words and
  send times are unchanged (`server/telegram-links.ts`). The TEST smart
  alert is one line, its "Text the group" a TEST direct link.
- **Direct text link.** The night-before alert links to `/go/<token>`. That
  page opens Messages with the text filled in and no recipients. If the phone
  blocks the automatic open, it shows a big **Open Messages** button.
  - The token is signed with an HMAC derived from `CRON_SECRET`.
  - It names one game and does one thing: give out that game's night-before
    text and mark it opened.
  - It expires 6 hours after the alert, and never later than the game's start.
  - It holds no phone number and needs no sign-in.
  - Opening the page counts as tapping "Text the group". The card and the
    alert treat that text as handled, even if Messages didn't open.

### Database

`migrations/0015_task_log.sql` adds one new table, `task_log`. Nothing else
changes. The `kind` column says what each row is:

| kind | What it means |
| --- | --- |
| `mark` | The organizer tapped a card button |
| `sent` | An alert went to Telegram |
| `failed` | A send didn't go through |
| `off` | The Smart alerts switch is off |

Rows are deleted along with their game (ON DELETE CASCADE). A version 2 or later
backup file (Zip 50 on) carries this table, so a restore brings it back as of the
backup; only an older file empties it. Worst case, a restore resends an alert that
came due after the backup.

## Free-plan math (limits read from developers.cloudflare.com, Oct 30, 2026)

| Limit (Free plan) | Real number | Our use |
| --- | --- | --- |
| Workers + Pages Functions requests | 100,000 a day per account (one shared pool) | 288 cron runs + 288 tick requests = 576 a day (0.6%) |
| Cron Triggers | 5 per account | 1 (the account had no Workers before) |
| CPU per invocation | 10 ms | Worker: one fetch, well under 1 ms of CPU. Tick: one read and the quick check on most runs (see "Tick CPU" below) |
| Subrequests per invocation | 50 | Worker: 1. Tick: at most 5 Telegram calls |
| D1 rows read | 5,000,000 a day | About 200 rows a tick (detail below), so about 58,000 a day (1.2%) |
| D1 rows written | 100,000 a day | Only when something sends or a button is tapped: a few dozen a day |
| D1 storage | 500 MB per database, 5 GB per account | `task_log` grows by roughly 10 small rows per game |

### Tick CPU (measured live, Fri Oct 30, 2026, Eastern)

| | CPU per tick |
| --- | --- |
| Before (6:00 to 8:05 PM) | 12.2 to 32.4 ms, middle 18 |
| Quick check and reused formatters (8:40 to 9:20 PM) | 6.2 to 10.6 ms, middle 8.1 |
| Plus one database trip (9:30 to 9:55 PM) | 4.2 to 8.6 ms, middle 6.8 |
| Floor: a request that stops at the secret check | 3.4 to 4.3 ms |

Most of what's left is the start-up of a fresh server, which every request
pays. A tick that sends (a few per game) still builds the alert text and
signs the direct text link, which costs more the first time on a fresh
server; Cloudflare allows occasional overruns. Read the numbers with Account
Analytics (`pagesFunctionsInvocationsAdaptiveGroups`, cpuTimeP50 per second;
ticks land about 36 seconds past every 5th minute).

Rows read per tick, with about 15 games in range and 6 players each:

| Read | Rows |
| --- | --- |
| Group, alert switches, Smart alerts switch, games (one batch) | 1 + 1 + 0 to 1 + up to about 100 |
| Who's in and marks (only games that pass the quick check, most ticks none) | 0 to a few dozen |

The tick stops early when Telegram isn't connected or either switch is off.

On the Free plan, going over a limit returns an error. It never sends a bill:
Workers return error 1027, and D1 refuses queries until the daily reset at
00:00 UTC. Free never charges, so the cost stays $0.

One thing the docs don't confirm: whether cron runs count toward the 100,000
requests. The table counts them anyway.

## Turning it off

- **Pause:** Settings > Alerts > Smart alerts off. The card on Home stays.
- **Stop the clock:** `npx wrangler delete --config worker/wrangler.toml`.
  You can also delete the Worker "pickleball-alerts-clock" in the Cloudflare
  dashboard under Workers & Pages.

## Finishing Deploy 2 (the clock) and Deploy 3 (direct text link)

Deploy 1 is live. The first session couldn't finish 2 and 3 for two reasons:
its safety rules block writing secrets, and its Cloudflare key can't create
Workers.

**Alex, before starting the new session:**
1. Cloudflare dashboard > My Profile > API Tokens. Edit the token Claude
   uses, add the permission **Account > Workers Scripts > Edit**, then save.
   The token text stays the same, so nothing else changes.
2. Start a new Claude session on this repo and paste:
   "Finish Deploy 2 and 3 from docs/SMART_ALERTS.md. I approve
   `npx wrangler pages secret put CRON_SECRET` and
   `npx wrangler secret put CRON_SECRET --config worker/wrangler.toml`."

**Claude, in the new session (deploy windows apply: never 5:00 to 10:30 PM on
game days):**

Deploy 2:
1. Pull the latest `main`.
2. Take a Time Travel bookmark: `npx wrangler d1 time-travel info pickleball`.
3. Make the secret: `openssl rand -hex 32` into a file in the scratch folder.
   Never commit it or show it.
4. Set it on the site:
   `npx wrangler pages secret put CRON_SECRET --project-name pickleball-club < file`.
5. Create the clock: `npx wrangler deploy --config worker/wrangler.toml`. That
   is one cron, `*/5 * * * *`, with no public address.
6. Set the same secret on the clock:
   `npx wrangler secret put CRON_SECRET --config worker/wrangler.toml < file`.
7. Redeploy the site from `main`, so it picks up the secret:
   `npm run build && npx wrangler pages deploy dist --project-name pickleball-club --branch main --commit-hash <sha>`.
8. Check it:
   - `POST https://pickleball-club-9h0.pages.dev/api/cron/tick` with header
     `X-Cron-Secret` answers `{"ok":true,"sent":0,...}`
   - the schedule shows up on the Worker
   - after 5 minutes, the Worker shows runs.

   Nothing real is due before Mon Nov 2, 7:00 PM, the last call for Tue Nov 3.

Deploy 3:
1. Take a bookmark.
2. Set `GO_LINKS = "on"` in `wrangler.toml`, commit it to `main`, and
   redeploy.
3. Alex taps "Send TEST smart alert" in Settings > Alerts. The TEST message
   includes a TEST direct text link for the next game. Opening it never marks
   anything done.
4. Alex tries it on his iPhone.
   - Rollback: set `GO_LINKS = "off"` and redeploy. Alerts then use the admin
     link.

**Turn it off:**
- Pause: Settings > Alerts > Smart alerts.
- Stop the clock: `npx wrangler delete --config worker/wrangler.toml`.
- Dashboard alternative: paste `worker/dashboard-paste.js` into a new Worker,
  add the cron `*/5 * * * *` and the settings `SITE_URL` (text) and
  `CRON_SECRET` (secret). Then add `CRON_SECRET` to the Pages project's
  Production secrets and redeploy the site.
