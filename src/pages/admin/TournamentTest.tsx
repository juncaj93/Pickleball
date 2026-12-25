// Zip 55, PREVIEW BUILDS ONLY: Settings > Schedule > "Tournament test". This file is built only into a preview (SettingsTab.tsx loads it behind
// `__PREVIEW_BUILD__`, which is false in every live build), and its server half (POST /api/admin/tournament-test, server/tournamentTest.ts)
// answers Not found anywhere but a preview. One button per stage puts the fake tournament back to that stage with the preview's fixed names;
// "View as" opens the player page as one of them (the preview's ?as=Name link: real taps on the fake database) or goes back to Admin.
import { useEffect, useState } from 'react';
import { api, storageSet } from '../../lib';
import { HISTORY_SEEN_KEY } from './historySeen';
import { Sheet, useToast } from '../../ui';
import type { AdminCtx } from '../Admin';
import { dayLong, oddSwitchSub, oddSwitchWords } from '../../../shared/tournament';
import { AlertCard } from '../../AlertCard';
import './tournament-admin.css';
import { NightCard } from './NightCard';
import type { NightModel } from './nightCardData';

const noop = () => undefined;

/**
 * Zip 83 (Alex, Nov 24; SITE_RULES "Tournament test list"): the page shows only the stages of the zip being tested. Every older stage, and the
 * older look tools (Ball look, Pools look), sit behind one small "All tests" link at the bottom. The next zip changes THIS_ZIP to its own.
 */
// Zip 137 (🎾137.walkthrough): only the 12 stages of the Americano walkthrough, in order (WALK below; Alex's rule: the page shows the zip being tested;
// 133, 131, 130, 123, 127 and 121 sit behind All tests).
/**
 * The Americano walkthrough: one night, start to finish, one tap per moment (server/zip137Test.ts). Each is an older stage reused, with the night
 * renamed Americano Classic and its seeded scores rewritten so every board follows the ranking (points per game, then point difference, then wins).
 * Zip 139: every Americano board shows PPG rows and tie lines; the night plans 5 even rounds (everyone plays 4).
 */
const WALK = [
  { stage: 'zip137_s01', label: 'Create form: Americano, $20, early $18', line: 'No tournament. Settings > Schedule > Create tournament: pick a January date (the 9th), Format Americano, Early price $18, Regular price $20, Early until 12/31, Who can see it: Only me. Open sign-up.' },
  { stage: 'zip137_s02', label: 'Sign-ups open: ticket, early price, Pay by', line: 'Five locked in, three signed up not paid, two out. View as Vic: Lock in $20 with $18 struck, “Save $2 for 23 more days”. View as Parker: locked in. Admin: Pay by Thu 7:00 PM, 3 unpaid. Americano was picked on Create: no format vote, and the ticket says Americano (no TBD).' },
  { stage: 'zip137_s03', label: 'Night before Round 1: schedule and who sits', line: 'Two days out, ten locked in. Admin Home: the Rounds panel, then All rounds (courts, partners, who sits each round). View as Vic: Your rounds, Round 4 a break. All levels are equal, so no balance to see.' },
  { stage: 'zip137_s04', label: 'Round 3 in progress: board hidden from players', line: 'Rounds 1 and 2 in, on pace. Admin: night card, then Standings (only you). View as Vic: Enter score, YOUR ROUNDS, no standings.' },
  { stage: 'zip137_s05', label: 'Running fast: Add a round for a bonus', line: 'Ahead of time. Admin Home: green “Ahead of time” with Add a round, tap it, Yes: the confirm first says “Some players will play one game more.” (the night is 5 even rounds), Yes: Round 6 joins on every phone (View as Vic).' },
  { stage: 'zip137_s06', label: 'Running behind: Time check offers shorter games', line: 'Rounds 1 and 2 took 26 minutes each. Admin Home: the amber Time check offers play to 7 from Round 4; Not now keeps games to 11.' },
  { stage: 'zip137_s07', label: 'Live standings after Round 4: uneven games', line: 'Admin: Standings. Round 5 playing; two players have not sat yet, so games differ. Each row shows points per game (“10.3 PPG”), no record. Rule line: “Ranked by points per game. Tiebreakers: point differential, then win percentage.”' },
  { stage: 'zip137_s08', label: 'Uneven games after Round 3: PPG decides', line: 'Admin: Standings. Some sat out a round, so a player with fewer total points can sit higher: the PPG beside each name shows why.' },
  { stage: 'zip137_s09', label: 'Last round on: standings hidden from players', line: 'Round 5 (the last) playing. View as Vic: Enter score, no Standings card, “Standings will be revealed at the end of the night.” Admin: Standings, new order.' },
  { stage: 'zip137_s10', label: 'Reveal running: as a player, then as organizer', line: 'The reveal starts 6 seconds after the tap. Tap View as Vic at once: the countdown, last place climbing to 1st. Then View as Alex (you, the organizer): the same board, no prize.' },
  { stage: 'zip137_s11', label: 'End card: PPG, a tie line, prizes', line: 'Every round in, everyone played 4. Admin Home: “Vic finished first”, End card standings in PPG; two rows show the same PPG, each with a small “+x.x diff” line (the tiebreaker). 1st and 2nd prizes, Overachiever “+X.X” (never 1st or 2nd). Edit awards, then Reveal standings.' },
  { stage: 'zip137_s12', label: 'History after the night: the new ranking note', line: 'Revealed 10 minutes ago. Admin: History > Tournaments > Americano Classic: ranking note, winner, standings in PPG with the same tie lines. View as Vic: Standings board (PPG, tie lines) and Overachiever.' },
] as const;
/** Zip 141 (🎾141.needs-count): the two wrong counts (server/zip141Test.ts; Zip 164: the green "needs N more" banner is gone, the Saturday game card's count and the sign-up circles remain). The walkthrough sits behind All tests now. */
const ZIP141 = [
  {
    stage: 'zip141_start',
    label: 'Both counts, the calm preview’s start',
    line: 'Saturday 12:00 PM has only Alex (auto-in); every game before it has 4. View as Vic: the Saturday game card shows Alex in with 1 filled ball. And “The Americano Classic” with nobody signed up: View as Vic or Alex, Sign up: every level shows an empty dashed circle.',
  },
  { stage: 'zip141_levels', label: 'Tournament sign-up with nobody signed up', line: 'The club has history (1 at 2.5, 3 at 3.0, 6 at 3.5) but nobody on this list. Sign up, step 1: all five circles empty. Sign up as Alex at 3.5, then View as Vic: one ball on 3.5 only.' },
] as const;
/** Zip 169 (🎾169.signup-verify): the sign-up flow, "Verifying payment" and the new buttons (server/zip169Test.ts). */
const ZIP169 = [
  {
    stage: 'zip169_start',
    label: '169: sign-up and verifying (start here)',
    line: 'The Cold Open in 2 weeks, $18. View as Quinn (level kept): Sign up adds him unpaid and opens Pay Entry. Wren (new): Sign up, step 1 of 2, Next, step 2 of 2, Pay later. Vic: Lock in. Zoe: Verifying payment with Didn’t pay?. Reese: Verifying, no link. Parker: locked in. Games (Tue, Thu): Parker verifying, Sage verifying with no link, Rowan Pay (blue).',
  },
  { stage: 'zip169_big', label: '169: the big card (night in 3 days)', line: 'The same people, the night 3 days away: the big card. Zoe and Reese: Verifying payment, no Who’s in or Drop out. Parker: the outlined Locked in button next to Who’s in and Drop out. Vic: Lock in.' },
] as const;
/** Zip 170 (🎾170.admin-card): the admin tournament card's counts, court line, Players button and list. */
const ZIP170 = [
  {
    stage: 'zip170_card',
    label: '170: admin card counts (start here)',
    line: 'Pay by day, the night tomorrow. Admin Home, open the tournament card: the court line is one short row (“N players · courts · hours · games each”, no money); the Players button is plain with gray words until everyone is in. Tap Players: “No ticket yet” holds the people the card counts as unpaid, and a third group, “Didn’t pick <date>”, holds two with the tag “No response” (not in the card’s numbers). Remind texts only the unpaid ones.',
  },
] as const;
/** Zip 172 (🎾172.two-courts): two 2-court games (server/zip172Test.ts). */
const ZIP172 = [
  {
    stage: 'zip172_start',
    label: '172: two courts (start here)',
    line: 'Two games with 2 courts. Tonight (or tomorrow 7:00 PM): Court 15+16, 8 in. View as Vic, Drop out: back on admin Home, the Telegram it would send (“… is down to 7. Cancel the second court and tell the group.”). In 2 days: 2 courts, no court numbers, 5 in: the cards say “2 courts”, no “If 6 play” note. Tap the stage again to put both back.',
  },
] as const;
/** Zip 179 (🎾179.guests): up to 3 guests, and a guest after paying. The same three games as Zip 133 (server/zip133Test.ts). */
const ZIP179 = [
  {
    stage: 'zip133_org_guest',
    label: '179: guests (start here)',
    line: 'Tomorrow 5:00 PM, Parker is Paid. Players > Parker’s three dots > Add a guest, up to 3: Paid $14 stays, and Parker’s own card shows Pay again. Two games that ended today: Finalize one, then Players > Parker’s three dots > Add a guest: that guest owes the final price. Alex can bring guests too (Alex’s three dots). Tap the stage again to put the games back.',
  },
] as const;
/** Zip 182 (🎾182.followups): server/zip182Test.ts. */
const ZIP182 = [
  {
    stage: 'zip182_start',
    label: '182: second payment, X, names (start here)',
    line: 'Admin Home: “$14.00 from Parker Fake”, Already paid, only an X. Tap any X: the card is gone on your other phone too (within 5 seconds, or on a reload). View as Parker: “$12 back to your credit”, $6 for you, $6 for Cam. View as Rowan: $6 for you, $6 for Kit, $14 for Lee (did not play). Who are you? is A to Z, Alex first. Tap the stage again to put it all back.',
  },
] as const;
/** Zip 186 (🎾186.venmo): server/zip186Test.ts. /admin?step=v1 runs step v1 from a link. */
const ZIP186 = [
  { stage: 'zip186_v1', no: 'v1', label: 'Venmo: one marked, one not', line: 'Settings, top: Parker’s payment marked by itself, Vic’s not. Tap either one. Home has Vic’s card.' },
  { stage: 'zip186_v2', no: 'v2', label: 'Venmo: a likely match', line: 'Settings: Rowan’s payment opens by itself with the one game it fits. The same on Home.' },
  { stage: 'zip186_v3', no: 'v3', label: 'Venmo: third time from a stranger', line: 'Dana was ignored twice. Now “Always ignore Dana” is offered, in Settings and on Home.' },
  { stage: 'zip186_v4', no: 'v4', label: 'Venmo: two games in one payment', line: 'Settings: Parker sent $28 for two games. Not pickleball, Undo ignore, then one Apply marks both games again.' },
  { stage: 'zip186_v5', no: 'v5', label: 'Venmo: random money', line: 'Dana sent $14 for pizza: no card on Home. In Settings it is Ignored; tap it and Apply to a game is still there.' },
  { stage: 'zip186_v6', no: 'v6', label: 'Venmo: $28, three games', line: 'Parker sent $28 and owes three $14 games: each pair is listed with its own Apply.' },
] as const;
/**
 * Zip 183 (🎾183.quick tourney): a whole Pickup tourney night in eight steps (server/zip183Test.ts), one game with 8 in on 2 courts. `no`: the
 * step's number. `open`: what opens by itself on Home after the tap. `as`: the player links under it. /admin?step=5 runs step 5 from a link,
 * /admin?step=5&as=Vic then opens Vic's page.
 */
const ZIP183 = [
  { stage: 'zip183_s1', no: '1', label: 'Gear menu on a game with 8 in', line: 'Home opens with the game’s gear open. Tap Pickup tourney to go through the whole night yourself.' },
  { stage: 'zip183_s2', no: '2', label: 'Setup screen', line: 'Playing, Format and Start. Leave someone out, change the format: Start only works when the count fits.' },
  { stage: 'zip183_s3', no: '3', label: 'Draft teams: Pick your partner', line: 'Ratings and team totals, highest total first. Tap a player, then another, to swap them. Zoe and Sam have no rating: 3.0. Start begins the night.' },
  { stage: 'zip183_s3b', no: '3b', label: 'Draft teams: Locked doubles', line: 'The same screen for Locked doubles.' },
  { stage: 'zip183_s3c', no: '3c', label: 'Draft teams: the real tournament', line: 'The Cold Open on Home: the same ratings, totals and order.' },
  { stage: 'zip183_s4', no: '4', label: 'Night started: schedule, who plays who', line: 'Americano, just started. Home: the night card, then All rounds.', as: ['Vic', 'Wren'] },
  { stage: 'zip183_s5', no: '5', label: 'Entering a score, Alex fixing one', line: 'Round 1 is in, Round 2 is on. As Vic: Enter score. As Admin: All rounds, tap a Round 1 game, fix it.', as: ['Vic', 'Parker'] },
  { stage: 'zip183_s6', no: '6a', label: 'Standings: Locked doubles, live', line: 'Four of six games in. Players see the standings the whole time.', as: ['Vic', 'Zoe'] },
  { stage: 'zip183_s6b', no: '6b', label: 'Standings: Americano, before the reveal', line: 'Every game is in. Players wait; you see the end card with Reveal standings. Tap it to run the reveal.', as: ['Vic'] },
  { stage: 'zip183_s6c', no: '6c', label: 'Standings: the Americano reveal', line: 'The reveal starts 6 seconds after this. Open Vic right away.', as: ['Vic'] },
  { stage: 'zip183_s7', no: '7', label: 'The end: what players see that night', line: 'Ended 5 minutes ago. The board opens once; after the X it is one row with a Standings button.', as: ['Vic', 'Quinn'] },
  { stage: 'zip183_s8', no: '8', label: 'Next day, and admin History', line: 'Last night’s Pickup tourney is gone from Vic’s page. As Admin: History, Tournaments, Pickup tourneys, tap it.', as: ['Vic'] },
] as const;
/** Zip 188 (🎾188.autofinal): a game that finalizes itself at noon (server/zip188Test.ts). /admin?step=188b runs step b from a link. */
const ZIP188 = [
  { stage: 'zip188_a', no: '188a', label: 'Right after the game', line: 'Home: the after-game card, as always. Untouched, it finalizes itself tomorrow at noon.' },
  { stage: 'zip188_b', no: '188b', label: 'Noon came, nobody tapped', line: 'The clock’s own job runs on a game from two days ago. Home: the green card with who got credit, and its X. History says it was automatic.' },
  { stage: 'zip188_c', no: '188c', label: 'An I paid is waiting', line: 'Parker’s I paid is not confirmed: the card says so, and noon waits for it.' },
] as const;
/** Zip 193 (🎾193.alerts): the shorter alerts and their X (server/zip193Test.ts). */
const ZIP193 = [
  { stage: 'zip193_a', no: '193a', label: 'Time fixed by itself', line: 'CourtReserve has a game 30 minutes earlier. Home: a green card with the new time and an X.' },
  { stage: 'zip193_b', no: '193b', label: 'Late drop and who hasn’t paid', line: 'A game in 2 hours. Home: Rowan and Sage haven’t paid, Quinn dropped late.' },
  { stage: 'zip193_c', no: '193c', label: 'Outside venue hours', line: 'Home: Edit, Cancel and Keep for each game.' },
] as const;
/** Zip 195 (🎾195.cleanup): a payment above the final price, and a player who leaves (server/zip195Test.ts). */
const ZIP195 = [
  { stage: 'zip195_a', no: '195a', label: 'Paid more than the final price', line: 'Home: Quinn sent $14 and owes less now. Apply, then Settings > Venmo: Not pickleball takes both back.' },
  { stage: 'zip195_b', no: '195b', label: 'Somebody left the Pickup tourney', line: 'Home: the night card offers Add a round. Edit players on that game: Sam’s line as Wren’s guest.' },
] as const;
const THIS_ZIP: readonly string[] = ZIP195.map((w) => w.stage);
const STEPS = [...ZIP195, ...ZIP193, ...ZIP188, ...ZIP186, ...ZIP183];
const isStep = (stage: string) => STEPS.some((s) => s.stage === stage);
/** After steps 1 to 3 the screen opens by itself: the game's gear, then Pickup tourney in it. */
async function openQuickStep(game: string, what: string) {
  const find = async (sel: string) => {
    for (let i = 0; i < 40; i++) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el) return el;
      await new Promise((r) => setTimeout(r, 75));
    }
    return null;
  };
  if (what === 'teams') return void (await find('[data-qt-choose]'))?.click();
  const gear = await find(`[data-game-gear="${game}"]`);
  gear?.scrollIntoView({ block: 'center' });
  await new Promise((r) => setTimeout(r, 150));
  gear?.click();
  if (what === 'setup') (await find('[data-menu-quick]'))?.click();
}

/**
 * Zip 88: picture 2's moment as a LOOK (that page only): Court 1 started a Round 4 game early while Court 2 still plays Round 3 at Play to 9.
 * Rolling courts start a round early only when a later game's 4 players are all free, which the fair 10-player schedule never allows (it happens
 * on 11 to 16 player nights, and on Locked doubles groups nights); the preview has 10 names, so the card is drawn here with the real component.
 */
const EARLY_LOOK: NightModel = {
  kind: 'americano',
  style: 'Americano · 12 players',
  bars: [1, 2, 3, 4, 5, 6].map((n) => ({ key: `r${n}`, label: `RD${n}`, state: n < 3 ? 'done' : n === 3 ? 'now' : n === 4 ? 'early' : 'later', rounds: [n] })),
  boxes: [
    { num: 7, court: 1, where: 'Court 1', playTo: 11, pill: { text: 'RD4', tone: 'purple' }, status: 'playing', a: 'Parker + Zoe', b: 'Quinn + Reese', scoreA: null, scoreB: null, winner: null },
    { num: 6, court: 2, where: 'Court 2', playTo: 9, pill: { text: 'RD3', tone: 'green' }, status: 'playing', a: 'Sage + Vic', b: 'Alex + Rowan', scoreA: null, scoreB: null, winner: null },
  ],
  inCount: 0,
  sitting: ['Wren', 'Christopher V.'],
  late: [],
  lateChoices: [],
  allIn: false,
};

const STAGES = [
  ...ZIP195,
  ...ZIP193,
  ...ZIP188,
  ...ZIP186,
  ...ZIP183,
  ...ZIP182,
  ...ZIP179,
  ...ZIP172,
  ...ZIP169,
  ...ZIP170,
  ...ZIP141,
  ...WALK,
  // Zip 130 (🎾130.overachiever): the Overachiever award (Settings > Feature switches > Overachiever award, ON in the preview).
  { stage: 'zip130_sr_only', label: '130: secondary reveal: only the award', line: 'The reveal starts 6 seconds after the tap. View as anyone in the night: the board, then "And the Overachiever is..." and the name.' },
  { stage: 'zip130_sr_first', label: '130: secondary reveal: 1st place too', line: 'The same, the Overachiever is 1st place: three prize cards on their Home after it.' },
  { stage: 'zip130_sr_second', label: '130: secondary reveal: 2nd place too', line: 'The same, the Overachiever is 2nd place: two prize cards on their Home after it.' },
  { stage: 'zip130_sr_nonum', label: '130: pick with no number', line: 'The same, picked at Finalize with 0 or below: the name shows, no pill.' },
  {
    stage: 'zip130_night',
    label: '130: Overachiever standings',
    line: 'Americano, Round 3 on. Home: tap Standings on the night card. Under the standings: Overachiever, every player best first, the top marked (never you). Score a game: the list moves. View as any player: nothing about it.',
  },
  {
    stage: 'zip130_end',
    label: '130: Finalize',
    line: 'Every round in. The End card: the Overachiever list and the award row. Edit awards: pick any player or Nobody (the computed one is ticked) and the amount. Reveal standings pays what you saved.',
  },
  { stage: 'zip130_revealed', label: '130: revealed', line: 'Revealed 10 minutes ago. View as any player: the final board, the Overachiever’s name under it, no money. History > Tournaments > the night: the winner under Prizes.' },
  { stage: 'zip130_off', label: '130: award off ($0)', line: 'The same night with the award cleared before End. Nothing about it under the board, in History or the End rows, no money.' },
  { stage: 'zip130_doubles', label: '130: Locked doubles', line: 'Mid pool play. No Overachiever list under Standings (Locked doubles starts with none). Set it in Prizes or at Finalize.' },
  { stage: 'zip130_partner', label: '130: Pick your partner', line: 'Semifinals on. The same as Locked doubles: no list until an amount is set.' },
  // Zip 131 (🎾131.cleanup): one stage, what to tap for each item (server/zip121Test.ts zip131Start).
  {
    stage: 'zip131_start',
    label: '131: cleanup (start here)',
    line: 'You are in every game. Tonight at 8:00 PM (tomorrow once it is past 7:30) has Parker, Quinn and Vic in, not paid, on Court 4.',
    steps: [
      'Money, Games: tonight’s game is first. Mark paid for Parker, Quinn and Vic: it stays first until midnight.',
      'Home, tonight’s gear, Edit game, Start 7:30 PM, Save: the Moved sheet asks “Is the court booked for the new time?” (CourtReserve says 8:00 PM).',
      'Edit game again, Start 8:00 PM, Save: no question this time (the calendar already has 8:00 PM).',
      'Settings: every switch is on.',
      'For the late drop, tap “131: late drop” below and follow its steps.',
      'Earlier rounds: All tests, “116: venue money, The Cold Open played” (Money Dec $150 owed, no card for the night).',
    ],
  },
  {
    stage: 'zip131_late_drop',
    label: '131: late drop',
    line: 'The start-here picture, plus $3 of credit for Vic and a game today (a drop after 10:00 PM last night is late).',
    steps: [
      'View as Vic: Use credit ($14 less $3 = $11), then Drop out.',
      'Admin, open /admin?alerts=all: the Late drop card says Vic owes $11 unless someone takes the spot. “N hasn’t paid” lists Parker and Quinn only, and its Remind leaves Vic out.',
      'Money, Games, tonight: Vic’s row says late drop, owes $11, with Mark paid (if Vic pays you). Clear on the Late drop card works as before.',
    ],
  },
  // Zip 123 (🎾123.alerts cleanup): the two new admin Home cards (each stage turns the Alerts cleanup row on).
  {
    stage: 'zip123_done',
    label: '123: every score is in (start here)',
    line: 'Admin Home: "The Cold Open: every score is in" at the very top. Finish it scrolls to End tournament. Confirm winners and end there and the card is gone.',
  },
  {
    stage: 'zip123_prizes',
    label: '123: prizes over the ticket money',
    line: 'Tickets open, everyone paid; Parker was taken off (his $16 back as credit). Admin Home: "Prizes are more than the ticket money" at the very top. Change prizes opens the Prizes sheet. Nothing moves by itself.',
  },
  // Zip 127 (🎾127.five levels): five levels, the balls on the sign-up sheet, the newest Skills column on the five levels.
  {
    stage: 'zip127_signup',
    label: '127: five levels, the sign-up (start here)',
    line: 'Winter Classic sign-up is open. View as Vic (Rec higher): 3.5 already picked with RECOMMENDED, 3.0 keeps the gray PREVIOUS pill; six balls on 3.5, a dashed circle on 2.0 and 4.0, the key under the list; Next plays the level up (tap 3.0 first: none). Rowan (Rec lower): 3.0 picked, no level up. Sage (Rec equal) and Parker (no Rec): as before; Parker picks 4.0 for the level up.',
  },
  {
    stage: 'zip127_two',
    label: '127: Skills, 2 tournaments',
    line: 'History > Skills. The newest column on the five levels; the older one keeps what was recorded (3.2, 2.7, 3.6).',
  },
  {
    stage: 'zip127_five',
    label: '127: Skills, 5 tournaments',
    line: 'The same with 5 columns. Tap a name: the chart runs 2.0 to 4.0.',
  },
  // Zip 126 (🎾126.rec column): the Rec column on History > Skills, and the player's RECOMMENDED tag at sign-up.
  {
    stage: 'zip126_two',
    label: '126: Rec column, 2 tournaments (start here)',
    line: 'History > Skills. No Current column: the latest level is black, older ones gray. Rec on the far right: Vic 3.0 plain (same as his level), Sage 3.5 and Rowan 3.4 blue (different), a dash for the rest. Tap any Rec or dash: pick a level, Save, or Clear Rec.',
  },
  {
    stage: 'zip126_five',
    label: '126: Rec column, 5 tournaments',
    line: 'The same Recs with 5 tournament columns. The table opens at its right edge: the newest columns and Rec first.',
  },
  {
    stage: 'zip126_eight',
    label: '126: Rec column, 8 tournaments',
    line: 'The same Recs with 8 columns. Slide left for older ones; Player stays pinned.',
  },
  {
    stage: 'zip126_signup',
    label: '126: the player’s sign-up',
    line: 'Winter Classic sign-up is open. View as Vic: 3.0 picked, RECOMMENDED on 3.2 (his Rec). View as Rowan: 3.5 picked, RECOMMENDED on 3.4 (a lower Rec). View as Parker: no tag (his Rec is his level).',
  },
  // Zip 121 (🎾121.courtreserve): a FAKE CourtReserve calendar made from this preview's games (never the real link), read at once. The
  // Telegrams it would send show on Home in a dashed box, never sent. Each stage puts the games back as the first 121 stage found them.
  {
    stage: 'zip121_icons',
    label: '121: courtreserve, status icons',
    line: 'Home: a small badge on each date tile: the next game booked on the calendar (green check, green Court 4), the one after it not booked yet (blue hourglass, blue Book), games past the 14 days gray (gray hourglass, a faded "Opens 12/8"). Open a game: tile with the time and "2 HR" under it, then [0 of 4] [Court] [gear], the balls, the names. No Booked words, no In pill.',
  },
  { stage: 'zip121_created', label: '121: courtreserve, game made for you', line: 'A booking on a day with no game (7:00 PM, Court 6): the game is made, Booked, Court 6, you are in. No Telegram.' },
  { stage: 'zip121_fixtime', label: '121: courtreserve, Fix time', line: 'CourtReserve has the blue game 30 minutes earlier: the game moves by itself and Home shows a green "Time fixed to" card with an X (Zip 193).' },
  { stage: 'zip121_nocourt', label: '121: courtreserve, no court within 14 days', line: 'No court booked for the blue game: Cancel (the usual cancel), Keep (quiet until 3 days before), Remind me (back tomorrow).' },
  {
    stage: 'zip121_alerts',
    label: '121: courtreserve, vanished, two games, 3 courts, still booked',
    line: 'Four cards: Court is gone (Keep / Cancel game), Two bookings (one Cancel per booking), 3 courts booked (Cancel one), Court still booked on a canceled game. Each opens CourtReserve to cancel; nothing is canceled by itself.',
  },
  { stage: 'zip121_long', label: '121: courtreserve, tournament may run long', line: 'The Cold Open is booked until 15 minutes before its plan ends: “may run long” with Got it.' },
  { stage: 'zip121_broken', label: '121: courtreserve, broken calendar', line: 'The calendar reads, then answers with nothing for over an hour: every game keeps its status, and one “CourtReserve calendar can’t be read” (in the dashed box). A shorter outage sends nothing.' },
  {
    stage: 'zip121_autoin',
    label: '121: auto-in',
    line: 'You are in every upcoming game by yourself, hidden ones too (the line below checks it). A game with only your name counts as nobody in: no Finalize, Hide from list stays. No In or Out on the row or the card. Its gear: Out, keep court (the game and the court stay). Then the gear shows a small Back in.',
  },
  // Zip 125 (🎾125.tourney drilldown): History > Tournaments, tap one: standings, every game, prizes (organizer only, read only).
  {
    stage: 'zip125_history',
    label: '125: tournament history, tap one (start here)',
    line: 'Then History > Tournaments. Six finished: The Cold Open (Locked doubles, tonight, $14 each), Winter Classic (Pick your partner), Harvest Cup (Americano, $14 and $7), Turkey Trot (Americano, medals only, no prize money), and two old ones: Summer Slam (before scores were kept) and Spring Fling (before games were kept). Leaf Bash is hidden: not listed. Tap any row; Back to tournaments returns to the same spot.',
  },
  // Zip 119 (🎾119.late arrivals): Running late on the night card, Might be late before it. "View as" the name in each line.
  {
    stage: 'zip119_four_late',
    label: '119: late arrivals, 4 teams, one team late (start here)',
    line: 'Tonight, 4 teams, a few minutes in. Third Shot Gang (Parker, Quinn) is running late: Court 1 is gray, Waiting, Starts when they arrive. Court 2 plays. The amber line has They’re here and Not coming. Tap They’re here and their game goes on Court 1.',
  },
  {
    stage: 'zip119_five',
    label: '119: 5 teams, one team late',
    line: 'Tonight, 5 teams (Dink Dynasty, Reese and Alex, is the 5th). Third Shot Gang is late, so a later game moves up and both courts play. Nothing waits.',
  },
  {
    stage: 'zip119_am_late',
    label: '119: Americano, one player late',
    line: 'Americano tonight, Round 1. One player is running late (the amber line names them). Their game waits; the other court plays. View as that player: Your game waits for you.',
  },
  {
    stage: 'zip119_nudge',
    label: '119: still waiting after 15 minutes',
    line: 'Tonight, 4 teams. Third Shot Gang was marked late 15 minutes ago: the amber line adds “Still waiting. 15 min.” Only on your card. No texts, no pushes.',
  },
  {
    stage: 'zip119_maybe',
    label: '119: Might be late, before the night',
    line: '5 teams, published, two days from now. Teams card: Third Shot Gang is tagged Might be late and sits first. Tap another team’s chip: it sits Round 2. Tap again to take it off.',
  },
  {
    stage: 'zip119_players',
    label: '119: the players’ screens',
    line: 'The same night as the first 119 stage. View as Parker: Your game waits for you. View as Vic: Waiting on Third Shot Gang.',
  },
  // Zip 118 (🎾118.more games): The Cold Open's shape (5 teams, Locked doubles, 2 courts, 2.5 hours; 16 minute rounds: the semifinals built in).
  {
    stage: 'zip118_fast1',
    label: '118: Cold Open, fast night, first offer',
    line: 'Tonight, 10 minutes a round: Rounds 1 and 2 in, Round 3 well along. Your night card: “Ahead of time” and Add a round (one more round robin round, before the semifinals). Tap it: Yes adds it.',
  },
  {
    stage: 'zip118_fast2',
    label: '118: fast night, offered again',
    line: 'Rounds 1 to 5 in, one extra round already taken; the extra round (Round 6) well along. The offer comes again: Add a round. All rounds shows the extra rounds before the semifinals.',
  },
  {
    stage: 'zip118_fast3',
    label: '118: fast night, full now',
    line: 'Every round robin round in, two extra rounds taken. No third offer: each offer must still fit if the rest slowed to 20 minutes a game, and leave 25 minutes free. Nothing is ever added by itself.',
  },
  {
    stage: 'zip118_slow',
    label: '118: slow night (games take 20)',
    line: 'Round 1 still on both courts 22 minutes after the warm-up. The Time check asks for shorter games from Round 2 (Play to 9 or 7), before Round 1 is even scored. No offer.',
  },
  {
    stage: 'zip118_late',
    label: '118: a late score, then the pace',
    line: 'A fast night: Round 2’s Court 1 score came in 8 minutes late; the next game there (played meanwhile) was scored a minute later. Still ahead: Add a round shows, no Time check.',
  },
  {
    stage: 'zip118_nudge',
    label: '118: the score nudge (players)',
    line: 'Round 2’s Court 1 game has been on 18 minutes with no score. View as Rowan: the Enter score button is a little bigger with a soft ring that breathes. View as Vic on 118: fast night, first offer for the plain button.',
  },
  {
    stage: 'zip118_endtime',
    label: '118: end time with 8 players',
    line: 'Pay by day, 8 of 10 locked in, 7:30 to 10:00 PM on 2 courts. The card: “8 players fit in 2 hours, ends 9:30 PM. Saves about $24.” The gear, Time: the same line with Use (sets 7:30 to 9:30; Save confirms). Nothing changes by itself.',
  },
  // Zip 117 (🎾117.create tourney): Early price and Regular price on Create tournament; the admin header without the cup.
  {
    stage: 'zip117_create_on',
    label: '117: create, early bird on (start here)',
    line: 'No tournament, Early bird pricing on (as live). Settings > Schedule > Create tournament: Early price $18, Regular price $20, Early until (3 days before Pay by, 7:00 PM). Light some dates; Open sign-up. The gear then shows the same three.',
  },
  { stage: 'zip117_create_off', label: '117: create, early bird off', line: 'Early bird pricing off. Settings > Schedule > Create tournament as before: one box, Each player pays $16.' },
  {
    stage: 'zip117_bad',
    label: '117: create, a bad entry',
    line: 'Early bird on. Settings > Schedule > Create tournament: type an early price of $20 (or more), or pick the last day at 7:00 PM (later times are not offered). Open sign-up: a red line under the form, nothing saved.',
  },
  { stage: 'zip117_gear', label: '117: edit the prices later', line: 'Winter Classic made by Create with $18 / $20, nobody locked in. Home: the tournament’s gear: Ticket price, Early price, Early price until; change them, Save.' },
  { stage: 'zip117_before', label: '117: lock in before the early end', line: 'Early price ends in 3 days. View as Vic: Lock in · $20 $18 (struck), “Save $2 for 3 more days”; Lock in asks $18.' },
  { stage: 'zip117_after', label: '117: lock in after the early end', line: 'The early price ended 2 hours ago. View as Vic: Lock in · $20. View as Parker: locked in at $18, nothing new.' },
  { stage: 'zip117_header', label: '117: admin header', line: 'A champion exists. The admin header: View as, light/dark and the date, no cup. View as Vic: the cup is there.' },
  // Zip 116 (🎾116.venue money): The Cold Open's money in the month like any game; "Paid to the venue".
  {
    stage: 'zip116_cold_open',
    label: '116: venue money, The Cold Open played (start here)',
    line: 'The Cold Open played on the 1st (5 teams, 10 players, 2 courts, 7:30 to 10:00 PM, $18, 9 paid), ended. Courts charged on the 1st, last month marked paid. Home: no venue card. Money > Totals, this month: The Cold Open 2 courts · 2.5 hrs $120 in Owed to venue, its tickets 9 x $18 under Players paid, its prizes. Last month: Paid to the venue.',
  },
  {
    stage: 'zip116_mark_paid',
    label: '116: last month not marked paid yet',
    line: 'The same, but last month’s court charge is not marked paid: Home shows its card (regular games only). Money > last month says Owed to venue; tap Mark paid on Home and it says Paid to the venue.',
  },
  {
    stage: 'zip116_canceled',
    label: '116: The Cold Open canceled',
    line: 'The Cold Open canceled before the night (nobody paid). Money > this month: no tournament rows; Owed to venue is the membership and the games only. Home: no venue card.',
  },
  // Zip 115 (🎾115.partner): Pick your partner, one stage per picture's moment. "View as" the name in each line.
  {
    stage: 'zip115_signup',
    label: '115: partner, sign up (start here)',
    line: 'Sign up open, Pick your partner. View as Quinn: “Sage picked you as a partner” with Agree / Pick someone else; Sign up has 3 steps (level, partner, dates); pick 1 or 2 dates for the “Only 1 date picked” question. View as Wren: “Waiting on Parker”, Change. View as Vic: Find a partner (open players only, Send ask). Who’s in: Rowan + Zoe joined as Kitchen Crew.',
  },
  {
    stage: 'zip115_tickets',
    label: '115: partner, tickets open, Pairs',
    line: 'Tickets open a week out. Your card: Pairs “4 pairs · 2 waiting · 1 looking” and Text group. Pairs: strongest total first; tap Alex + Sage to Approve, tap Quinn + Christopher for Pair with someone else. View as Wren: “Parker said yes. You’re a team.” and Name your team; Who’s in with the pencil on your pill. View as Christopher: Quinn’s ask.',
  },
  {
    stage: 'zip115_gameday',
    label: '115: partner, game day, lock teams',
    line: 'Game day: 4 approved pairs, all paid, courts 15 and 16. Your card: Teams “Lock before …” (amber); tap it, then Lock teams. Then Start now.',
  },
  {
    stage: 'zip115_before',
    label: '115: partner night, before',
    line: '4 teams locked, two days out, 3 hours. View as Vic: Your rounds, Round 1 to 3, Round 4 the Rematch, then Semifinal and Final under the dotted line.',
  },
  { stage: 'zip115_round2', label: '115: partner night, Round 2 now', line: 'Tonight, Round 1 in. View as Vic: ROUND 2 OF 7, Round 2 blue with Enter score.' },
  { stage: 'zip115_rematch', label: '115: partner night, rematch now', line: 'Rounds 1 to 3 in. View as Vic: Round 4 is a Rematch (the card and the row say so).' },
  { stage: 'zip115_semis', label: '115: partner night, semifinals now', line: 'The round robin and the rematch in. View as Vic: SEMIFINAL, 1st v 4th on Court 15; as Parker, 2nd v 3rd.' },
  { stage: 'zip115_final', label: '115: partner night, Final and 3rd place', line: 'The semifinals in. View as Vic: the Final; as Rowan: 3rd place.' },
  { stage: 'zip115_break', label: '115: partner night, a break (5 teams)', line: '5 teams, Rounds 1 to 4 in. View as Wren: Round 5 is her Break (the dark break card, the Break row blue).' },
  { stage: 'zip115_pools8', label: '115: partner night, 8 teams in pools', line: '8 teams (16 players), two pools balanced by total, Round 2 now. View as Vic: Your rounds with Round rows and Breaks.' },
  { stage: 'zip115_done', label: '115: partner night, done', line: 'Every game in. Your card: the End card (Confirm winners), then Done.' },
  // Zip 114 (🎾114.downgrade): "Downgrade to normal night" in the tournament's gear. $18 tickets, the preview's names, a day with no game.
  {
    stage: 'zip114_five',
    label: '114: downgrade, 5 paid (start here)',
    line: 'Winter Classic, 5 locked in and paid $18 (Vic and Wren with credit, Rowan, Parker and Quinn by Venmo), 8 days out. Home: the tournament’s gear > Plans changed? > Downgrade to normal night. The confirm shows the game (7:30 to 9:30 PM, $14 each) and “Paid $18 · $4 back” for each; tap Downgrade. Then /?as=Vic: the notice on Home, the game card paid, $4 credit.',
  },
  {
    stage: 'zip114_unpaid',
    label: '114: downgrade, someone unpaid',
    line: 'The same, but Quinn never paid (“Not paid · owes $14”) and Reese signed up with $20 credit and no ticket (“Not paid · $14 from credit”). After the downgrade /?as=Quinn: in, $14 due; /?as=Reese: paid with credit, $6 left.',
  },
  {
    stage: 'zip114_drop_early',
    label: '114: drop out, early',
    line: 'Already downgraded, the game 3 days out. /?as=Vic: Drop out. The $14 comes back on top of the $4: $18 credit, the whole ticket.',
  },
  {
    stage: 'zip114_drop_late',
    label: '114: drop out, late',
    line: 'Already downgraded, the game 3 hours from now with 4 in (Vic, Wren, Rowan, Parker). /?as=Wren: Drop out leaves 3, so the regular late rule keeps the $14 on the game (the usual words and the usual Find a sub card). Wren keeps the $4.',
  },
  {
    stage: 'zip114_played',
    label: '114: all 5 played, finalize',
    line: 'Already downgraded, the game ended an hour ago, 5 in. Home: finalize it with everyone played: $11 each, so each paid player gets $3 more ($7 back in all from the $18 ticket).',
  },
  {
    stage: 'zip114_started',
    label: '114: night started, no button',
    line: 'A night that has started (106’s started night). Settings > Schedule > the tournament’s row opens its settings: Plans changed? has Reschedule and Cancel as before, no Downgrade.',
  },
  // Zip 113 (🎾113.cleanup): the Teams card that folds, and the polish items (each a wrapper over an older stage).
  {
    stage: 'zip113_teams_set',
    label: '113: Teams card folded (start here)',
    line: 'Teams published, before the night. Home: the Teams card is one line, “TEAMS · 4 teams · published” with Edit at the end. Tap it: the whole card as before (names, pencils, courts, Edit teams), Hide on its head folds it again. Leave and come back: folded again.',
  },
  {
    stage: 'zip113_teams_draft',
    label: '113: Teams still being set (open)',
    line: 'Teams drafted, not published. Home: Draft teams is open as always (Swap, Redo the draw, Publish teams); nothing folds while the teams are being set.',
  },
  {
    stage: 'zip113_also_now',
    label: '113: Also now line at big text',
    line: 'The Final is on. View as Vic, phone text at its largest: “ALSO NOW · COURT 2 · 3RD PLACE” wraps at a dot instead of being cut off at 320 px.',
  },
  {
    stage: 'zip113_team',
    label: '113: Your team and Your rounds at big text',
    line: 'Teams published. View as Vic at 320 px with larger text: Your team reads “Net Ninjas” whole (Edit name drops under it), Your rounds’ “vs Kitchen Crew” never splits inside a word.',
  },
  {
    stage: 'zip113_skills',
    label: '113: Skills sort',
    line: 'History > Skills: the Level / Improved / Name switch keeps “Improved” whole at 320 px and at larger text. Dates read “AUG”, or “AUG 3” and “AUG 17” for two in one month (Zip 93, unchanged).',
  },
  {
    stage: 'zip113_vote',
    label: '113: vote result before Pay by',
    line: 'Date set, style not final yet. View as Vic: the top card says “Most players voted … Style is set at Pay by.” above the ticket card’s “Tournament style TBD”, so the two no longer read as a contradiction.',
  },
  // Zip 112 (🎾112.break rows): Your rounds with the Break row, the break card, the header, the Final and 3rd place lines. 5 teams, 2 courts.
  {
    stage: 'zip112_before',
    label: '112: breaks, before the night (start here)',
    line: 'Locked doubles, 5 teams, published, 7:30 PM two days from now. View as Vic (Net Ninjas): Your rounds, Round 1 to 5 with Round 4 a soft gray Break (“Other teams are playing”), then under a dotted line Final · If you finish in the top 2 and 3rd place · If you finish 3rd or 4th. View as Reese (Dink Dynasty): the Break is Round 1.',
  },
  {
    stage: 'zip112_round2',
    label: '112: breaks, Round 2 now',
    line: 'Tonight, Round 1 in. View as Vic: the bar says ROUND 2 OF 6, Round 1 green with Won, Round 2 blue (the one blue row), Round 4 Break still gray. The card’s edge line shows beside every tinted row. View as Reese: his Break is over (gray), Round 2 is his game.',
  },
  {
    stage: 'zip112_round4',
    label: '112: breaks, Round 4 now (Vic on break)',
    line: 'Rounds 1 to 3 in. View as Vic: ROUND 4 OF 6, the dark card “Round 4 · Your break / On break until Round 5 / Round 5 is next: vs Dink Dynasty.” in the big card’s place, the Round 4 Break row blue, Round 5 white.',
  },
  {
    stage: 'zip112_round5',
    label: '112: breaks, Round 5 now (break over)',
    line: 'Rounds 1 to 4 in. View as Vic: ROUND 5 OF 6, the Break gray again with gray words, Round 5 blue with Enter score. View as Rowan (Kitchen Crew sits Round 5): his Break is the blue row now, the break card says “On break for the last round”.',
  },
  {
    stage: 'zip112_final',
    label: '112: breaks, Vic in the Final',
    line: 'The round robin in, Net Ninjas 4-0, Dill With It 3-1. View as Vic: FINAL in the bar, the Final card, Your rounds ends with one blue Final row (Court 1, vs Dill With It); no dotted block. View as Reese: 5th, the gray line “You are done for the night, thanks for playing”.',
  },
  {
    stage: 'zip112_third',
    label: '112: breaks, Vic plays for 3rd',
    line: 'The round robin in, Net Ninjas 2-2 in 3rd. View as Vic: 3RD PLACE in the bar, Your rounds ends with one blue 3rd place row (Court 2, vs Kitchen Crew).',
  },
  {
    stage: 'zip112_am_before',
    label: '112: Americano break, before',
    line: 'Americano two days from now. View as Vic: Your rounds, Round 4 a soft gray Break with “Other players are playing”, lined up like the other rows.',
  },
  {
    stage: 'zip112_am_break',
    label: '112: Americano break, now',
    line: 'Tonight, Rounds 1 to 3 in, Round 4 on, Vic sits. View as Vic: the dark break card, the Round 4 Break row blue, aligned with the rows (no rounded tinted box).',
  },
  {
    stage: 'zip112_am_after',
    label: '112: Americano break, after',
    line: 'Rounds 1 to 4 in. View as Vic: the Break row gray again (gray words), Round 5 blue.',
  },
  // Zip 111 (🎾111.check rule): one place for the green check on every tile; only today's game has a day word. View as Rowan.
  {
    stage: 'zip111_check_rule',
    label: '111: check rule',
    line: 'View as Rowan. THIS WEEK: he is in a game TODAY (before 5:00 PM), TONIGHT, tomorrow (its weekday, no strip) and one two days out; one more game this week he is not in. NEXT WEEK and LATER: one game each, he is in. The green check sits centered on the tile’s top right corner on every card, same spot as the plain one. No check on the game he is not in. Try light and dark, Christmas on and off. Use it Monday to Friday, before 4:00 PM for the TODAY card.',
  },
  // Zip 110 (🎾110.check fix): the green check on THIS WEEK cards, with and without the day word. View as Rowan.
  {
    stage: 'zip110_this_week',
    label: '110: this week cards',
    line: 'View as Rowan. THIS WEEK: he is in a game TODAY (before 5:00 PM), TONIGHT, TOMORROW and one two days out; one more game this week he is not in. The green check clears the word on the first three and sits centered on the tile’s corner on the plain one, like NEXT WEEK. No check on the game he is not in. Try light and dark, Christmas on and off. Use it Monday to Friday, before 4:00 PM for the TODAY card.',
  },
  // Zip 108 (🎾108.badges): the green number on the History tab. Each saves THIS phone's History last-seen time (server/tournamentTest.ts).
  {
    stage: 'zip108_new',
    label: '108: new activity',
    line: 'Vic, Wren and Zoe each tapped something in the last few minutes, after this phone last saw History; Alex marked Quinn paid (the organizer’s own, never counted). The History tab shows a green 3. Open History: it goes and stays gone.',
  },
  {
    stage: 'zip108_caught_up',
    label: '108: all caught up',
    line: 'The same four entries, but this phone saw History just now: no green number. History lists them under Viewed.',
  },
  // Zip 107 (🎾107.polish): Money says "all paid"; thin lines between weeks inside LATER.
  {
    stage: 'zip107_all_paid',
    label: '107: Money, all paid',
    line: 'The Cold Open in 2 days, all 10 locked in (Alex free, 9 tickets paid). The card’s Money button: green “+$42 · all paid”. Tap it: ONE block, “All 10 paid”: 9 tickets paid, Courts, Prizes “Not set”, You keep +$42. Set prizes and it follows.',
  },
  {
    stage: 'zip107_one_unpaid',
    label: '107: Money, one unpaid',
    line: 'As all paid, but Reese has not paid. Money: “+$42 if all pay”. Tap it: “Right now” and “If all 10 pay”, both blocks exactly as before.',
  },
  {
    stage: 'zip107_eleventh',
    label: '107: Money, an 11th joins unpaid',
    line: 'As all paid, then Indy signs up for the date and has not paid. Money goes back to “+$42 if all pay”; the sheet shows both blocks.',
  },
  {
    stage: 'zip107_weeks',
    label: '107: LATER over 3 weeks (View as Vic)',
    line: 'The Cold Open moves to the Monday of the week after next (its slim row is the first LATER row). Vic is in a game that week, the next and the one after; the middle week’s other game is canceled. View as Vic: a thin line (no words) between weeks inside LATER, none in THIS WEEK or NEXT WEEK, none above the first LATER row or below the last. Try My games, light and dark, Christmas on and off.',
  },
  // Zip 106 (🎾106.fair-pairs): fair Americano partners from the levels, and a night that never shuffles once it has started.
  {
    stage: 'zip106_before',
    label: '106: fair partners, before the night',
    line: 'Americano in two days, 10 paid, levels mixed (Parker 3.6+, Christopher V. and Rowan 3.5, Sage 3.4, Wren and Vic 3.2, Alex and Zoe 3.0, Quinn 2.7, Reese 2.5). Players > Levels: the levels. All rounds: strong partners weak, and the two teams in each game are close.',
  },
  {
    stage: 'zip106_started',
    label: '106: started, no score yet',
    line: 'Tonight, Round 1 just went on the courts, no score yet. Open All rounds, then change a level in Players > Levels (the pencil). All rounds stays exactly the same: the night is saved first, then the level.',
  },
  // Zip 97 (🎾97.real pace): regular games planned at 17 minutes (20 again since Zip 105), the extra round robin round until the playoffs, 6 players play Americano.
  {
    stage: 'zip97_ld_fast',
    label: '97: 8 Locked doubles, fast night, bonus until playoffs',
    line: '4 teams tonight on 2.5 hours (semifinals in the plan). Rounds 1 and 2 took about 13 minutes each; Round 3, the last planned round, is on the courts. The night card: “Ahead of time”, Add a round asks “Add a round? Are you sure?”. Yes adds RD4 (Round 1’s games again) before SEMIS. Before this zip no offer came this late.',
  },
  {
    stage: 'zip97_six',
    label: '97: 6 players switch to Americano',
    line: 'The Cold Open, 6 locked in, Pay by an hour ago, Locked doubles by vote. Your Home: the amber card “The Cold Open switched to Americano (6 players).” / “6 locked in. 6 players play Americano.” (the Telegram alert says the same). View as Parker: “Tournament style is now Americano.” on the date card.',
  },
  // Zip 95 (🎾95.level check): the Level check card after a tournament, and the next sign-up's RECOMMENDED level.
  {
    stage: 'zip95_check',
    label: '95: level check after a tournament',
    line: 'The Cold Open (Locked doubles) ended last night. Top of Home: “Level check · The Cold Open”, Vic “3.0 · won all 5 games” and Wren “3.0 · won 4 of 5, champion”. Rowan and Zoe went 3-2: not listed. Parker (4.0, the top) and you are never listed. Tap Yes on Vic: 3.5 is picked (4.0 next to it), then Save. Tap No on Wren. The card is gone.',
  },
  {
    stage: 'zip95_signup',
    label: '95: next sign-up with a recommendation',
    line: 'You said Yes, 3.5 for Vic (and No for Wren) after The Cold Open; Winter Classic is open. View as Vic, Sign up: 3.5 says Recommended and is already picked (Zip 127), 3.0 keeps the Previous pill. Next: the level up plays. View as Wren: no Recommended tag.',
  },
  // Zip 94 (🎾94.early bird): The Cold Open as an early bird night: $20 ticket, $18 early price, Early bird pricing on. View as Vic for the card.
  {
    stage: 'zip94_three',
    label: '94: early price, 3 days left',
    line: 'The Cold Open in 6 days, $20, early price $18 for 3 more days. View as Vic: “Lock in · $20 $18” (the $20 struck through) and “Save $2 for 3 more days” under the buttons. Tap Lock in: the Pay sheet asks $18. Your card’s gear: Early price $18, Early price until (fixed: players locked in).',
  },
  {
    stage: 'zip94_last',
    label: '94: early price, last day',
    line: 'The early price ends in about 9 hours. View as Vic: the line under the buttons is gold, “Save $2 for 9 more hours” (under an hour it counts minutes).',
  },
  {
    stage: 'zip94_over',
    label: '94: early price over',
    line: 'The early price ended 2 hours ago; Quinn locked in after it at $20. View as Vic: “Lock in · $20” and “Pay by <day> 7:00 PM”. The 5 who locked in early keep $18.',
  },
  {
    stage: 'zip94_mixed',
    label: '94: mixed $18 and $20 tickets (Money + Prizes)',
    line: '5 locked in at $18, Quinn and Reese at $20, Alex free, Vic and Zoe still to pay ($20 now), 10 expected. Money: tickets $170 if all pay (5 × $18 + 4 × $20), paid now $130. Prizes: “Tickets $170 − courts …”, the suggestion from those real numbers.',
  },
  // Zip 92 (🎾92.dry run fixes): the 12-player switch, the Locked doubles extra round, the slow night's Time check.
  {
    stage: 'zip92_court_time',
    label: '92: court time line',
    line: 'The Cold Open tomorrow, 7:30 to 10:00 PM on 2 courts, 8 of 10 locked in. Tap the card open: under the “2 courts · Locked doubles” line, the gray line “8 locked in: 9:30 is enough, you could cancel 30 min.” At 10 it says “10 locked in: 2 courts, 7:30 to 10 fits.” A suggestion only: nothing is booked or charged.',
  },
  {
    stage: 'zip92_twelve',
    label: '92: 12 and 14 players switch to Americano',
    line: 'The preview has 10 names, so the real switch runs at 9 here (Pay by an hour ago, Locked doubles by vote): Home shows the switched card; View as Parker: “Tournament style is now Americano.” Your card at 12 is drawn above with the same words the site sends (the Telegram alert too). 14 switches the same way (groups of three get only 2 games). 8, 10 and 16 stay Locked doubles.',
  },
  {
    stage: 'zip92_ld_round',
    label: '92: Locked doubles one more round offer',
    line: '4 teams tonight on 2.5 hours, the semifinals already in the plan, Round 1 in at 13 minutes. The night card: “Ahead of time”, Add a round asks “Add a round? Are you sure?”. Yes adds RD4 (Round 1’s games again) before SEMIS. Only one round per offer.',
  },
  {
    stage: 'zip92_slow',
    label: '92: slow night time check',
    line: 'Americano tonight, Rounds 1 and 2 took 26 minutes each, Round 3 is on both courts. The Time check suggests shorter games from Round 4 (never the round on the courts). Tap Not now: nothing else asks until Round 4 is being played.',
  },
  // Zip 90 (🎾90.prize reveal): the prize cards and the header.
  { stage: 'zip90_replay', label: 'Replay: medal and credit slam (start here)', line: 'View as Vic: two face-down cards, no medal by the name, no credit yet. Tap the left card: watch the medal fly in next to “Vic” and land (then the cup glows); tap the right: $14 lands in the credit spot between light/dark and the date. Come back here and pick this again to replay: it only turns the cards back face down (same night, same money).' },
  { stage: 'zip90_counts', label: 'Header: medal counts', line: 'Older finished tournaments only: Vic has 1 gold medal, Wren 2, Parker 3, Quinn 4 (one medal and “×4”), Sage 7 (“×7”). View as each: the medals by the name at the top (about 3 px after the name, bottoms lined up) and after their names on the game cards. The gold cup is on every header.' },
  { stage: 'zip90_ld', label: 'Prize: Locked doubles champs', line: 'Net Ninjas (Vic and Wren) won, $14 each. View as Vic: “Congrats, you and Wren won!” with two face-down cards; no medal by the name and no credit yet. Tap the left card: the medal slams onto the name, the cup glows. Tap the right: $14 slams into the credit. Nice ends it. Leave before Nice: the cards come back face down.' },
  { stage: 'zip90_am', label: 'Prize: Americano champion, no credit', line: 'Americano, Vic won, prizes $0 (medals only). View as Vic: “Congrats, you won!”, one card: the gold medal.' },
  { stage: 'zip90_second', label: 'Prize: runner-up', line: 'Locked doubles 2nd place pays $7 each. View as Parker (Third Shot Gang lost the Final): “Congrats on 2nd place!”, one card: $7 credit, no medal.' },
  { stage: 'zip90_header', label: 'Header: long names', line: 'Every prize already claimed; Christopher Vanderberg has a medal and $14 credit. View as Vic (not you? beside the name) and Christopher Vanderberg (not you? under it; on a small phone the name ends in “…” right before the medal).' },
  // Zip 104 (🎾104.directions): tournament day's Directions button.
  { stage: 'zip104_morning_ld', label: 'Tournament day: Locked doubles (start here)', line: 'Locked doubles today at 7:30 PM, teams published. View as Vic: the lime Directions button (with the arrow) where “Locked in” was, Who’s in and Drop out beside it. View as Reese (signed up, not paid): the card as before, no Directions.' },
  { stage: 'zip104_morning_am', label: 'Tournament day: Americano', line: 'Americano today at 7:30 PM, Your rounds under the card. View as Vic: the same lime Directions button.' },
  { stage: 'zip104_soon_ld', label: '20 min before: Locked doubles', line: 'The night view, 20 minutes before the start. View as Vic: one line “Games start in 19:59” ticking, a Directions button under it, the bouncing pickleballs on the right. Start now (Home) takes it away.' },
  { stage: 'zip104_soon_am', label: '20 min before: Americano', line: 'The same on an Americano night. View as Vic.' },
  { stage: 'zip104_before', label: 'The day before', line: 'Locked doubles tomorrow at 7:30 PM. View as Vic: “Locked in” as before, no Directions.' },
  { stage: 'zip104_standby', label: 'Tournament day: on standby', line: 'As the first, Reese on standby. View as Reese: the card as before, no Directions.' },
  // Zip 89 (🎾89.smart pacing): the bonus offer and what it adds.
  { stage: 'zip89_am_ahead', label: 'Pacing: Americano ahead (offer showing)', line: 'Americano tonight, Rounds 1 and 2 in at 14 minutes a round. Home: the night card’s green “Ahead of time” line with Add a round, above All rounds. Tap it: “Add a round? Are you sure?”, Yes: RD7 joins the bars, All rounds and every phone (View as Vic).' },
  { stage: 'zip89_ld_semis', label: 'Pacing: Locked doubles ahead (one more round)', line: '4 teams tonight, Round 1 in at 14 minutes. Zip 118: “Ahead of time”, Add a round adds one more round robin round first (the semifinals and a best of 3 are the last offers).' },
  { stage: 'zip89_bo3', label: 'Pacing: best-of-3 Final in play', line: 'Semifinals in, the Final is best of 3: Net Ninjas won Game 1 11 to 8. Home: “Final · G2” on a court beside 3rd place, “Best of 3 · G1 11–8 · G2 –” under it. Score Game 2 for Third Shot Gang to see Game 3 appear at 1-1; win it for Net Ninjas to see End tournament.' },
  { stage: 'zip89_break', label: 'Pacing: 5 min break (nobody sits)', line: '4 teams tonight, so nobody sits: Rounds 1 and 2 are in, Round 2 a minute ago. Home: “5 min break”, “Round 3 in 3:59” ticking, Skip break (puts Round 3 on both courts now). View as Vic: the same break card. Earlier, Round 1 shows “Warm up 5 to 10 min, then play.”' },
  // Zip 88 (🎾88.rolling courts): the night card (pictures 1 to 3) and a sitting player's phone.
  { stage: 'zip88_rd3', label: 'Night: Americano, both courts in RD3 (start here)', line: 'Picture 1. Tonight, Rounds 1 and 2 in; Court 1’s Round 3 game is in (11 to 7), Court 2 still playing. Home: the one night card: RD3 outlined, Court 1 Done (tap 11 – 7 to fix), Court 2 Playing with Score, Sitting with a ball each, All rounds, Standings, Pause and Player left (each asks first).' },
  { stage: 'zip88_early', label: 'Night: Americano, court 1 started RD4 early', line: 'Picture 2, drawn as a look below (10 players never start a round early: the fair schedule always has someone of the next game still on the other court). Home gets the picture 1 night.' },
  { stage: 'zip88_final', label: 'Night: Locked doubles at the Final', line: 'Picture 3. The Final and 3rd place on both courts at Play to 7 (yellow): FINAL outlined, Final and 3rd place pills, Score on each. Standings lists the teams with W-L and points.' },
  { stage: 'zip88_ready', label: 'Game day: ready to start now', line: 'Locked doubles tonight, starting about 2 hours from now, teams published, courts set. Home: the card’s pill is a green Start now. Tap it, Are you sure?, Yes: the night card takes over with 0 of 2 in. View as Vic first: Edit name is there until Net Ninjas’ first game has a score.' },
  { stage: 'zip88_soon', label: 'Player: 20 minutes before start', line: 'Americano tonight, starting 20 minutes from now. View as Vic: “Games start soon” with the bouncing pickleballs and “Starts in 20:00” ticking each second. On Home, Start now (the card’s pill) switches every phone to its games within one check.' },
  { stage: 'zip88_sitting', label: 'Night: player view while sitting', line: 'Rounds 1 to 3 in, Round 4 on, Vic sits. View as Vic: the break card and Currently playing with both courts. Enter Court 1’s score on Home: when Vic’s Round 5 game reaches a court, his phone shows it within one check (5 s).' },
  // Zip 87 (🎾87.card polish): the tournament card before the night, by time, and Prizes for both styles. Tap the card open on Home.
  { stage: 'zip87_early', label: 'Card: early payments (start here)', line: 'Pay by is the night before. Tickets soft green “6 of 10 locked in”, Remind plain with amber “4 haven’t paid”, Prizes “Not set yet”, Money green “+$42 if all pay”. The gear opens Change (Plans changed? at the bottom).' },
  { stage: 'zip87_payday', label: 'Card: Pay by day', line: 'The night is tomorrow and Pay by is today. Tickets “8 of 10 locked in”, Remind amber “2 left · due 7:00 PM” (11:30 PM when it is past 7:00 PM), the status line “pay by today”.' },
  { stage: 'zip87_past', label: 'Card: past Pay by', line: 'Pay by passed an hour ago, Quinn and Reese have not paid. Tickets “8 of 10 locked in”, Remind red “2 past due” (opens Messages), pill “2 unpaid”. (9 locked in would switch to Americano by the odd-count rule.)' },
  { stage: 'zip87_paid', label: 'Card: everyone paid', line: 'Everyone paid before game day. Tickets solid green “All 10 locked in”, Remind quiet “Everyone paid” (does nothing), pill “10 locked in”.' },
  { stage: 'zip87_gameday', label: 'Card: game day, prizes not set', line: 'The night is today (7:30 PM, later in the evening). TONIGHT on the tile, Game night is the step. Teams amber “Draft before 7:30 PM” (opens the draft above), Prizes amber “Set before tonight”.' },
  { stage: 'zip87_allset', label: 'Card: game day, all set', line: 'The 5 teams are published and the prizes are set. Teams soft green “5 teams set”, Prizes soft green “$14 each to winners”, Money “You keep +$14”.' },
  { stage: 'zip87_prizes', label: 'Prizes: both styles', line: 'Tap the card open, then Prizes. “Tickets $162 − courts $120 = $42 left”, Use these fills Locked doubles $14 / $0 (Costs $28, You keep +$14) and If Americano $14 / $7 (Costs $21, You keep +$21). Save, then Prizes shows “$14 each to winners”.' },
  // Zip 86 (🎾86.clean admin): the cleaner tournament card and game cards, the tournament row in the week lists.
  { stage: 'zip86_payments', label: 'Tournament card: payments (start here)', line: 'The Cold Open’s numbers: 6 of 8 locked in, 4 haven’t paid, 10 expected. Home: tap the card open: the 4 steps, Tue Dec 1 · 7:30 to 10:00 PM, Change, then Tickets, Remind, Prizes and Money. Money: 5 paid $90, courts $120, so far −$30; if all 10 pay +$14 after the suggested $28.' },
  { stage: 'zip86_home', label: 'Admin Home: booked tonight + not booked', line: 'A game tonight (tomorrow after 7:00 PM): Booked, you In, Parker, Sage and Christopher Vanderberg, 3 of 3 paid, Court 4. The next day: Not booked, Rowan only, Book (the court still needs booking). Tap Booked (it moves to Not booked, Undo in the toast) and In (it goes Out, Undo).' },
  { stage: 'zip86_next', label: 'Tournament next week (row, no button)', line: 'The Cold Open on next week’s Tuesday. View as Parker: the big card at the top and, under NEXT WEEK, the slim dark row with no button. Zip 99: when no game comes before it, the row is hidden (the big card says it).' },
  { stage: 'zip86_signup', label: 'Tournament in 2 weeks: Sign up', line: 'The Cold Open the week after next. View as Quinn (not on the list): the row under LATER has a lime Sign up; it opens the same Sign up sheet as the big card. Zip 99: games come before it, so the row stays.' },
  { stage: 'zip86_lockin', label: 'Tournament in 2 weeks: Lock in', line: 'The same night. View as Vic (on the list, not paid): the row has a lime Lock in; it runs the big card’s Lock in (credit first, then the Pay sheet).' },
  { stage: 'zip86_whosin', label: 'Tournament in 2 weeks: Who’s in', line: 'The same night. View as Parker (locked in): the row has a gray Who’s in; it opens the Who’s in sheet. Never Drop out on the row.' },
  // Zip 85 (🎾85.final fixes): the idle phone on the night, and Didn't pay after the night.
  { stage: 'zip85_idle', label: 'Americano: idle phone at the reveal', line: 'The last round is playing. Open a player’s Home on a phone (or View as Vic) and leave it untouched for 10 minutes or more, screen on. Then enter the last scores and tap Reveal standings: the board starts on time on that phone, then the cup and the winners ticker.' },
  { stage: 'zip85_owed', label: 'Didn’t pay after the night', line: 'Every round is in; Alex said Didn’t pay for Parker after the start. Parker stays in the night and owes $16: View as Parker shows the You owe card (Pay, I paid); Money > Games shows Tournament tickets with Mark paid. End tournament still works.' },
  // Zip 83 (🎾83.champions): the gold cup and the Champions wall. "History with tournaments" (below) has three past winners: the cup on every
  // header, the wall (The Cold Open's Vic and Wren reigning; Summer Slam's Vic and Spring Fling's Parker below).
  { stage: 'history', label: 'Champions: three past winners (start here)', line: 'The Cold Open ended tonight (Net Ninjas: Vic + Wren), plus Summer Slam (Vic) and Spring Fling (Parker). The gold cup sits left of light/dark here and on every player’s Home: tap it for Champions. Also History > Tournaments; Players > Vic: TOURNAMENTS (two medals).' },
  { stage: 'zip83_none', label: 'Champions: none', line: 'The Cold Open as on live, tickets open, nobody has won yet: no cup on any header (Home, View as Vic).' },
  // Zip 82 (🎾82.night admin): standings before the reveal, the scoreboards, suggested prizes, tap a medal. Also: Americano: Round 3 (start
  // here), Americano: last round in, Final done: End tournament, History with tournaments (below).
  { stage: 'zip82_tie', label: 'Tie game on (All games)', line: 'Three teams level, the wheel already spun: Game A is on, Game B up next. Home: All games shows Needs a score and the Game A card.' },
  // Zip 81 (🎾81.venue hours): special venue hours (no tournament).
  { stage: 'venue_winter', label: 'Venue hours: winter set and holidays (start here)', line: 'The flyers’ hours: Winter hours Nov 23 to Jan 31, Thanksgiving 8:00 AM to 12:00 PM, Christmas Eve, Christmas Closed, New Year’s Eve and Day. A game on Thu Nov 26 at 8:00 PM: Home shows “Thu Nov 26: the venue closes at noon.” with Cancel game. Settings > Schedule > Special venue hours > Change.' },
  { stage: 'venue_none', label: 'Venue hours: none', line: 'Normal hours only: no special entries, no amber card. Settings > Schedule > Special venue hours says None; Add special hours from there.' },
  // Zip 79 (🎾79.results skills): the results row (both styles; the row's time: the night and the whole next day) and the skills history.
  { stage: 'zip79_night', label: 'Results: the night after the reveal (start here)', line: 'Americano, revealed 30 minutes ago. View as Vic: the final board once (X closes it), then one row: The Cold Open and Standings, Your rounds under it. Tap Standings: the final board; X closes it.' },
  { stage: 'zip79_night_ld', label: 'Results: the night after End (Locked doubles)', line: 'Ended tonight by the real Confirm. View as Vic: the row with Your games under it. Standings lists the teams, Net Ninjas first with the gold medal. View as Reese (did not play): the row alone.' },
  { stage: 'zip79_next_day', label: 'Results: the day after', line: 'The same night, yesterday. View as Vic: the row alone at the top of Home, above THIS WEEK, until midnight tonight.' },
  { stage: 'zip79_next_day_ld', label: 'Results: the day after (Locked doubles)', line: 'The Locked doubles night, yesterday: the row alone at the top of Home; Standings lists the teams.' },
  { stage: 'zip79_gone', label: 'Results: two days after (gone)', line: 'The night two days ago: no row on Home. The winners ticker keeps its own week.' },
  { stage: 'zip79_skills', label: 'Skills history', line: 'Five finished tournaments over eight months. History > Skills: Most improved (Sage +0.7, Quinn +0.5, Wren +0.2), the Levels table (sort Level, Improved, Name). Tap a name: the trend.' },
  { stage: 'zip79_prev', label: 'Sign-up with a previous rating', line: 'Skills history plus Winter Classic, sign-up open. View as Vic, Sign up: 3.0 is picked, PREVIOUS. Pick 3.5 and tap Next: the level up, then the dates.' },
  // Zip 77 (🎾77.reveal): Americano's hidden standings and the standings reveal, on the 10 player Americano night (Vic sits Round 4).
  { stage: 'zip77_last', label: 'Americano: last round (standings hidden)', line: 'Tonight, Rounds 1 to 5 in, Round 6 on. View as Vic: no Standings card, “Standings will be revealed at the end of the night.” at the bottom. Home: the scores as before.' },
  { stage: 'zip77_allin', label: 'Americano: all games in', line: 'Every round in, Vic first. View as Vic: no kicker, a thin divider, “Final standings coming soon” with three bouncing balls. Home: Edit awards, then Reveal standings (it plays on every phone).' },
  { stage: 'zip77_running', label: 'Americano: reveal running (as Vic)', line: 'Revealed by the real button, starting 6 seconds after this tap. View as Vic right away: the countdown, then last place up to Vic in 1st with the gold medal. Open it on a second phone: the same frame.' },
  { stage: 'zip77_revealed', label: 'Americano: revealed', line: 'Revealed 10 minutes ago. View as Vic: the final board once (the X closes it), then the final standings, the ticker, You won The Cold Open and the medal.' },
  // Zip 74 (🎾74.polish): game night polish. The team name, the Final alert and the back out sheet use the stages below (Teams published,
  // Final, Time and Plan, Late drop).
  { stage: 'zip74_short', label: 'Play to 9 (start here)', line: 'Tonight, Game 1 in, and from Round 2 on games go to 9. View as Vic: the amber alert at the top (X hides it), Play to 9 points on the Up next card, Play to 9 on Games 2 and 3. Also: Final (Vic: You’re in the Final!), Teams published (Edit name), Time and Plan and Late drop (Parker: Drop out).' },
  // Zip 72 (🎾72.scores): scores in Locked doubles, one tie rule everywhere.
  { stage: 'zip72_scores', label: 'Scores in Locked doubles', line: 'Tonight, Game 1 on both courts, no scores yet. View as Vic: Enter score, the team names, Submit score (5 seconds to Undo). Then view as Parker: Lost 7–11, Standings −4 pts. Home: Fix on any game, two numbers, Save.' },
  { stage: 'zip72_circle', label: 'Three-way circle, settled by points', line: 'Every round robin game in. Kitchen Crew 3-0; the other three 1-2 in a circle, ranked by point difference (0, −2, −9 pts). No wheel: the Final is Kitchen Crew vs Net Ninjas.' },
  // Zip 71 (🎾71.teams): the first answer counts (no confirming) and Projected teams on the Levels card.
  { stage: 'zip71_taps', label: 'First score counts', line: 'Tonight, Game 1, no scores yet. View as Vic: Enter score (5 seconds to Undo). Then view as Wren or Parker: Game 1 is in, no buttons, nothing to answer. Home: Done, Fix.' },
  { stage: 'zip71_am', label: 'First score counts: Americano', line: 'Tonight, Round 1, no scores yet. View as Vic: Enter score, Submit. Then view as anyone in his game: the score is in, no Enter score, nothing to answer.' },
  { stage: 'zip71_teams', label: 'Projected teams', line: 'The pictures’ 8 on the list, the vote open. Home: open the card, Edit, then the last row of Levels: Projected teams. Change a level with the pencil: the open list follows.' },
  // Zip 70 (🎾70.time): The Cold Open as it is on live ($18, credits $0, 2 courts, 7:30 to 10:00 PM, a Tuesday a week or more out). The format above does not apply.
  { stage: 'zip70_start', label: 'Time and Plan (start here)', line: 'Like live: 6 locked in of 8, Vic and Zoe unpaid. Home: open the card: Time 7:30 to 10:00 PM, Plan 8 players, You make if it fills +$6. Tap Time (move the end, Save), tap Plan (Expect, Courts, Save). View as Vic: 7:30 PM / to 10:00 PM on the ticket.' },
  { stage: 'zip70_loss', label: 'Time and Plan: it would cost you', line: 'The same, 7:00 to 10:00 PM (3 hours): Your cost if it fills, in red, no minus.' },
  { stage: 'zip70_moved', label: 'Time moved (players’ card)', line: 'The end moved to 9:30 PM. View as Vic: The Cold Open now ends at 9:30 PM (was 10:00 PM), with an X; the ticket says to 9:30 PM.' },
  { stage: 'zip70_late', label: 'Late drop (8 locked in, Pay by passed)', line: 'Pay by an hour ago, 8 locked in. View as Parker, Drop out: no credit back unless someone takes your spot (two lines). Dropping keeps the $18 until someone pays for the spot.' },
  { stage: 'zip70_finalize', label: 'Finalize for 9', line: 'Sign-up open, 9 can make one date. As you: Edit, Pick the date, tap it: Time, Courts, Pay by, Americano for 9 and the money line.' },
  // Zip 58 (🎾58.tourney4): ties, the Final, End tournament and the records. "The Cold Open", Locked doubles, the four teams (Net Ninjas Vic and
  // Wren, Third Shot Gang Parker and Quinn, Kitchen Crew Rowan and Zoe, Dill With It Sage and Christopher), tonight. The format above does not apply.
  { stage: 'tie3', label: 'Dead-level tie among three teams', line: 'Kitchen Crew 3-0, the other three 1-2 in a circle, every game 11 to 7 (level on every rule: the last resort). Home: the wheel, tap it to spin (or view as Rowan). Then Game A and Game B to 5. View as Vic: Tied for the final, then Playoff.' },
  { stage: 'final_on', label: 'Final', line: 'The Final (Net Ninjas vs Third Shot Gang) and 3rd place on court 2. View as Vic: Enter score and Also now · Court 2 · 3rd place. His score is the result at once: Home shows End tournament.' },
  { stage: 'final_done', label: 'Final done: End tournament', line: 'Net Ninjas won the Final, Dill With It 3rd place. Home: Final is done, End tournament, Edit awards, Confirm winners and end.' },
  { stage: 'ended', label: 'Tournament ended', line: 'Ended by the real Confirm: Vic and Wren each have $14 credit and a medal. View as Vic: the ticker, You won The Cold Open, the medal by the name.' },
  // History with tournaments: the Zip 83 row at the top (its own row; also History > Tournaments, Players > Vic: TOURNAMENTS, Vic's two medals).
  { stage: 'am_done', label: 'Americano: last round in', line: 'Every round in, Vic first. Home: Round 6 is done, End tournament with 1st and 2nd place, Edit awards.' },
  // Zip 61 (🎾61.americano): the Americano night. "The Cold Open", Americano, all 10 names locked in, courts 1 and 2, 2.5 hours (6 rounds to 11,
  // 2 sit each round). Vic plays Rounds 1 to 3, sits Round 4, plays 5 and 6. The format above does not apply.
  { stage: 'am_round3', label: 'Americano: Round 3 (start here)', line: 'Tonight, Round 3 on both courts; every Round 2 score is in. View as Vic: Enter score, Submit (the motion, Undo). Then view as one of Vic’s opponents: the score is in, nothing to answer.' },
  { stage: 'am_before', label: 'Americano: before the night', line: 'Two days from now. View as Vic: the ticket, then Your rounds (Round 4 is a break).' },
  { stage: 'am_round1', label: 'Americano: Round 1', line: 'Tonight, started a minute ago, nothing entered. View as Vic: Round 1 with Enter score.' },
  { stage: 'am_break', label: 'Americano: a break', line: 'Rounds 1 to 3 in, Round 4 on. View as Vic: On break until Round 5, who else sits, every court under Currently playing.' },
  { stage: 'am_standings', label: 'Americano: after Round 5', line: 'Rounds 1 to 5 in, Round 6 on: the points table after Round 5. Home: the scores, Fix, Player left.' },
  { stage: 'am_switched', label: 'Americano: switched from Locked doubles', line: 'Locked doubles, 9 locked in after Pay by (Reese did not pay), two days from now: it switches to Americano. View as Vic: Tournament style is now Americano, and Your rounds.' },
  // Zip 57 (🎾57.tourney3): teams and game day. "The Cold Open", Locked doubles, 8 locked in: Net Ninjas (Vic, Wren), Dill With It (Sage,
  // Christopher), Kitchen Crew (Rowan, Zoe), Third Shot Gang (Parker, Quinn); courts 1 and 2. The format above does not apply.
  { stage: 'day_ready', label: 'Game night, no teams yet', line: 'Tonight, started 10 minutes ago, 8 locked in. Home: Draft teams, then Publish teams. View as Vic: Game 1 with Enter score. View as Parker: Game 1 is in, nothing to answer.' },
  { stage: 'teams_drafted', label: 'Teams drafted', line: 'The four teams drafted, not published (mock 15). Swap, rename a team, Redo the draw, Publish teams.' },
  { stage: 'teams_published', label: 'Teams published (two days before)', line: 'Published, the night two days from now. View as Vic: Your team, Your games with courts, All teams (mock 16).' },
  { stage: 'game1', label: 'Game 1', line: 'Tonight, started a minute ago, no results. View as Vic: Game 1 with Enter score (mock 17).' },
  { stage: 'mid', label: 'Mid-tournament (running behind)', line: 'Started 45 minutes ago, 7:30 to 9:30 PM. Vic entered 11 to 7 in Game 1: it is in (view as Parker: Lost 7–11, nothing to answer). Home: the Time check with one tap (mock 48).' },
  { stage: 'pools_done', label: 'All group games done', line: 'Every round robin game in, with scores: final standings with pts; the Final and the 3rd place game are set.' },
  { stage: 'backed_out', label: 'Player dropped out (odd count)', line: 'Teams published, then Zoe dropped out after Pay by: 7 locked in. Home: switched to Americano with Copy text for the group. Players: Tournament style is now Americano, no teams.' },
  // Zip 66 (🎾66.admincard): the organizer's card (one closed line, Votes, Not signed up) and the in-or-out alert.
  { stage: 'zip66_start', label: 'Start: the card, Votes, Not signed up', line: 'The Cold Open, the vote open, 8 on the list (Vic and Reese are not). Home: the card is one closed line. Tap it open, tap Votes, tap Not signed up, Copy reminder text. Edit: Plan, Levels (a pencil shows the dates), Pick the date (folded), Settings.' },
  { stage: 'missed_date', label: 'Date picked, Sage missed it', line: 'Finalized on a date Sage did not pick, as after a Reschedule. View as Sage: “The Cold Open moved to <day>” with an X; the Tournament card has Lock in (the pay sheet) and Drop out (takes her off). Home: Not signed up lists Sage.' },
  // Zip 64 (🎾64.finalize): the short ticket, the style rules and late paying. These build "The Cold Open" (the format above does not apply).
  { stage: 'zip64_start', label: 'Start: short ticket and Finalize', line: 'The Cold Open, the vote open, 8 on the list (Plan: 10 players · 2 courts · 2.5 hours on your card). View as Vic: one wide Sign up (mock 00). View as Parker: See who’s signed up, Edit, Drop out (mock 01). As you: the tournament page, Pick the date (heat map), tap a date: Style, Plays, Pay by, Finalize date, then the venue reminder on Home.' },
  { stage: 'vote_open', label: 'Format vote open (3 on the list)', line: '3 on the list with mixed votes. View as Vic, Sign up: Step 2 of 2 · Your dates and the new line.' },
  { stage: 'vote_majority', label: 'Date finalized, style TBD', line: 'The date is set, Pay by not passed: every card says Tournament style TBD. View as Vic: Lock my spot · $16, Pay by on the right.' },
  { stage: 'style_even', label: 'Tickets closed: 10 locked in (even)', line: 'Pay by passed an hour ago, all 10 locked in: Locked doubles (the vote’s winner) stays.' },
  { stage: 'style_odd', label: 'Tickets closed: 9 locked in (odd)', line: 'Pay by passed, 9 locked in: it switches to Americano. Home: the switched card. View as Parker: Tournament style is now Americano. Vic can still pay (a spot is open).' },
  { stage: 'style_back', label: 'Odd, then a late payer makes 10', line: 'Switched to Americano at 9, then Vic paid late: 10. Home: Switch back to Locked doubles? Switch, or Not now. It never switches by itself.' },
  { stage: 'late_open', label: 'Late paying (Pay by passed, spots open)', line: '6 locked in, Pay by an hour ago. View as Vic: red Your payment is late, Pay now opens the Pay sheet. No fees.' },
  { stage: 'late_cut', label: '3 hours before the start', line: 'Today, starting in 2 hours: tickets are closed for Vic (no Pay now). Parker stays locked in.' },
  // Zip 63 (🎾63.tickets): the pay countdown at the top of Vic's Home. Each is Tickets open (6 paid) with Pay by set from now; the tournament is
  // the day after Pay by. View as Vic to see the alert; Pay opens the same sheet as Lock my spot.
  { stage: 'pay_3d', label: 'Countdown: 3 days left', line: 'Pay by is 7:00 PM three days from today. View as Vic: amber 3 days left to pay.' },
  { stage: 'pay_2d', label: 'Countdown: 2 days left', line: 'Pay by is 7:00 PM two days from today: amber 2 days left to pay.' },
  { stage: 'pay_1d', label: 'Countdown: due tomorrow', line: 'Pay by is 7:00 PM tomorrow: amber Payment due tomorrow.' },
  { stage: 'pay_today', label: 'Countdown: due today', line: 'Pay by is tonight, 6.5 hours or more from now: red Payment due today.' },
  { stage: 'pay_hours', label: 'Countdown: due in 5 hours', line: 'Pay by is 5 hours 20 minutes from now: red Due in 5 hours.' },
  { stage: 'pay_minutes', label: 'Countdown: due in 42 minutes', line: 'Pay by is 42 minutes from now: red Due in 42 minutes, counting down while Home is open.' },
  { stage: 'pay_late', label: 'Countdown: late', line: 'Pay by passed an hour ago and Wren dropped out after it (a spot is free): red Your payment is late, Pay now.' },
  { stage: 'pay_closed', label: 'Countdown: late, spots open', line: 'Pay by passed an hour ago, no drop out: since Zip 64 a spot is still open, so Vic sees Your payment is late with Pay now.' },
  // Zip 62 (🎾62.speed): The Cold Open as it is on live, to feel the speed (the format above does not apply).
  { stage: 'speed_check', label: 'Speed check (like live)', line: 'The Cold Open as on live: Everyone, the vote open, 9 on the list (everyone but you). Open Home and View as Vic: the card draws with the rest.' },
  // Zip 60 (🎾60.formatvote): the players vote the format. These build "The Cold Open" on Let players vote; the format above does not apply.
  { stage: 'vote_tie', label: 'Date locked, tie', line: 'Locked 1, Americano 1, Either 2: a tie, so the first tournament is Locked doubles. The alert says only the format.' },
  { stage: 'signup', label: 'Sign-up open (sign-up finish)', line: 'Everyone can see it. 6 on the list; Vic, Zoe, Reese and Alex are not. View as Vic, Sign up: the card says you’re on the list. Pick the format above first.' },
  // Alex: picking the date opens tickets.
  { stage: 'date_picked', label: 'Date picked, tickets open', line: '8 on the list, Sage set to 3.4, the date most can play picked. Nobody has paid yet. Vic is not on the list.' },
  // Zip 56, piece 2. The spots follow the players locked in (6 to 16 since Zip 63); with the 10 names standby (after 16) cannot be shown.
  { stage: 'tickets_open', label: 'Tickets open, 6 paid', line: '6 locked in, 6 of 8. Vic, Zoe and Reese have no ticket yet: view as Vic to Lock my spot.' },
  { stage: 'all_locked', label: 'All locked in', line: 'All 10 names locked in (your own seat is free), 10 of 12.' },
  { stage: 'odd', label: '7 locked in after Pay by', line: 'Pay by has passed with 7 locked in: Home shows the evens warning.' },
  { stage: 'canceled', label: 'Canceled', line: '6 paid, then canceled: every paid ticket is credit now. Players who were on the list see Canceled.' },
  { stage: 'rescheduled', label: 'Rescheduled', line: '6 paid, then rescheduled: tickets stay held, players pick their dates again.' },
  // Zip 59: the polish piece. 
  { stage: 'closed', label: 'Pay by passed (6 paid)', line: 'Pay by passed an hour ago: no standby, but spots are open, so Vic can still pay late (Zip 64).' },
  { stage: 'hidden', label: 'Canceled and hidden', line: 'Out of Home. Settings, Advanced, Hidden tournaments lists it with Restore. Cancel above, then Hide, does the same.' },
  { stage: 'none', label: 'No tournament', line: 'Nothing open, to try Create tournament.' },
] as const;

/** Zip 63: the ball looks the 10 names cannot make (total, gold): the brief's 3, 8, 10, 12 and 16, and 14. */
const BALL_LOOKS: [number, number][] = [
  [3, 1],
  [8, 5],
  [10, 3],
  [12, 7],
  [14, 9],
  [16, 12],
];

/** What the tournament is at now, in a few words. */
const nowWords: Record<string, string> = {
  signup: 'Sign-up open',
  date_picked: 'Date picked',
  tickets: 'Tickets open',
  rescheduled: 'Rescheduled',
  canceled: 'Canceled',
};

export default function TournamentTestRow({ ctx, home }: { ctx: AdminCtx; home?: boolean }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  // Zip 183: /admin?step=5 (and &as=Vic) runs that step at once: the links Alex gets.
  useEffect(() => {
    if (!home) return;
    const q = new URLSearchParams(window.location.search);
    const step = STEPS.find((s) => s.no === (q.get('step') ?? '').toLowerCase());
    if (!step) return;
    window.history.replaceState(window.history.state, '', '/admin');
    const as = q.get('as');
    void api<{ game?: string; open?: string | null }>('POST', '/api/admin/tournament-test', { stage: step.stage }).then(
      async (made) => {
        if (as) return window.location.assign(`/?as=${encodeURIComponent(as)}`);
        await ctx.reload();
        toast(`Step ${step.no}: ${step.label}`);
        if (made.game && made.open) await openQuickStep(made.game, made.open);
      },
      () => toast('That didn’t work. Try again.', 'error'),
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={home ? 'set-row-wrap tm-test-home' : 'set-row-wrap'} data-row="tournament-test">
      <button type="button" className="set-row tm-set-row" onClick={() => setOpen(true)} data-tm-test-row={home ? 'home' : 'settings'}>
        <span className="set-label">
          <span className="set-name">Tournament test</span>
          <span className="set-hint">Preview only</span>
        </span>
      </button>
      <Sheet calmFocus open={open} title="Tournament test" onClose={() => setOpen(false)} className="tm-page">
        {open && <TestBody ctx={ctx} onDone={() => setOpen(false)} />}
      </Sheet>
    </div>
  );
}

function TestBody({ ctx, onDone }: { ctx: AdminCtx; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const t = ctx.d.tournament ?? null;
  // Which format the stage buttons build (starts on the open tournament's).
  const [format, setFormat] = useState<'doubles' | 'americano'>(t?.format ?? 'doubles');
  // Zip 83: older stages and look tools behind the "All tests" link (closed each time the page opens).
  const [allTests, setAllTests] = useState(false);
  // Zip 88: picture 2's look shows under its stage once tapped.
  const [look, setLook] = useState(false);
  // Zip 130 round 3: who to view as after a "130: secondary reveal" stage (the Overachiever, and a player who won nothing).
  const [who130, setWho130] = useState<{ stage: string; over: string | null; nobody: string | null } | null>(null);
  // Zip 137: who ends first, second and the Overachiever on the walkthrough's last stages (the names to look for).
  const [who137, setWho137] = useState<{ stage: string; first: string | null; second: string | null; over: string | null } | null>(null);
  // Zip 121b: stage 8's own check line ("Upcoming games: 13 · Games I am in: 13"), under its button once it ran.
  const [tally, setTally] = useState<string | null>(null);
  const now = t
    ? `${t.formatPending ? 'Players vote' : t.format === 'americano' ? 'Americano' : 'Locked doubles'} · ${nowWords[t.status] ?? 'Sign-up open'}${t.finalDate && (t.status === 'date_picked' || t.status === 'tickets') ? `: ${dayLong(t.finalDate)}` : ''}`
    : 'No tournament';
  async function go(stage: string, label: string) {
    if (busy) return;
    if (stage === 'zip88_early') setLook(true);
    setBusy(stage);
    try {
      const made = await api<{ game?: string; open?: string | null; seen?: string; tally?: string; who?: { over: string | null; nobody: string | null }; who137?: { first: string | null; second: string | null; over: string | null } | null }>('POST', '/api/admin/tournament-test', { stage, format });
      if (stage === 'zip121_autoin') setTally(typeof made?.tally === 'string' ? made.tally : null);
      setWho130(made?.who ? { stage, ...made.who } : null);
      // Not on the reveal stage (10): the names would spoil the countdown.
      setWho137(made?.who137 && stage !== 'zip137_s10' ? { stage, ...made.who137 } : null);
      // Zip 108: the History badge's stages set this phone's History last-seen time (the dashboard below then counts from it).
      if (typeof made?.seen === 'string') storageSet(HISTORY_SEEN_KEY, made.seen);
      await ctx.reload();
      toast(`${label}: ready`);
      if (isStep(stage)) {
        onDone();
        if (made?.game && made.open) await openQuickStep(made.game, made.open);
      }
    } catch {
      toast("That didn’t work. Try again.", 'error');
    } finally {
      setBusy(null);
    }
  }
  async function who(visibility: 'me' | 'all') {
    if (!t || busy) return;
    setBusy(visibility);
    try {
      await api('PUT', `/api/admin/tournament/${t.id}/visibility`, { visibility });
      await ctx.reload();
      toast(visibility === 'all' ? 'Everyone can see it' : 'Only you can see it');
    } catch {
      toast("That didn’t work. Try again.", 'error');
    } finally {
      setBusy(null);
    }
  }
  const names = ctx.d.players.filter((p) => p.isActive).map((p) => p.name);
  const stageRow = (s: (typeof STAGES)[number], n?: number) => (
    <div key={s.stage} className="tm-test-stage">
      {s.stage === 'zip92_twelve' && (
        <div className="stack" data-tm92-look>
          <p className="tm-card-note">
            <b>Look only.</b> Your card at 12 locked in; nothing here saves.
          </p>
          <AlertCard as="section" tone="amber" icon="info" label="Style switched" title={oddSwitchWords('The Cold Open', 12)} sub={oddSwitchSub(12)} />
        </div>
      )}
      {s.stage === 'zip88_early' && look && (
        <div className="stack" data-tm88-look>
          <p className="tm-card-note">
            <b>Look only.</b> A 12-player night’s moment; nothing here saves.
          </p>
          <NightCard name="The Cold Open" m={EARLY_LOOK} busy={false} paused={false} onScore={noop} onBar={noop} onAll={noop} onStandings={noop} onPause={noop} onLeft={noop} />
        </div>
      )}
      <button type="button" className={`btn block${s.stage === 'none' ? ' secondary' : ''}`} disabled={!!busy} onClick={() => void go(s.stage, s.label)} data-tm-stage={s.stage}>
        {busy === s.stage ? 'Working…' : 'no' in s ? `${s.no}. ${s.label}` : n ? `${n}. ${s.label}` : s.label}
      </button>
      <p className="tm-card-note">{s.line}</p>
      {'as' in s && (
        <div className="name-grid">
          {s.as.map((n: string) => (
            <a key={n} className="btn secondary" href={`/admin?step=${s.no}&as=${n}`} data-tm-step-as={`${s.no}-${n}`}>
              {`Step ${s.no} as ${n}`}
            </a>
          ))}
        </div>
      )}
      {who137?.stage === s.stage && (
        <p className="tm-card-note" data-who137>
          <b>1st: {who137.first ?? 'nobody'}</b> · 2nd: {who137.second ?? 'nobody'} · Overachiever: {who137.over ?? 'nobody'}
        </p>
      )}
      {who130?.stage === s.stage && (
        <p className="tm-card-note" data-who130>
          <b>Overachiever: {who130.over ?? 'nobody'}</b>
          {who130.nobody && <> · won nothing: {who130.nobody}</>}
        </p>
      )}
      {'steps' in s && (
        <ol className="tm-card-note tm-test-steps" data-tm-steps>
          {s.steps.map((x: string) => (
            <li key={x}>{x}</li>
          ))}
        </ol>
      )}
      {s.stage === 'zip121_autoin' && tally && (
        <p className="tm-card-note" data-autoin-tally>
          <b>{tally}</b>
        </p>
      )}
    </div>
  );
  return (
    <div className="tm-form stack" data-tm-test>
      <section className="tm-card" aria-label="Stage">
        <div className="tm-card-head">
          <h3 className="tm-label">Stage</h3>
          <span className="tm-chip" data-tm-test-now>
            {now}
          </span>
        </div>
        <p className="tm-card-note" data-tm141-note>
          <b>Admin alerts.</b> Three steps. Each one sets up its cards and brings you to Home. Every older stage is under All tests.
        </p>
        <ol className="stack tm-walk-list" data-tm-test-current>
          {STAGES.filter((s) => THIS_ZIP.includes(s.stage))
            .map((s, i) => [s, i + 1] as const)
            .map(([s, n]) => (
              <li key={s.stage}>{stageRow(s, n)}</li>
            ))}
        </ol>
      </section>
      {allTests && (
        <section className="tm-card" aria-label="All tests" data-tm-test-all>
          <div className="tm-card-head">
            <h3 className="tm-label">All tests</h3>
          </div>
          <div className="segmented tm-seg" role="group" aria-label="Format" data-tm-test-format>
            <button type="button" aria-pressed={format === 'doubles'} disabled={!!busy} onClick={() => setFormat('doubles')} data-tm-test-fmt="doubles">
              Locked doubles
            </button>
            <button type="button" aria-pressed={format === 'americano'} disabled={!!busy} onClick={() => setFormat('americano')} data-tm-test-fmt="americano">
              Americano
            </button>
          </div>
          <div className="stack">{STAGES.filter((s) => !THIS_ZIP.includes(s.stage)).map((s) => stageRow(s))}</div>
        </section>
      )}
      {t && (
        <section className="tm-card" aria-label="Who can see it">
          <div className="tm-card-head">
            <h3 className="tm-label">Who can see it</h3>
          </div>
          <div className="segmented tm-seg" role="group" aria-label="Who can see it">
            <button type="button" aria-pressed={t.visibility === 'me'} disabled={!!busy} onClick={() => void who('me')} data-tm-test-vis="me">
              Only me
            </button>
            <button type="button" aria-pressed={t.visibility === 'all'} disabled={!!busy} onClick={() => void who('all')} data-tm-test-vis="all">
              Everyone
            </button>
          </div>
        </section>
      )}
      {allTests && (
        <>
      {/* Zip 63: the preview has 10 names, so a real card never shows 12 to 16 balls. These links draw that many on Vic's card (look only, that
          page only); every other word and button is the real one. */}
      <section className="tm-card" aria-label="Ball look" data-tm-test-balls>
        <div className="tm-card-head">
          <h3 className="tm-label">Ball look</h3>
        </div>
        <div className="name-grid">
          {BALL_LOOKS.map(([n, g]) => (
            <a key={n} className="btn secondary" href={`/?as=Vic&balls=${n},${g}`} data-tm-test-ball={n}>
              {n} ({g} gold)
            </a>
          ))}
          <a className="btn secondary" href="/?as=Vic&balls=off" data-tm-test-ball="off">
            Real count
          </a>
        </div>
        <p className="tm-card-note">Look only, as Vic on that page: the card draws that many balls with that many gold. Start from a Tickets open stage. Any other link shows the real card.</p>
      </section>
      {/* Zip 57: 12 players cannot be made with the 10 names: this draws the 12 players pools night as Vic (look only, that page). */}
      <section className="tm-card" aria-label="Pools look" data-tm-test-pools>
        <div className="tm-card-head">
          <h3 className="tm-label">12 players pools</h3>
        </div>
        <a className="btn secondary block" href="/?as=Vic&poolslook=12" data-tm-test-pools-link>
          Pools look (12 players)
        </a>
        <p className="tm-card-note">Look only, as Vic: the Dink group and the Drive group (3 teams each, points once a score is in), The night. Start from a Game night stage. The 6th team is Kai + Guest (no 12th name on the preview).</p>
      </section>
        </>
      )}
      <section className="tm-card" aria-label="View as">
        <div className="tm-card-head">
          <h3 className="tm-label">View as</h3>
        </div>
        <div className="name-grid">
          {names.map((n) => (
            <a key={n} className="btn secondary" href={`/?as=${encodeURIComponent(n.split(' ')[0])}`} data-tm-view-as={n}>
              {n}
            </a>
          ))}
          <a className="btn" href="/admin" data-tm-view-as="admin">
            Admin
          </a>
        </div>
        <p className="tm-card-note">A name opens the player page as that player on this phone (real taps, fake data). Alex sees Only me.</p>
      </section>
      {/* Zip 83: every older stage and look tool, one small link at the bottom. */}
      <button type="button" className="tm-test-all-link" aria-expanded={allTests} onClick={() => setAllTests((x) => !x)} data-tm-test-all-link>
        {allTests ? 'Hide older tests' : 'All tests'}
      </button>
    </div>
  );
}
