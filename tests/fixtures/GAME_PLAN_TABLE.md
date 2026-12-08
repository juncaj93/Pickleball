# GAME PLAN TABLE (single source of truth for zips 57 and 61; Zip 89 changed the round times and the end buffer, Zip 97 the round times again (regular games 17 / 14 / 11, playoffs 20), Zip 105 put Zip 89's 20 / 16 / 13 back (playoffs 20), and Zip 118 set regular games to 16 / 13 / 10 (playoffs stay 20); the rows below were made again from the same rules with the Zip 118 numbers)
Generated from the rules below. Players 6 to 16, 1 or 2 courts, 2, 2.5 and 3 hours (courts are booked in half hours; if Alex ever picks another length, use the same rules with that many minutes). Follow it exactly and unit test EVERY row (rounds, game length, finish time).

## RULES
- One round takes: games to 11 = 16 minutes, to 9 = 13, to 7 = 10 (includes changeover; Zip 118, Alex, Dec 1: The Cold Open finished about an hour early on 20 minute rounds; Zip 105 had 20, 16 and 13, Zip 97 17, 14 and 11, Zip 89 20, 16 and 13, before that 23, 19 and 16). A playoff round (semifinals, the Final and 3rd place, a best of 3's games) takes 20 minutes (always to 11). Keep a 20 minute buffer at the end (awards, overrun; Zip 89, was 10) and 10 minutes of warm-up at the start (Zip 89, Alex). When nobody sits (every player plays every round: 8 Americano on 2 courts, 4 teams on 2 courts, 4 on 1 court), a 5 minute break after every 2nd round (never after the last). Warm-up + rounds + breaks must be at most court minutes minus 20; the minutes used below count all three. Locked doubles (Zip 89, Alex, build in what fits): at the length chosen, the semifinals (4 or 5 teams on 2 courts) and then a best of 3 Final (two more games to 11) are part of the plan when they still fit; the rounds below count them.
- LOCKED DOUBLES (even count only; an odd count is Americano, see zip 64). Teams = players / 2.
  - 3 teams: everyone plays the other two, then the top 2 play the Final. One game at a time (3 teams), so a second court adds nothing.
  - 4 teams: round robin (3 rounds on 2 courts), then Final and 3rd place together on 2 courts.
  - 5 teams: round robin (5 rounds, one team sits each round), then Final and 3rd place together.
  - 6 teams: two pools of 3, then semifinals, then Final and 3rd place.
  - 7 teams: Pool A of 4 and Pool B of 3, then semifinals, then Final and 3rd place. When Pool B is done, Pool A uses the second court.
  - 8 teams: two pools of 4, one game per pool per round, then semifinals, then Final and 3rd place.
  - With ONE court there is no 3rd place game, and every game is played one after another (a pool is played in turn). Semifinal rule: pool winner plays the other pool's runner-up.
  - Pool or round robin games use the longest length (to 11, then 9, then 7) that fits. Semifinals, Final and 3rd place are always to 11.
- AMERICANO (any count 6 to 16). Players on court each round = 4 x the smaller of (courts, players divided by 4, rounded down). Everyone else sits. Nobody sits twice before everyone has sat once. Partners and opponents spread as evenly as the size allows. Rounds = the most that fit in (court minutes minus 30), breaks included, rounded down. Use the longest game length (11, then 9, then 7) that gives EVERY player at least 4 games. Even games (Zip 139, Alex: steer to even rounds): if that many rounds leaves some players with one game more, use the largest round count up to 2 fewer where everyone plays the same number of games, as long as it still gives every player at least 4 games, then the longest game length that fits those rounds. If none qualifies, keep the rounds above (the organizer sees "Some players will play one game more").
- NO means it does not fit. Never silently run over: at Finalize and when tickets close, show Alex the amber line "Too tight for {n} players on {c} court(s). Use 2 courts or add court time." He may still Finalize. If he does, use games to 7 and let the Time check banner say how far behind it will run.

## LOCKED DOUBLES: players, courts, then per court time: game length for pool or round robin, total rounds, minutes used
- 6 players, 1 court: 2h: to 11, 4 rounds, 78 min | 2.5h: to 11, 6 rounds, 118 min | 3h: to 11, 6 rounds, 118 min
- 6 players, 2 courts: 2h: to 11, 4 rounds, 78 min | 2.5h: to 11, 6 rounds, 118 min | 3h: to 11, 6 rounds, 118 min
- 8 players, 1 court: 2h: to 7, 7 rounds, 90 min | 2.5h: to 11, 7 rounds, 126 min | 3h: to 11, 7 rounds, 126 min
- 8 players, 2 courts: 2h: to 11, 4 rounds, 83 min | 2.5h: to 11, 5 rounds, 108 min | 3h: to 11, 7 rounds, 148 min
- 10 players, 1 court: 2h: NO | 2.5h: to 7, 11 rounds, 130 min | 3h: to 9, 11 rounds, 160 min
- 10 players, 2 courts: 2h: to 9, 6 rounds, 95 min | 2.5h: to 11, 7 rounds, 130 min | 3h: to 11, 7 rounds, 130 min
- 12 players, 1 court: 2h: NO | 2.5h: to 7, 9 rounds, 130 min | 3h: to 9, 9 rounds, 148 min
- 12 players, 2 courts: 2h: to 11, 5 rounds, 98 min | 2.5h: to 11, 5 rounds, 98 min | 3h: to 11, 7 rounds, 138 min
- 14 players, 1 court: 2h: NO | 2.5h: NO | 3h: to 7, 12 rounds, 160 min
- 14 players, 2 courts: 2h: to 7, 7 rounds, 100 min | 2.5h: to 11, 7 rounds, 130 min | 3h: to 11, 7 rounds, 130 min
- 16 players, 1 court: 2h: NO | 2.5h: NO | 3h: NO
- 16 players, 2 courts: 2h: NO | 2.5h: to 9, 8 rounds, 128 min | 3h: to 11, 8 rounds, 146 min

## AMERICANO: players, courts, then per court time: game length, rounds, games per player
- 6 players, 1 court: 2h: to 9, 6 rounds, 4.0 games each | 2.5h: to 11, 6 rounds, 4.0 games each | 3h: to 11, 9 rounds, 6.0 games each
- 7 players, 1 court: 2h: to 7, 7 rounds, 4.0 games each | 2.5h: to 11, 7 rounds, 4.0 games each | 3h: to 11, 7 rounds, 4.0 games each
- 8 players, 1 court: 2h: to 7, 8 rounds, 4.0 games each | 2.5h: to 9, 8 rounds, 4.0 games each | 3h: to 11, 8 rounds, 4.0 games each
- 8 players, 2 courts: 2h: to 11, 5 rounds, 5.0 games each | 2.5h: to 11, 6 rounds, 6.0 games each | 3h: to 11, 8 rounds, 8.0 games each
- 9 players, 1 court: 2h: to 7, 9 rounds, 4.0 games each | 2.5h: to 9, 9 rounds, 4.0 games each | 3h: to 11, 9 rounds, 4.0 games each
- 9 players, 2 courts: 2h: to 11, 5 rounds, 4.4 games each | 2.5h: to 11, 7 rounds, 6.2 games each | 3h: to 11, 9 rounds, 8.0 games each
- 10 players, 1 court: 2h: NO | 2.5h: to 7, 10 rounds, 4.0 games each | 3h: to 9, 10 rounds, 4.0 games each
- 10 players, 2 courts: 2h: to 11, 5 rounds, 4.0 games each | 2.5h: to 11, 5 rounds, 4.0 games each | 3h: to 11, 9 rounds, 7.2 games each
- 11 players, 1 court: 2h: NO | 2.5h: to 7, 11 rounds, 4.0 games each | 3h: to 9, 11 rounds, 4.0 games each
- 11 players, 2 courts: 2h: to 9, 6 rounds, 4.4 games each | 2.5h: to 11, 7 rounds, 5.1 games each | 3h: to 11, 9 rounds, 6.5 games each
- 12 players, 1 court: 2h: NO | 2.5h: to 7, 12 rounds, 4.0 games each | 3h: to 7, 15 rounds, 5.0 games each
- 12 players, 2 courts: 2h: to 9, 6 rounds, 4.0 games each | 2.5h: to 11, 6 rounds, 4.0 games each | 3h: to 11, 9 rounds, 6.0 games each
- 13 players, 1 court: 2h: NO | 2.5h: NO | 3h: to 7, 13 rounds, 4.0 games each
- 13 players, 2 courts: 2h: to 7, 9 rounds, 5.5 games each | 2.5h: to 11, 7 rounds, 4.3 games each | 3h: to 11, 9 rounds, 5.5 games each
- 14 players, 1 court: 2h: NO | 2.5h: NO | 3h: to 7, 14 rounds, 4.0 games each
- 14 players, 2 courts: 2h: to 7, 7 rounds, 4.0 games each | 2.5h: to 11, 7 rounds, 4.0 games each | 3h: to 11, 7 rounds, 4.0 games each
- 15 players, 1 court: 2h: NO | 2.5h: NO | 3h: to 7, 15 rounds, 4.0 games each
- 15 players, 2 courts: 2h: to 7, 9 rounds, 4.8 games each | 2.5h: to 9, 9 rounds, 4.8 games each | 3h: to 11, 9 rounds, 4.8 games each
- 16 players, 1 court: 2h: NO | 2.5h: NO | 3h: NO
- 16 players, 2 courts: 2h: to 7, 8 rounds, 4.0 games each | 2.5h: to 9, 8 rounds, 4.0 games each | 3h: to 11, 8 rounds, 4.0 games each

(Under 8 players a second court is never used, so 6 and 7 players list one court only for Americano.)

## STARTING SUGGESTION on the admin card (the "Plan:" line)
- Locked doubles or Americano: 6 = 1 court 2.5h, 8 = 2 courts 2h, 10 = 2 courts 2.5h, 12 = 2 courts 3h, 14 = 2 courts 3h, 16 = 2 courts 3h. Odd counts: 7 = 1 court 2.5h, 9 = 2 courts 2.5h, 11 = 2 courts 2.5h, 13 = 2 courts 3h, 15 = 2 courts 3h. This is only the starting suggestion. The Courts and Plays choices in Finalize decide the real plan.
