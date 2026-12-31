# Preview with a FAKE database

**PREVIEW CALM RULE (Alex, Nov 11): a preview opens CALM** (docs/SITE_RULES.md). `npm run db:seed:preview` builds the CALM profile: only what the zip being tested needs (since Zip 55: the tournament alone, see the end of this file; `-- --zip51` builds Zip 51's); `npm run db:seed:preview -- --full` builds the whole world described below. Locally: `npx vite-node scripts/load-small-local.ts -- <file> [ISO time] --calm`.

**Previews use the fake database `pickleball-preview`. NEVER delete it, reset it any way except the seed command below, or reuse it for anything else.**

Written Sun Nov 1, 2026. Times are Eastern.

**In one sentence:** every preview link (any branch that is not `main`) runs on a
separate practice database full of made-up players, so you can tap everything
for real (I'm in, Pay, Drop out, Finalize, cash out, the whole organizer side)
and nothing can touch the real group, real money or real credit.

## How it works

| | Live site | Preview |
| --- | --- | --- |
| Address | pickleball.juncaj.net | `https://<branch-name>.pickleball-club-9h0.pages.dev` (and a one-off address per deploy) |
| Database | `pickleball` | `pickleball-preview` (fake data only) |
| Telegram alerts to you | on | **off** (no bot token exists in previews) |
| The 5-minute clock | on | **off** (the clock only calls the live address, and a preview has no clock password) |
| Texts to players | never sent by the site | never sent by the site |
| Cost | $0 | $0 (Cloudflare free plan, 4 of 10 databases used) |

The wiring lives in two places, both already in place:

1. `wrangler.toml`, the `[env.preview]` part: "previews use `pickleball-preview`".
2. The Cloudflare Pages project's stored **Preview** settings (read from
   Cloudflare on Sun Nov 1): database `DB` = `pickleball-preview`; the only variables are
   `GO_LINKS` and `TIME_SHIFT` (plain on/off switches, no secrets). Production keeps `DB` = `pickleball` plus the real Telegram and clock secrets.

Production is bound to the real database and was not changed.

## The fixed names (Alex, Sun Nov 8, 2026): reuse these, do not add new ones

The preview database holds ONLY these 10 names (`npm run db:seed:preview` builds `scripts/preview-world-small.ts`, which refuses to finish
with any other name). A new zip gives its scenario to one of them, and adds a line here. The older, bigger world below (Avery to Morgan) is
only for the local browser tests now (`scripts/seed-preview-world.ts`); it never goes to the preview database.

| Name | What it is for on the preview |
| --- | --- |
| **Alex** | The organizer (PIN below) and the organizer's own player: pays the venue, never the group. In most games. |
| **Vic** | Unpaid nudge: owes $14 for 1 past game ("For Tue, Nov 3"). Venmo saved. In many upcoming games (owes, I paid self-reported on the 8-in game). |
| **Wren** | Unpaid nudge: owes $28 for 2 past games. No Venmo saved. The Second Chance card's no-Venmo player. |
| **Zoe** | Unpaid nudge: owes $42 for 3 past games: I'm in is blocked while Unpaid nudge is on. |
| **Quinn** | After-game cards: "You owe $3 more" after a redo (kept to that one debt, so the card shows). Tapped I paid on the next game, then dropped (the claim card on Home). |
| **Rowan** | After-game cards: $8 back from two games. Owes $11 on "Fee split $11" (canceled late). Tonight's game day games. Venmo saved. |
| **Parker** | After-game cards: $5 back. The reliable payer: paid cash on most games, paid then got credit on the Second Chance game. Venmo saved. |
| **Reese** | Zip 32: said no to game 1 ("Reese declined" on its Players sheet; a chip there gives the spot back). No phone number and no Venmo (Text all skips Reese). $14 cash-out pending (Home card). Late drop that Christopher took ("You no longer owe $14"). |
| **Sage** | After-game cards: $8 back. Credit adjusted +$5 ("Thanks for bringing balls"). |
| **Christopher Vanderberg** | The long name (Money rows, toasts). Venmo saved. Took Reese's late-dropped spot. Owes $11 on "Fee split $11". |

Never give Vic, Wren or Zoe a fee or a game that ends before the next re-seed: their counts must stay 1, 2 and 3. The "Late-fee test" and "Fee split test" games use Quinn, Rowan, Sage and Christopher Vanderberg for that reason.

The preview's switch rows are live's ON rows plus the zip being built (PREVIEW SWITCHES RULE): `LATER_ON_LIVE` and `BUILDING_ON` in `scripts/preview-world-small.ts`. Read on live Sun Nov 8, 7:05 PM: every Settings row is on, including Game day card, Second Chance and After-game cards, so the preview has them all, plus Unpaid nudge. A row that is off on live stays off here; `?gameday=on`, `/admin?secondchance=on` or `?aftergame=on` shows that card on one phone.

Zip 38 (Christmas skin): the calm profile also keeps tonight's games and tomorrow's game, for PLAYERS only. The preview has the Christmas skin switch's two non-off modes by link (previews only, `CHRISTMAS_SKIN_PREVIEW`): **Just me:** `/?as=Alex&xmasmode=me` (the normal site and normal logo; tap the normal logo to switch the theme; any date; Alex is in no game until you tap I'm in). **Everyone:** `/?as=Alex&xmasmode=all&xmasdate=2026-12-05` (the Christmas logo, bubble and theme tap; any day from Nov 27 to Dec 31 works; a day before shows the plain site; no `xmasmode` acts like Everyone). `&xmasreset=1` makes the phone forget its theme choice and bubbles. In Just me the choice is saved on the server for Alex (the fake group): tap the logo again to switch it off. Tonight's games exist only for the day the preview was seeded (`?gamedaytest=on` shows the next game as today).

Zip 43 (Venue charge alert): no new names. The switch row is ON on the preview and BACK-DATED to 12:00 AM on the 1st of LAST month (Eastern), so last month's two charge days (membership on the 26th, courts on the last day) are charge days "after the switch was turned on" and there is something to tap. Last month's two booked, finalized games (Parker, Rowan, Quinn, Christopher Vanderberg, then Sage, Parker, Reese, Christopher Vanderberg) are kept in the calm profile, hidden from the organizer's lists (they stay in Money > Totals), so the court card reads "2 games x $48 = $96" and Money > Totals for last month agrees. The first screen of organizer Home is the two amber cards (Membership $30 and Courts $96) with one Mark paid button each. Settings > Money has the two day dropdowns (26th and Last day). To see the combined card, set "Membership charged on" to 31st. `/admin?venuealert=on` is the private link for a phone (live uses it before the Settings row is on).

Zip 116 (venue money): no new names. The Tournament test page's "116" stages (server/tournamentTest.ts zip116Stage) set the venue as on live (the alert on since the 1st of last month, courts charged on the 1st since 8:15 PM on the last day of last month, Last day before that; last month's membership marked paid), book next week's Tuesday and Thursday games with Parker, Rowan, Sage and Quinn in, and write The Cold Open ended on the 1st of this month (5 teams, 10 players, 2 courts, 7:30 to 10 PM, $18, 9 paid in cash, Alex free, Wren's $14 champion credit). "Played" also marks last month's court card paid (an older row with no "to"); "not marked paid yet" leaves it for Mark paid; "canceled" writes The Cold Open canceled before the night instead. Locally: `npx vite-node scripts/zip116-check.ts`.

Zip 126 (Rec column): no new names. The Tournament test page's "126" stages (server/zip126Test.ts) build the Zip 79 Skills world with 2, 5 or 8 finished tournaments and set Recs: Vic 3.0 (his level: plain), Sage 3.5 and Rowan 3.4 (blue). "126: the player's sign-up" opens Winter Classic (Vic, Parker and Rowan off its list) with Vic 3.2 (RECOMMENDED on 3.2), Rowan 3.4 (a lower Rec: RECOMMENDED on 3.4) and Parker 3.6+ (his level: no tag). Every stage clears the fake group's Recs first. Needs migration 0032 on the preview database. Since Zip 127 the Recs are on the five levels: Vic 3.0, Sage 4.0 and Rowan 3.0; the sign-up stage Vic 3.5, Rowan 3.0 and Parker 3.5.

Zip 127 (five levels): no new names. The Tournament test page's "127" stages (server/zip127Test.ts) build the same Skills world with the NEWEST column on the five levels, as the one-time rewrite leaves it (3.5 Parker, Rowan, Sage, Alex, Christopher Vanderberg, Wren; 3.0 Vic, Quinn, Reese; 2.5 Zoe; nobody on 2.0 or 4.0); older columns keep the numbers they were recorded with (3.2, 2.7, 3.6 show as plain numbers). "127: the player's sign-up" opens Winter Classic with Vic's Rec 3.5: View as Vic shows 3.0 picked (PREVIOUS), RECOMMENDED on 3.5 and the balls 0, 1, 3, 6, 0. The older stages (Zip 95's world included) now use the five levels. Needs migration 0033 on the preview database (applied Dec 4).

Zip 130 (Overachiever award): no new names. The switch is ON in the preview (BUILDING_ON). The Tournament test page's "130" stages wrap older nights: zip130_night (Americano Round 3 on, $7 default: Standings shows the Overachiever list under the standings), zip130_end (every round in: Finalize, the End card list and Edit awards' winner pick), zip130_revealed (revealed 10 minutes ago: the Overachiever's name under the board, no money; History), zip130_off (the same with $0: nothing), zip130_doubles (Locked doubles mid pool play) and zip130_partner (Pick your partner semifinals): no list until an amount is set in Prizes. Round 3, "130: secondary reveal" (zip130_sr_only, zip130_sr_first, zip130_sr_second): every round in, Reveal standings 6 seconds after the tap, the Overachiever set at Finalize to a player who won nothing else / 1st place / 2nd place (the organizer's wins outside Vic's games turn into losses when he would finish 1st or 2nd, so both places have prizes); the button's note names the Overachiever and a player who won nothing. Round 5, "130: pick with no number" (zip130_sr_nonum): the same, the Finalize pick a player at 0 or below (the name, no pill). The old zip130_looks stage is gone. No migration.
Zip 169 (sign-up and verifying): no new names, no switch (nothing to turn on). The calm preview opens on the Tournament test page's "169: sign-up and verifying (start here)" stage (`zip169_start`, server/zip169Test.ts): The Cold Open in 2 weeks at $18, plus two upcoming games (next Tue and Thu, Parker, Rowan, Sage and Quinn in). View as Quinn (level kept, date set, off the list: Sign up adds him unpaid and opens Pay Entry at once), Wren (new: Step 1 of 2, Step 2 of 2, Pay later), Vic (on the list, unpaid: Lock in), Zoe (an I paid 1 minute old at the seed: Verifying payment with Didn’t pay? for 5 minutes), Reese (an I paid 10 minutes old: Verifying, no link), Parker (locked in and paid). Games: Parker verifying with the link, Sage verifying without it (Alex gets two Check cards), Rowan Pay (blue). The 5 minute window starts at the seed, so tap the stage again on the test page (or tap Pay and Open Venmo as Vic) to see the link. `zip169_big` is the same people with the night 3 days away (the big card: Verifying hides Who’s in and Drop out; Parker has the outlined Locked in). `npm run db:seed:preview -- --zip141` builds the older default (Zip 133/141 games). No migration.

Zip 186 (Venmo card): new fake sender Dana Fake (no player), no switch. Needs migration 0042. `npm run db:seed:preview -- --zip186` opens on stage `zip186_v1` (server/zip186Test.ts); every payment goes through the real email door. `/admin?step=v1` one marked, one not; `v2` a likely one; `v3` "Always ignore Dana"; `v4` two games in one payment, the only two Parker owed; `v5` random money (no Home card); `v6` $28 and three $14 games owed (each pair is listed). `npm run db:seed:preview -- --zip183` builds the old start instead.

Zip 182 (second payment, X on every phone, names, whose credit): no new names, no switch. Needs migration 0040. The calm preview opens on stage `zip182_start` (server/zip182Test.ts): Zip 133's games, a second $14 from Parker on admin Home, and today's game finalized with guests (View as Parker and Rowan). `npm run db:seed:preview -- --zip179` builds Zip 179's start instead.

Zip 179 (guests, up to 3): no new names, no switch, no migration. The calm preview opens on Zip 133's three games (stage `zip133_org_guest`, now "179: guests (start here)"). `npm run db:seed:preview -- --zip172` builds Zip 172's start instead.

Zip 172 (two courts): no new names, no switch. Needs migration 0037 on the preview database. The calm preview opens on the Tournament test page's "172: two courts (start here)" stage (`zip172_start`, server/zip172Test.ts): game 1 tonight (or tomorrow 7 PM when it is late) is booked with 2 courts, Courts 15+16 and 8 in (Alex, Vic, Wren, Zoe, Quinn, Rowan, Parker, Reese; Parker and Rowan paid). View as Vic, Drop out: 8 to 7, and admin Home shows the Telegram it would send in a dashed box (never sent). Game 2 in 2 days has 2 courts, no court numbers and 5 in (Alex, Sage, Christopher Vanderberg, Wren, Zoe): the cards say "2 courts", and View as Vic shows no "If 6 play" note. Tap the stage again to put both games back. `npm run db:seed:preview -- --zip169` builds Zip 169's start instead.

Zip 137 (Americano walkthrough): no new names. The Tournament test page's top list is 12 numbered stages (`zip137_s01` to `zip137_s12`) that walk ONE Americano night, "Americano Classic" ($20, early $18), in order: Create form, sign-ups open, the night before, Round 3, fast, behind, standings after Round 5, uneven games after Round 3, last round (standings hidden), reveal, End card, History. Every stage is the same night (one fixed id) and its seeded scores follow the Zip 135 ranking (total points, then point difference, then wins; per-game averages when games differ). Vic is the player to follow (1st at the end), Alex is the organizer. Older stages sit behind All tests. No migration.

Links (calm previews only; never on live): `/?as=Vic`, `/?as=Wren`, `/?as=Zoe`, `/?as=Quinn` and so on pick that name on the phone.
Not on the small preview: games with 11 or 12 in (there are only 10 names; the local browser tests still have them).

## The practice group
(Below: the OLDER big world, now only for the local browser tests.)


- Name on screen: **Pickleball (PREVIEW, fake data)**. If you ever see that
  name, you are on the practice copy.
- Organizer sign-in at `/admin` on the preview address: PIN `739514` (this line is the only place the PIN is written; the seed command and its test read it from here).
- Players: Organizer Orla (the organizer's own player) and 13 made-up players
  (Avery, Blake, Casey, Drew, Emery, Finley, Gray, Harper, Indy, Jordan, Kai, Lane, Morgan)
  with fake phone numbers (313) 555-0100 to 555-0113. Pick any name on the "Who are you?" screen.
- Games are placed around the day you seed, so they are always "this week" and "next week":

| Game (relative to the seed day) | State | What is in it |
| --- | --- | --- |
| Earlier Tue (about a week ago) | Played, Court booked, finalized | 5 played, $11 each, $3 credit back to Avery, Blake, Casey, Drew, Emery |
| Latest past game | Never booked, nobody answered yet | Gray, Harper, Kai, Jordan: shows "Did you guys play?" |
| Next game | **Court booked** | Orla in; Indy **paid** cash; Jordan **owes $14**; Avery used $3 credit and owes $11; Finley **paid with credit**; Kai tapped I paid, then dropped (a card waits for you on Home) |
| Then | **Waitlist** (court) | Blake, Drew, Emery in, each used $3 credit |
| Then | **Not booked**, "3 of 4 in" | Gray, Emery, Lane |
| Then | **Booked, 11 in** (was "full, 10 in, with a real standby") | Gray was the standby; Card cleanup (Zip 10) moved him in as a normal 11th player. Indy, Jordan, Finley paid; Morgan tapped I paid; the rest owe $14 |
| Then | **Canceled** ("Court closed") | Finley, Gray, Harper paid $14 and got it back as credit |
| Extra game "Late-fee test", 11 hours after the seed | **Booked**, already past its cancel-by (start minus 12 hours) | Jordan, Lane, Morgan, Kai in (Kai paid cash). Open the preview with `?latefees=on` as one of them and tap Drop out: it leaves 3, so they owe $14 unless someone takes the spot |
| Extra game "Fee split test", 10 hours after the seed | **Booked**, already past its cancel-by | Orla, Avery, Indy, Jordan, Lane, Morgan in (6); Indy, Lane, Morgan paid cash. Gear menu > Cancel session > No: each owes $9, the three who paid get $5 back as credit |
| Old "Test game" (Fri Oct 30 on a Wednesday seed) | Canceled early | Nobody in, no money, no venue charge: the one game that can be hidden (Money page rework). Games with money in them cannot be hidden |
| "Sunday run", "Monday run" (Nov 1 and 2) | Played, finalized | 4 each, all paid $14, court $48: two fully paid previous games |
| Extra game "Owes, one no number" (68 hours after the seed) | **Booked**, 5 in | Indy paid; Kai, Lane, Morgan owe $14 and have numbers; Reese owes $14 and has NO phone number saved (Text all skips Reese) |
| Extra game "Mixed payments" (20 hours after the seed) | **Booked**, 5 in | Lane and Morgan paid cash; Kai (Venmo saved) and Gray (no Venmo) owe $14. The Money rows and the Remind sheet use this one to show "Request" next to Mark paid. |
| Extra game "Fee split $11" (11.5 hours after the seed, or 10.5 if that time is taken) | **Canceled late, fee not waived** (fee split on) | 5 were in; Kai, Christopher Vanderberg and Jordan each owe **$11**; Lane and Morgan paid $14 and got $3 back as credit. A Venmo request from here must say $11. |
| Extra game "All paid" (44 hours after the seed) | **Booked**, 4 of 4 paid | Indy, Jordan, Morgan, Lane: everyone paid but not played yet, so it stays in the Games list (it moves to Previous games once finalized) |
| An extra 1.5 hour game, no note (7:30 to 9:00 PM Eastern, about 3 days after the seed) | **Booked**, 4 in, Short games on | Indy paid **$11** cash; Jordan, Kai and Finley owe **$11** (Zip 9). Every 2 hour game around it stays at $14 |
| Extra game, no note, 6:00 PM about 2 days after the seed (Zip 10) | **Booked, 1 in** | Kai: one ball and three empty circles |
| Extra game, no note, 5:30 PM about 4 days after the seed (Zip 10) | **Booked, 8 in** | Avery to Jordan (no one with credit left over); Avery and Blake paid |
| Extra game, no note, 5:00 PM about 9 days after the seed (Zip 10) | **Booked, 12 in** (the most one game can hold) | Orla and 11 more, including Reese and Christopher Vanderberg; Jordan and Indy paid. A 13th I'm in is refused plainly |
| Past game, no note, about 2 days after the earlier Tue (Zip 11; Wednesday or Thursday seeds only, like the old extras) | Played, Court booked, **not finalized** | 5 in (Indy, Jordan, Morgan, Gray, Finley), all paid $14: the organizer's **Finalize** card |
| Extra game, no note, about 5 days after the seed, moved from 7:00 to 7:30 PM (Zip 11) | **Booked, 3 in** | Indy, Jordan and Drew joined at 7:00 PM: each sees the moved-game card (Still in / Can't make it); the organizer card says Confirmed 0 of 3 |
| Extra game, no note, about 9 hours after the seed (Zip 11) | **Booked, 4 in** | Blake dropped inside the 12 hours (owed $14) and Christopher Vanderberg took the spot: Blake sees "You no longer owe $14" (Emery, Finley, Drew, Christopher Vanderberg in) |
| Two past games earlier THIS month, no note (Zip 13; only when they fit between the last past game and the seed) | Played, Court booked, **finalized** at $14 | Orla (the organizer) + Indy, Jordan, Kai; and Orla + Lane, Morgan, Gray; all paid $14. The organizer's "Spent" on the Players redo equals Money Totals "Your cost so far" ($30 + 2 x ($48 - $42) = $42 when nothing else this month is finalized) |
| Two extra games TONIGHT, no note (Zip 14; 5:00 PM and 9:30 PM Eastern when both are still ahead, else the next free slots that day) | **Booked**; the first on **Court 3**, the second with **no court** | Court 3 game: Indy paid cash, Jordan, Kai, Morgan owe. No-court game: Indy, Jordan, Christopher Vanderberg owe. Pick **Indy** to see both game day cards (Court 3 and Court TBD); every other game has no court |
| Three morning games in the 3 days before the seed (Zip 16; preview and `SEED_ZIP16=1` only), finalized AT the seed | Played, booked, finalized | Six more made-up players (Parker, Quinn, Rowan, Sage, Tatum, Uma; 313-555-0150 to 0155). Game 1 (6 played with Orla): $9, **$5 back to Parker**, Rowan, Sage, Tatum, Uma. Game 2 (5 played): $11, $3 back to Rowan, Sage, Tatum, Uma, so **Rowan sees one card "$8 back to your credit", 2 games**. Game 3: finalized at 5 played, Quinn then paid $11, reopened and redone with 4 played ($14; Uma did not play, $14 back as credit): **Quinn owes $3 more** |
| Everything after | Normal empty games | The site makes these by itself |

The three old extra games only exist when the two latest played games are about 5 days apart (a Wednesday or Thursday seed); a Sunday seed leaves them out.

- Venmo usernames are saved for Avery, Harper, Indy, Kai, Lane and Christopher Vanderberg; Jordan, Gray, Morgan and Reese have none (they show "no Venmo saved").
- Zip 11 alert states: **Casey** has a +$5 hand credit adjustment ("Thanks for bringing balls") and is in none of the games that need people, so Casey sees
  the Credit adjusted card and the Want in card stacked (Zip 53: every player who is not in the game sees the same Want in card; no day preference). **Gray** taps I'm in on a booked game to see the
  cash-out question. **Jordan** and **Kai** owe for several games ("You owe $N total"); **Gray** owes for one ("You owe $14 for ...").
- Money states: credit left over for **Casey ($8: $3 plus the Zip 11 +$5)**, **Lane ($3)**, **Morgan ($3)** and **Harper ($14)** (Lane's and Morgan's $3 come back from the
  canceled "Fee split $11" game); Casey and Harper are in no upcoming game so you can tap I'm in and watch credit apply; **Gray** has a
  **$14 cash-out pending** (Home card with the Venmo button, then Mark refunded);
  players who owe $14; a paid player.

## Switches on from the seed (PREVIEW SWITCHES RULE, Nov 4)

A preview behaves like live: the Settings > Feature switches rows that are ON for everyone on live are ON right after a seed, plus
the switch being built, with no `?something=on` link. The list is `PREVIEW_SWITCHES_ON` in `scripts/seed-preview-world.ts`
(Nov 4, as on live: New admin layout, Admin screens round 2 and 3, Ask for payment on every game, No Venmo? note, Moved-game notice,
Late drops owe $14, Player screen fixes, Pay sheet, Texts and alerts round 2, and Late-cancel fee split (switched on live Wed Nov 4); Money page rework (switched on live Thu Nov 5, about 9:00 AM); Instant taps, Adjust credit, Venmo request and Home collapse (live, Settings rows off, Zips 5 and 6), Tonight glow, Color cleanup and Simpler player cards (Zip 7, switched on live Fri Nov 6), Last call texts (Zip 8), Short games and Card time and buttons (Zip 9, on live), Card cleanup (Zip 10, on live), plus the one being built (Zip 11): Alert cards. The seed switches Card cleanup on the way the Settings row does, so the one waitlisted player (Gray) moves in, and no game has a waitlist). A game TONIGHT and a game TOMORROW (Eastern) always exist after a re-seed: the regular Tue/Thu game when there is one, else an extra game "Tonight test" (Booked, 3 in) or "Tomorrow test" (not booked, 2 in). The wrangler.toml switches are already "on" in `[env.preview.vars]`. Zip 12 (live since Sat Nov 7 with its rows off): Fewer database trips, Load games at once and Show last screen at once; being built (Zip 12 step C): Instant admin. Card cleanup: the live row was read ON with the read-only PIN after the Zip 12 deploy (Sat Nov 7), so the seed keeps it on (an earlier note here said it was not on live yet).
Since Zip 14 (Sun Nov 8, read on live with the read-only PIN right after the Zip 14 deploy): EVERY Settings row is ON on live, including Alert cards, Seat dots, the four speed rows and the three Zip 13 rows (the older notes here had some of them off), so the preview database gets them all (`OFF_ON_LIVE` is empty), plus the row being built: Game day card (`ZIP14_SWITCHES_ON`). `[env.preview.vars]` also has `GAME_DAY_TEST = "on"` (preview only, never production): open the preview once with `?gamedaytest=on` and that phone sees the next game's date as today; `?gamedaytest=off` ends it.
When Alex switches another row on (or off) on live, change that list too.
Since Zip 45 (Sat Nov 14): `[env.preview.vars]` lists only what reads differently when missing: `GO_LINKS`, `MOTION`, `MOTION_ADMIN`, `GAME_DAY_TEST`, `SECOND_CHANCE_TEST`, `PREVIEW_CALM`, `ACTING_FOR_OTHERS_PREVIEW`, `EXTENDED_TIME_PREVIEW`, `HOME_SCREEN_TIP_PREVIEW`, `CHRISTMAS_SKIN_PREVIEW` and `GAME_DAY_TEXT_PREVIEW` (11 lines, plus the read-only PIN secret = 12 of Cloudflare's 64). Every other switch's kill switch is allowed by having no line, exactly like live, so the PREVIEW SWITCHES RULE still holds with no `?something=on`: what turns a feature on is its Settings row in the seed. A new switch needs no line here unless the preview must differ from the default.
Since Zip 31 (Wed Nov 11): the row being built is Extended time (`extended_time_on` in `BUILDING_ON`). It was added to the live preview database with one INSERT (no re-seed: Zip 30's test rows stay), and `[env.preview.vars]` has `EXTENDED_TIME_PREVIEW = "on"` (preview only, never production) so the preview shows it even if another branch's re-seed drops the row. No names added: the scenario is the existing Thu Nov 12 8:00 PM game seen with Pretend it's Thu Nov 12, 10:00 PM. After another channel's re-seed (Wed Nov 11, about 2:17 PM, which dropped the row; the preview-only var keeps it on) that game is Alex, Parker, Vic and Christopher Vanderberg (4 in, as the mock): +30 min reads "3 others pay $3 each / You cover $3"; Vic has no credit (the owe alert, "$17 due" on Fri Nov 13 6:00 PM), Christopher Vanderberg ($8) and Parker ($19) see the blue credit alert. No one on the preview has credit below a share, so the part-credit alert is shown in `e2e/zip31.cjs` screenshots only.
Since Zip 42 (Fri Nov 13, about 10:30 PM): the row being built is Guest spot (`guest_spot_on` in `BUILDING_ON`), and migration `0021_guest_spot` was applied to `pickleball-preview` first (four empty columns on `session_players`). The CALM profile now keeps only this zip's two games (the Zip 35 Second Chance scene and the Zip 38 tonight and tomorrow player games are in the `--full` world): **"Guest test"** (the day after the seed, 7:30 PM, booked) and **"Guest paid"** (three days after, 7:00 PM, booked), each Rowan + Sam (guest), Parker and Christopher Vanderberg (4 in). Rowan owes $28 on the first and paid $28 on the second. No new names: Sam is only a first name on Rowan's seat, never a player. If another branch re-seeds the preview, the row may drop: `/admin?guestspot=on` still shows it on that phone. Round 2 (Sat Nov 14, about 1:00 AM): `0022_guest_spot_people` applied to `pickleball-preview`; "Guest test" also has Parker + Billy (guest), Parker's own $14 paid, Billy owing. Another channel had re-seeded the shared preview at 12:50 AM, so the two games were added back through the preview site's own buttons (no re-seed, nothing of theirs touched): Sat Nov 14 7:30 PM "Guest test" and Mon Nov 16 7:00 PM "Guest paid". The calm profile now keeps a kept game's 'cash' credit pairs ("paid $14 of $28"; they never change a pot). Round 3 (Sat Nov 14, about 12:30 PM): three late drop-out scenes, each Rowan + Sam (guest), added through the preview site's own buttons (no re-seed): Sat Nov 14 **5:30 PM "Late: 4 seats"** (Rowan + Sam, Parker, Christopher Vanderberg: Drop out owes $28), **6:00 PM "Late: host 4th"** (Parker, Christopher Vanderberg, Reese, then Rowan + Sam: owes $14) and **6:30 PM "Late: host 5th"** (Parker, Christopher Vanderberg, Reese, Sage, then Rowan + Sam: owes nothing). Their late window is open from the morning until each start. Late fees are on per phone: open `/?as=Rowan&latefees=on` once. A re-seed puts the same three scenes the next day at 5:30, 6:00 and 6:30 PM (no migration in round 3).
Since Zip 37 (Thu Nov 12): the rows being built are Home Screen tip and Game day text (`BUILDING_ON` in `scripts/preview-world-small.ts`), and `[env.preview.vars]` has `HOME_SCREEN_TIP_PREVIEW = "on"` and `GAME_DAY_TEXT_PREVIEW = "on"` (preview only, never production) so this preview shows both whatever the shared database's rows say. Fixed names only. **Parker** is the calmest player (his only extra card is the "$5 back" after-game card): open `/?as=Parker&hstip=now` on an iPhone in Safari (`hstip=now` stands in for 30 minutes passing; the word is removed from the address after it is used) and the tip card is the first card under the header; "Show me how" is the sheet. `/gt/preview` opens the game day text page for the next game (fake players, Messages opens with the words and the players' fake numbers; nothing sends).
Since Zip 35 (Wed Nov 11): the row being built is Tap guard fix (`tap_guard_fix_on` in `BUILDING_ON` in `scripts/preview-world-small.ts`; it is on in the seed, so the preview needs no link, and the kill switch allows it: since Zip 45 that is by having no `TAP_GUARD_FIX` line, which reads the same as `"on"`). Booking hours was already on here. New scene, no new names: the Second Chance game day also has a game at **8:00 PM to 10:00 PM** (the last start that fits the venue hours, "near closing time") canceled the night before with **Alex, Rowan and Sage** in and nobody paid (so no money or credit moves on it). Open `/admin?noontest=on` (the link Alex is given): the FIRST thing on Home is the card "Tue 8:00 PM was 1 short" with Book a court; tap it, then the Reopen picker ends at 8:00 PM (nothing later fits). The default seed is the CALM profile (see the top of this file): no "haven't paid" piles, no credit chips, no cash-out cards, the empty regular games are hidden from the organizer's lists, and `--full` brings the whole world back. To try the fast-tap fix: Money > a game that can be hidden ("Test game") > **Hide from list** then **Hide it** quickly; the switch row Settings > Feature switches > **Tap guard fix** (top row) turns it off for comparison.
Since Zip 34 (Wed Nov 11): the row being built is Check-in pay line (`BUILDING_ON` in `scripts/preview-world-small.ts`; added to the live preview database with one INSERT, no re-seed, no new names). Open the gear menu on a Booked game > **Text the group** > **Check-in**: "Mixed payments" (4 in, Vic and Wren owe) shows the pay line, "All paid" (4 of 4 paid) shows the plain words. Both use only the fixed names.
Since Zip 32 (Wed Nov 11): the row being built is Players sheet redo (`BUILDING_ON` in `scripts/preview-world-small.ts`; it is on in the seed, so the preview needs no link). The scene uses only the fixed names: **game 1** (the next Booked game) has Alex in, Parker paid (his own I paid, so the sheet says "Marked paid by Parker"), Vic and Christopher Vanderberg owing, and **Reese declined** (the grey "Reese declined" line and a Reese chip to give the spot back; one `decline` call added to the seed, no new name); **game 4** (Booked, 8 in) is the 7-row case. Tap the money cell ("1 of 3") on the first Thursday card.
Since Zip 30 (Tue Nov 10, fixed Wed Nov 11): the row being built is Acting for others (`BUILDING_ON` in `scripts/preview-world-small.ts`), and migration `0018_phone_tag` was applied to `pickleball-preview` first (one nullable column and one small index; no fake data changed, no names added). The preview database is shared: another channel's re-seed at 12:27 AM Wed Nov 11 dropped the row, so `[env.preview.vars]` also has `ACTING_FOR_OTHERS_PREVIEW = "on"` (preview only): this zip's preview shows the feature whatever the row says. The seed makes no phone codes: the card starts empty. To see it, use a phone or a private window that is NOT signed in as the organizer (the organizer's phone is never recorded) and keep the SAME window open the whole time (a new private window is a new phone): pick **Parker**, tap I'm in on a game, then Not you? > **Sage** > I'm in on another game. Admin Home shows "Parker signed up for Sage"; History says "(from Parker's phone)". (Drop out holds for 5 seconds so Undo can take it back: an I'm in right after it cancels the drop, and nothing reaches the site.)
Since Zip 24 (Mon Nov 9): the row being built is Booking hours (`BUILDING_ON` in `scripts/preview-world-small.ts`, with Totals refresh). It is added to the live preview database with one INSERT (no re-seed). Add game and Edit game show the tap-to-pick times with no link needed; Game day card is already on, so the Court box shows.
Since Zip 23 (Mon Nov 9): the row being built is Totals refresh (`BUILDING_ON` in `scripts/preview-world-small.ts`, with Unpaid nudge). It was added to the live preview database with one INSERT (no re-seed). Money > Totals shows the new look with no link needed.
Since Zip 17 (Sun Nov 8): the preview database is the small world ("The fixed names" above); the row being built is Unpaid nudge (`BUILDING_ON` in `scripts/preview-world-small.ts`). Vic, Wren and Zoe owe for 1, 2 and 3 past games (7:00 AM games on three days in a row, finalized at $14).
Since Zip 16 (Sun Nov 8): the row being built is After-game cards (`ZIP16_SWITCHES_ON`); Game day card and Second Chance stay on the preview as before. Calm previews show the after-game card and the owe card when it owes more after Finalize (everything else behind `?alerts=all`). Preview only: open `/?as=Parker` (or Rowan, Quinn) and that phone picks that fake name, the same as tapping it on Who are you? (the server says "preview" only where `PREVIEW_CALM` is set, so the link does nothing on live). The cards last 7 days after the seed; re-seed after that.
Since Zip 15 (Sun Nov 8): the row being built is Second Chance (`ZIP15_SWITCHES_ON`), and `[env.preview.vars]` has `SECOND_CHANCE_TEST = "on"` (preview only, never production): open `/admin?noontest=on` once and that phone sees the Second Chance cards as if it were noon on game day (`?noontest=off` ends it), and the two Telegrams are a visible fake listed on Home ("Telegram (preview, not sent)"), never sent. Round 2 (Nov 8): the seed's game day is the next Tuesday or Thursday (not a holiday) whose only game is the regular one, still empty, so no other game takes a half hour in Reopen's time list: that regular 8:00 PM game, Not booked, canceled the night before with 3 in (Organizer Orla, Harper who had paid $14 and now has it as credit, Gray with no Venmo), is the Second Chance card; 5:15 PM canceled the night before with 2 in (Orla, Blake): no card; 8:15 PM, Not booked, added that morning: Avery paid, Kai (Venmo saved) and Reese (no phone, no Venmo) owe. (No such day in six weeks: the first day with no game at all, with an extra game at 7:30 PM. The seed summary prints the day.) Calm previews: `PREVIEW_CALM = "on"` in `[env.preview.vars]` shows only the zip's own cards by default; `?alerts=all` shows every alert on that phone. The cancels go through the real site; only the two "canceled at" times and the 8:30 game's "made at" are set by hand, since the fake clock cannot run ahead. Re-seed once that game day has passed.


## Use it

1. Push your branch (anything but `main`) and deploy a preview:
   ```
   npm run deploy:preview
   ```
   (Zip 28: it builds, refuses a detached checkout and refuses `main`, and ships with `--branch <your branch name>`. The long form it runs is
   `npx wrangler pages deploy dist --project-name pickleball-club --branch some-branch-name`.) A `main` branch deploy is the LIVE site. Never use `--branch main` for a test.
2. Open the address it prints. Check the group name says **PREVIEW, fake data**.
3. Tap anything. Re-seed whenever it gets messy (below).

A quick proof you are on the practice copy: the group name says PREVIEW, fake data, and
the Settings > Alerts test button answers "Not connected" (there is no Telegram bot there).

## Re-seed (wipe and refill, one command)

```
npm run db:seed:preview
```

It takes about 10 seconds. It plays the fake group out on a throwaway copy of the
site on the computer (using the real site rules, so every number is honest), then
replaces everything in `pickleball-preview` with that. Your taps on previews are
erased, PIN lockouts are cleared, and the games are placed around today again.
Add `-- --dry-run` to build everything and run the checks without touching Cloudflare
(`npm run db:seed:preview -- --dry-run`).

Safety built into the command: it only talks to the database named
`pickleball-preview` with id `6f94e087-0596-4286-8945-647923b349a0`, it refuses if
that is the live id, and it refuses if the database holds a group that is not marked
"PREVIEW, fake data". It never reads live data.

Files: `scripts/seed-preview.ts` (the command), `scripts/seed-preview-world.ts` (the
fake world), `tests/preview-seed.test.ts` (proves the fake world passes the live health
checks and covers every state).

## When the real database changes (a new migration)

Status (Wed Nov 11, 2026): the preview database has `0018_phone_tag` (Zip 30) and `0019_extended_time` (Zip 31, applied Wed Nov 11 about noon Eastern; every new column empty, nothing filled); live has `0017_court`. Before that: the preview database and live both had migration `0017_court` (Zip 14, the court number `sessions.court`): the preview Sun Nov 8 about 12:00 AM, live Sun Nov 8 about 1:15 AM Eastern at the Zip 14 deploy. The seed fills it correctly because it is built by the real site code.

Previews share one practice database, so a new migration must reach it too, or a
preview of newer code will break:

```
npx wrangler d1 migrations apply pickleball-preview --remote --env preview
npm run db:seed:preview
```

(`--env preview` is needed: without it the command says it cannot find the database.
The live database gets its migration through the normal deploy steps; do the preview
one first, it is the practice run. `npx wrangler d1 migrations list pickleball-preview
--remote --env preview` shows what is waiting, and changes nothing.)

## How the safety was proven (Sun Nov 1, 2026, about 3:35 PM Eastern)

- Read-only row counts of the live database before and after a test tap on a preview
  were identical (all 16 tables).
- The test tap (Kai said "I'm in" on a game) appeared in `pickleball-preview` only.
- Cloudflare's own record of the preview deploy shows database `pickleball-preview` and
  no Telegram or clock secret. The preview's test-alert button answered "Not connected",
  and the clock endpoint answered "Not found" with no password and with a wrong one.
- Every other existing preview deploy (`preview-admin-audit`, `preview-admin-look`) also
  uses `pickleball-preview`. No preview deploy points at the live database.

## Undo

- **Put previews back the old way** (do not do this, it would point previews at real data): delete the `[env.preview]` block in
  `wrangler.toml` and the Preview database binding in the Cloudflare dashboard (Workers &
  Pages, pickleball-club, Settings, Bindings, Preview). Then previews would again share
  the live database. Do not do this.
- **Just wipe the taps:** re-seed (`npm run db:seed:preview`). That is the only approved way to reset it. Never delete it.
- **Delete one preview address:** Cloudflare dashboard, pickleball-club, Deployments,
  the three dots on that row, Delete.

Zip 49 (money fixes, Sun Nov 15, 2026): no new names, no migration. `npm run db:seed:preview` now opens CALM on Zip 49's three games (the Zip 42
guest games and late scenes are in `--full`): **"Late, 1 short"** (about 9 hours after the seed: Parker, Christopher Vanderberg, Reese, then Rowan +
Sam; Rowan tapped I paid $28, not confirmed: Drop out says $14, confirming the I paid then gives $14 back), **"Late, 2 short"** (about 30 minutes later:
Rowan + Sam, Parker, Christopher Vanderberg; Rowan tapped I paid $28: Drop out says $28; Sage tapping I'm in takes Sam's spot; confirming then gives
$14 back) and **"Text all"** (the next day at 7:00 PM: Rowan + Sam owe $28, Parker owes $14, Christopher Vanderberg paid: Text all asks for $14).
The two late games' late window is open from the seed until they start; to test later, re-seed. Zip 43's two venue cards stay on Home.
`node e2e/zip49.cjs` checks the same scenes locally.

Zip 51 (the last money edge cases, Mon Nov 16, 2026): no new names, no migration. `npm run db:seed:preview` now opens CALM on Zip 51's two games
(Zip 49's three are still built with `--zip49` for its own browser test, and everything with `--full`): **"Drop test"** (7:00 PM: Parker paid $14,
Quinn, Sage, Christopher Vanderberg; Parker's Drop out says "you still owe $14"; with that dialog open, Rowan taps I'm in on another phone; Parker's
Drop out then says "This just changed." and "your $14 comes back as credit") and **"Back in test"** (8:00 PM: Rowan,
Reese, Sage, Christopher Vanderberg; Reese drops out late and owes $14; Alex adds Reese back on the Players sheet). Both are today when the seed runs
before noon, else tomorrow: their late windows are open from 7:00 and 8:00 AM until they start. Zip 43's two venue cards stay on Home (moving a charge day in
Settings > Money now keeps them). `node e2e/zip51.cjs` checks the same scenes locally. Preview-only link (Zip 51, after Alex's first try): open the player page with
**?holdrefresh=on** and that phone stops refreshing by itself (a dashed note says so at the top), so an open Drop out dialog really goes old while
Rowan is added from the organizer page in another tab; **?holdrefresh=off** ends it. Two tabs in one browser are the same player, so never pick Rowan
on "Who are you?" in the second tab. Zip 51b (Money change note, ON in the preview): **"Note test"** at 7:30 PM the same day (Parker, Quinn, Sage,
Christopher Vanderberg; Parker already dropped out late and owes $14 when the seed runs after 7:30 AM that day). Add Rowan on the organizer's
Players sheet and Parker's screen opens on the amber note "Rowan took your spot. Your $14 is cleared." with Got it.

Zip 55 (Tournaments, piece 1, Tue Nov 17, 2026): no new names, migration `0023_tournaments` (three new tables, applied to `pickleball-preview`
first). `npm run db:seed:preview` now opens CALM on Zip 55 alone: no zip's games (only the empty regular games, hidden from the organizer's lists),
no payment, credit or cash-out piles, and the Venue charge alert row dated at the seed (so no charge-day card), with the **Tournaments** row on
(`BUILDING_ON`) and a fresh **"Winter Classic"** as right after Create: **Only me**, nobody on the list, every Tuesday to Friday of next month and
the first two weeks after offered (no Dec 24, 25, 31 or Jan 1), 8 players, 2 courts, 2 hours, 7:30 PM, $16 ticket, $14 credit.
- Organizer Home (PIN above): the dashed **Tournament test** row (preview builds only), then the tournament card (Levels, Pick the date).
- **Tournament test** (also Settings > Schedule): **Sign-up open** (Everyone; Parker 3.6+, Rowan 3.5, Sage 3.0, Christopher Vanderberg 3.0, Wren 3.2,
  Quinn 2.5 on the list; Vic, Zoe, Reese and Alex are not), **Date picked** (the same plus Zoe 2.7 and Reese 3.4, Sage set to 3.4 by the organizer,
  the third Thursday of next month picked: everyone on the list can make it; Vic is still not on the list), **No tournament** (to try Create).
  Each button also turns the Tournaments row back on (another branch's re-seed drops it). **View as**: each fixed name opens `/?as=Name` on this
  phone (real taps on the fake database), **Admin** goes back. Kai is not one of the fixed names, so the test page leaves Kai out.
- Alex's own player page (`/?as=Alex` on a phone signed in as the organizer) shows the "Only you can see this" strip while Only me; any other
  name sees nothing until Everyone.
- Locally: `npx vite-node scripts/load-small-local.ts -- <file> [ISO time] --calm --zip55`; `node e2e/zip55.cjs` checks the screens.

Zip 56 (Tournaments, piece 2: tickets, Tue Nov 17 to Wed Nov 18, 2026): no new names, migration `0024_tournament_tickets` (one new table,
`tournament_tickets`, and one new column, `tournaments.pay_by`; applied to `pickleball-preview` first). Alex's changes after testing piece 1:
picking the date opens tickets, the spots follow the players locked in (6 to 12, the smart plan; the waitlist starts after 12), a level is
picked once. `npm run db:seed:preview` now opens CALM on the **Winter Classic with the date picked for Everyone, so tickets are open**: 8 on the
list (Parker, Rowan, Sage, Christopher Vanderberg, Wren, Quinn, Zoe, Reese; Vic and Alex are not), Sage set to 3.4, the third Thursday of next
month picked, $16, Pay by two days before at 7:00 PM, nobody paid yet (6 spots: the plan for nobody locked in). Organizer Home shows the
tournament card (Tickets, the plan line, Your cost if it fills). `-- --zip55` builds piece 1's opening (Only me, nobody on the list).
- **Tournament test** stages (each in Locked doubles or Americano; real money rows on the fake database: a confirmed Venmo payment, or credit
  given first as a "Ticket stage credit" adjustment and then used, so the books read all zeros at every stage): **Sign-up open**, **Date
  picked, tickets open** (nobody paid), **Tickets open, 6 paid** (Parker, Rowan, Sage, Christopher Vanderberg, Wren, Quinn: 6 of 8; Vic, Zoe
  and Reese on the list with no ticket: Vic sees Lock my spot), **All locked in** (all 10 names, Alex's own $0 seat among them: 10 of 12),
  **7 locked in after Pay by** (the organizer's "7 locked in. Need 1 more or 1 less."), **Canceled** (6 paid, then the real Cancel: every paid
  ticket is credit; players on the list see the plain Canceled card), **Rescheduled** (6 paid, then the real Reschedule: tickets held,
  "Rescheduled. Pick your dates again"), **No tournament**. No stage shows the waitlist: it starts after 12 locked in and the preview has 10
  names (no names may be added). A new stage first takes out the last stage's ticket credit rows and its "Ticket stage credit" (the fake
  database only).
- Try it: on Home, the tournament's name opens its page (the Plan card). Then **View as Parker**: Lock my spot, the Pay sheet, I paid; back on
  Admin, the amber card "Parker tapped I paid ($16), not confirmed." with Paid. View as Parker again: Drop out, Yes: $16 back as credit.
- Locally: `npx vite-node scripts/load-small-local.ts -- <file> [ISO time] --calm --zip55 --zip56`; `node e2e/zip56.cjs` checks the screens.

Zip 60 (🎾60.formatvote, Wed Nov 18, 2026): no new names, migration `0025_format_vote` (two nullable columns: `tournaments.format_source` and
`tournament_signups.format_vote`; applied to `pickleball-preview` first). `npm run db:seed:preview` now opens CALM with the Tournaments row on and
**NO tournament open**, so Create tournament (Settings > Schedule) starts on "Let players vote". `-- --zip56` builds Zip 56's start (the Locked
doubles Winter Classic with the date picked), `-- --zip55` Zip 55's.
- **Tournament test** stages added (all on "The Cold Open", Everyone): **Format vote open** (Parker votes Locked doubles, Rowan Americano, Sage
  Either; Vic, Zoe, Reese and Alex are not on the list: view as Vic, Sign up), **Date locked, clear majority** (Americano wins; Vic sees the alert
  "Most players voted Americano."; Alex's card shows Locked 1, Americano 2, Either 2) and **Date locked, tie** (Locked 1, Americano 1, Either 2:
  the first tournament goes to Locked doubles; the alert says only the format). The date is locked by the real Pick date code.
- Try it (about 3 taps): Create a tournament (Settings > Schedule; the default is Let players vote), View as Vic and Sign up (the three format
  rows under the dates), as Alex Pick date and read the counts on the card, then View as Vic: the alert at the top of Home.
- Locally: `npx vite-node scripts/load-small-local.ts -- <file> [ISO time] --calm --zip55 --zip60`; `node e2e/zip60.cjs` checks the screens.

Zip 62 (🎾62.speed, Wed Nov 18, 2026): no new names, no migration, nothing looks different. `npm run db:seed:preview` still opens CALM with
the Tournaments row on and NO tournament open. **Tournament test** has one more stage at the top, **Speed check (like live)**: The Cold
Open as it is on live (Everyone, Let players vote with the vote open, 9 on the list with mixed votes: every fixed name but Alex). Try it
(about 3 taps): tap the stage, open the player page (`/?as=Vic`) twice: the second time the ticket card is on screen in the same moment as
the games, with no dark placeholder first; then Admin: "as of" goes away in about a second, as with the switch off.
- Locally: `node e2e/zip62.cjs` checks the same on the real built site (390, 360 and 320, light and dark); `tests/zip62-speed.test.ts` proves
  the database trips with the switch on equal the trips with it off at every stage, and that the answers are byte for byte the old ones.

Zip 63 (🎾63.tickets, Wed Nov 18, 2026): no new names, migration `0026_tournament_cap_16` (the two spot-cap triggers go from 12 to 16, nothing
else) applied to `pickleball-preview` first (Time Travel bookmark `00000184-00000000-00005127-c394affc1317f07175e875927d52e600` and an SQL export
taken before, kept outside git). `npm run db:seed:preview` now opens CALM on the Tournament test page's "Countdown: 2 days left" stage: Winter
Classic on Everyone, tickets open, 6 locked in (gold balls), Vic, Zoe and Reese on the list and unpaid, Pay by 7:00 PM two days after the seed.
View as Vic: the amber pay countdown first, then the card; organizer Home: Remind all unpaid (3 unpaid). `-- --zip60` builds Zip 60's start (no
tournament). The other countdown moments are one tap each on the Tournament test page, and its "Ball look" links draw 3 to 16 balls on Vic's
card (look only, this phone; the 10 names cannot make 12 to 16).


Zip 57 (🎾57.tourney3, teams and game day): `npm run db:seed:preview` now opens on game night with no teams yet: "The Cold Open", Locked
doubles, 8 locked in (Net Ninjas Vic and Wren, Dill With It Sage and Christopher Vanderberg, Kitchen Crew Rowan and Zoe, Third Shot Gang
Parker and Quinn; Alex and Reese not playing), tonight, started 10 minutes before the seed, courts 1 and 2. Organizer Home: "8 locked in.
Draft the teams." The night is relative to the seed, so a later visit taps Tournament test > "Game night, no teams yet" first (it puts the
night back to "started 10 minutes ago"). The other stages: Teams drafted, Teams published (two days before), Game 1, Mid-tournament (running
behind), All pool games done, Player backed out (odd count). 12 players cannot be made with the 10 names: the test page's "Pools look (12
players)" link draws the 12 players night as Vic from made-up rows (look only; the 6th team is "Kai + Guest").

Zip 61 (🎾61.americano, the Americano night): no new names, migration `0028_americano_scores` (three empty columns on `tournament_games`:
`score_a`, `score_b`, `claim_by`) applied to `pickleball-preview` first. `npm run db:seed:preview` now opens on the Americano night at Round 3:
"The Cold Open", Americano, all 10 names locked in (Alex's own $0 seat), courts 1 and 2, 2.5 hours of court time (6 rounds to 11, 2 sit each
round), tonight, Rounds 1 and 2 in (the other court's Round 2 score still waits for a Yes, 8 minutes: late, Confirm on the organizer's card),
Round 3 on both courts. The seats are drawn so Vic plays Rounds 1 to 3, sits Round 4 and plays 5 and 6 (as the pictures); who plays with whom
comes from the real schedule. The night is relative to the seed, so a later visit taps Tournament test > "Americano: Round 3 (start here)"
first. The other stages: Americano: before the night, Round 1, a break, after Round 5, switched from Locked doubles (9 locked in, Reese did not
pay). Zip 57's Locked doubles stages are still on the page.

Zip 77 (🎾77.reveal, Americano's hidden standings and the reveal): no new names, no migration. `npm run db:seed:preview` now opens on the
Americano night with every game in (zip77_allin): "The Cold Open", Americano, all 10 names, tonight, Vic first. View as Vic: no kicker, a thin
divider, "Final standings coming soon" with three bouncing balls, no Standings card. Organizer Home: Edit awards and Reveal standings (the
real End: the board then plays on every phone). The night is relative to the seed, so a later visit taps Tournament test > "Americano: all
games in" first. The other stages: Americano: last round (standings hidden), reveal running (as Vic: starts 6 seconds after the tap),
revealed (10 minutes ago: the final board once, then the standings, the ticker and You won The Cold Open).

Zip 81 (🎾81.venue hours, special venue hours): no new names, no migration. The Tournament test page has two stages at the top: **Venue hours:
winter set and holidays** (the venue's flyers: Winter hours Nov 23 2026 to Jan 31 2027, Mon to Sat 8 AM to 11 PM, Sun 8 AM to 7 PM;
Thanksgiving Thu Nov 26 8 AM to noon; Christmas Eve Thu Dec 24 8 AM to 2 PM; Christmas Fri Dec 25 Closed; New Year's Eve and New Year's Day
8 AM to 11 PM; and the Thu Nov 26 game at 8 to 10 PM, on the organizer's list) and **Venue hours: none** (normal hours only). Organizer Home on
the winter stage: two amber cards, "Thu Nov 26: the venue closes at noon." and "Thu Dec 24: the venue closes at 2 PM." (the preview's Thu Dec 24
game is at 8 PM too), each with Cancel game. Settings > Schedule > Special venue hours > Change: the list, Add special hours, Change normal hours.
- Locally: `node e2e/zip81.cjs` checks the screens (320/390/420, light and dark, the fake clock, the tournament's Change time).

## Zip 183 (Pickup tourney): `--zip183`

`npm run db:seed:preview -- --zip183` opens on step 1: one game with 8 in on 2 courts (Alex, Vic, Wren and her guest Sam, Zoe, Quinn, Rowan, Parker; Courts 5 and 6). The Tournament test page has the eight steps. Each is also a link: `/admin?step=1` to `/admin?step=8` (3b, 3c, 6a, 6b, 6c; 3c is a planned tournament's Draft teams), and `/admin?step=5&as=Vic` opens the step as that player. A step puts the same game back and plays the night up to its moment; any time of day works. The steps switch Booking hours off on the preview, so a late game raises no "venue closes" card. `--zip179` builds Zip 179's start.

## Zip 188 (Auto finalize): the default start

`npm run db:seed:preview` opens on step 188a. One game (id `00000188-...`), Alex, Parker, Rowan, Sage and Quinn in, all paid; Auto finalize on. The three steps are on the Tournament test page and are links: `/admin?step=188a` (ended an hour ago: the Finalize card), `/admin?step=188b` (two days ago, untouched: a preview has no clock, so the step runs the clock's own job on that game; the green card), `/admin?step=188c` (Parker's I paid waits). Each tap starts that game over; nothing else is touched.

## Zip 195 (Cleanup): the default start

`npm run db:seed:preview` opens on step 195a's game (its Venmo card comes with a tap on the step or its link); `-- --zip193` builds Zip 193's start. Two steps, both links: `/admin?step=195a` (yesterday's game, finalized cheaper with six in; Quinn never paid and "Quinn Fake" sent $14: the Venmo card with Apply; id `00000195-...`), `/admin?step=195b` (an Americano Pickup tourney in Round 4 that somebody just left: the night card offers Add a round; Sam, Wren's guest, has not paid). Each tap starts its own game over and puts the other step's away. Code: server/zip195Test.ts.

## Zip 193 (Admin alerts): `--zip193`

`npm run db:seed:preview` (with `-- --zip193`) opens on steps 193a and 193b together; `-- --zip188` builds Zip 188's start. The steps are on the Tournament test page and are links: `/admin?step=193a` (the made-up calendar has a game 30 minutes earlier, so the read moves it: the green card), `/admin?step=193b` (one game in 2 hours, id `00000193-...`: Alex, Parker, Rowan and Sage in, Rowan and Sage not paid, Quinn dropped late with $14 credit), `/admin?step=193c` (the next two games' days close at 9 PM: Edit, Cancel, Keep; step a puts the normal hours back). Only the fixed names; Vic, Wren and Zoe get nothing from step b.

## Zip 192 (Player screen tidy): `--zip192`

`npm run db:seed:preview -- --zip192`: no tournament; three players, one card each. Open each with `?alerts=all&as=<name>` (the calm preview hides alert cards without it). Parker: "Rowan took your spot". Wren: "You no longer owe $14". Zoe: the credit adjustment card (nothing owed, +$5).

## Zip 208 (Credit to next game): the default start

`npm run db:seed:preview` opens on three booked games (2, 3 and 5 days out), Alex in each, "Credit to next game" on. **Vic** has $3 on the first and is in the second ($14 due): drop the first and the second says $11 due. **Quinn** paid the first and is in the second: cancel the first and the second is Paid. **Rowan** is in all three with no credit: add $20 in Adjust credit and the first is Paid, the second has $6 on it.

## Zip 205 (the "~" on a time with no court): `--zip205`

`npm run db:seed:preview -- --zip205` opens on four games, Alex and Vic in each. View as **Vic**: tomorrow is booked (plain time); 2 days out, next week and Later (10:30 AM) are not booked ("~" before the time). Admin Home > the game's gear > Mark booked takes the "~" off. `-- --zip204` builds Zip 204's start.

## Zip 204 (Deadline notes): `--zip204`

`npm run db:seed:preview -- --zip204` opens on four games, all on Courts booked, Alex in each. View as **Vic**: tomorrow ("Pay or drop by 10:00 PM tonight"), 2 days out ("Pay or drop by tomorrow night"), 3 days out ("Pay by" the weekday). View as **Quinn**: paid, 2 days out ("Drop by tomorrow night"). View as **Rowan**: tonight with a guest, past the deadline ("you still owe $28"). Seed it before 10:00 PM, or tomorrow's note is already past its cutoff. `-- --zip200` builds Zip 200's start.


## Zip 211 (Money > Games across months): `--zip211`

`npm run db:seed:preview -- --zip211` opens on three games: one on the 20th of last month that **Quinn** still owes $14 for, one tomorrow and one on the 1st of next month (in 2 days when the 1st is more than a week out), Alex, Parker, Rowan and Sage in the last two, nobody paid. Admin > Money: the month lines name each month. `-- --zip208` builds Zip 208's start.

## Zip 212 (the 10 PM final call): `--zip212`

`npm run db:seed:preview -- --zip212` opens on one booked game tomorrow at 2:00 PM with Alex, Parker and Rowan in. Admin Home shows the final call it would send that night under "Telegram (preview, not sent)".

## Zip 215 (New admin Home): the default start

`npm run db:seed:preview` opens on four games, with every switch that is on on live plus "New admin Home". Tomorrow 1:00 PM: Court 13, the note "The OGs", Alex, Parker (paid), Quinn and Sage. Tomorrow 7:00 PM: canceled, "Holiday" (its gear has Edit cancel note). In 4 days: Court 1, **Reese** (no phone number saved) and Rowan, Alex out. In 6 days: 6 in, no court booked (Mark booked, Pickup tourney). When tomorrow is a holiday its hours are confirmed, so Undo hours shows. `-- --zip212` builds Zip 212's start.
