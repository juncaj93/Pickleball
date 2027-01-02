# Deploy checklist

The rules are in `docs/SITE_RULES.md` (DEPLOY WINDOWS); this is the short list of commands used at each deploy. Times Eastern.

## Before

1. Quiet window only (not from 6:00 PM the night before a game until 11:00 PM game night, and not in the hour after Alex texts the group).
2. Main equals live, the change is merged to main, and the full unit suite is green (`npm test`, `npx tsc -b`).
3. and 4. The restore point, ONE command (Zip 80): `npm run backup:before-deploy -- "<what is being deployed>"`. It exports live
   (read-only), saves the export in the `pickleball-backups` D1 database (scripts/deploy-export.mjs, checked against the file), prints the
   Time Travel bookmark (write it in the stage notes) and deletes the local file (phone numbers). If it fails, do not deploy; retry once.
   `pickleball-backups` is a D1 **database**, not an R2 bucket: `wrangler r2 object put pickleball-backups/...` always answers 401
   "Authentication error" (the API token has no R2 permission and there is no such bucket). Zips 58, 76 and 77 lost their saved copy that way;
   nothing in Cloudflare needs changing. (By hand, the old way still works: `npx wrangler d1 export pickleball --remote --output <file>.sql`,
   `npx wrangler d1 time-travel info pickleball`, then the "After" step's `node scripts/deploy-export.mjs save`.)
5. Integrity checks, all 22 columns should be 0 (read-only):
   `npx wrangler d1 execute pickleball --remote --command "$(grep -v '^\s*--' scripts/integrity-checks.sql)"`
6. Optional: `npm run restore-test` (docs/RESTORE_TEST.md). Read-only, about 10 seconds (its live export can hold the site's
   database for a second or two, like step 3). It proves all three kinds of backup load back with the same rows, money and integrity checks
   (Zip 80): the newest weekly copy, the newest saved deploy export, and a fresh export of live saved as a Settings > Backup file. Not required
   for a deploy.

## Deploy

- Database change first (only when this deploy adds a file under `migrations/`; Audit A, A-07). Check what is pending, then apply it BEFORE the
  site, so the new code never runs against a column that is not there yet:
  `npx wrangler d1 migrations list pickleball --remote` (must show only the new file; if anything else is listed, stop: it would be applied too),
  then `npm run db:migrate:remote`. The newest migration is `0042_venmo_senders` (Zip 186: one NEW table `venmo_senders`, nothing existing changed; apply BEFORE the site, and the site before the Venmo mail Worker; old code never reads it, so a code rollback needs no database step, but roll the mail Worker back too; undo is `DROP TABLE IF EXISTS venmo_senders;`). Before it `0041_quick_tourney` (Zip 183: five NEW tables `quick_tourneys`, `quick_people`, `quick_teams`, `quick_games`, `quick_ties`, nothing existing changed; apply BEFORE the code; old code never reads them, so a code rollback needs no database step). Before it `0040_second_chance_index` (Zip 182: ONE new index on `task_log`, no data or column changes; old and new code both work with or without it, so a code rollback needs no database step; undo is `DROP INDEX IF EXISTS idx_task_log_game_task;`). Before it `0039_alert_dismissals` (Zip 178: one NEW table `alert_dismissals`, nothing existing changed; apply BEFORE the code; old code never reads it, so a code rollback needs no database step; undo is `DROP TABLE IF EXISTS alert_dismissals;`). Before it `0038_venmo_held` (Zip 175: ONE new nullable text column `venmo_seen.reason` and ONE new table `venmo_held`; old code never reads them, so a code rollback needs no database step; run it BEFORE the site and the mail Worker, and if you roll the site back, roll the mail Worker back too (an older site refuses what the new Worker sends); undo is `DROP TABLE IF EXISTS venmo_held; ALTER TABLE venmo_seen DROP COLUMN reason;`). Before it `0037_two_courts` (Zip 172: TWO new columns on `sessions`, `courts` 1 or 2 default 1, and `court2` nullable 1 to 16; every existing game stays 1 court; old code never reads them, so a code rollback needs no database step; undo is `ALTER TABLE sessions DROP COLUMN court2; ALTER TABLE sessions DROP COLUMN courts;`). Before it `0036_pays_another_way` (Zip 160: ONE new column `players.pays_another_way`, 0 or 1, default 0; old code never reads it, so a code rollback needs no database step; undo is `ALTER TABLE players DROP COLUMN pays_another_way;`). Before it `0035_venmo_seen` (Zip 159: one NEW table `venmo_seen` and two indexes, nothing existing changed; old code never reads it, so a code rollback needs no database step; undo is `DROP TABLE IF EXISTS venmo_seen;` (drops its indexes too); deploy the Venmo mail Worker only AFTER this is live). Before it `0034_fewer_reads` (Zip 148, five indexes, live since Dec 11). Before it `0033_rec_five_levels` (Zip 127: the CHECK on `players.rec_level` swapped to the five levels 200, 250, 300, 350, 400; saved Recs copied aside to a helper column snapped to the nearest of the five (a tie goes up), the column rebuilt, the values put back, the helper dropped; nothing else; undo steps in the file's comments; applied to the PREVIEW database Dec 4; NOT on live until Alex's typed go, and it runs BEFORE the Zip 127 code, with the code deployed RIGHT AFTER: until then the Zip 126 code's Rec picker and Level check Save fail on 2.7, 3.2, 3.4 or 3.6; a code ROLLBACK to Zip 126 needs the undo SQL in the migration's comments FIRST). Before it `0032_rec_level` (Zip 126: ONE nullable column on `players`, `rec_level`, plus a copy of the 2 unused saved Level check levels; old code never reads it, so a code rollback needs no database step; applied to live Fri Dec 4, before the Zip 126 code). Before it `0031_pick_partner` (Zip 115: ONE new nullable column on `tournaments`, `pick_partner`, and FOUR on `tournament_signups`, `partner_id`, `partner_at`, `team_name`, `pair_ok`; every existing row NULL = not Pick your partner; old code never reads them, so a code rollback needs no database step; applied to the preview database Dec 1; Alex OK'd live and it was applied to live Wed Dec 2, 10:54 AM Eastern, before the Zip 115 code, which writes `pick_partner` when a Pick your partner tournament is created). Before it `0030_early_bird` (Zip 94: two NEW nullable columns on `tournaments`, `early_cents` and `early_until`; every existing row NULL = no early bird; old code never reads them, so a code rollback needs no database step; Alex OK'd it Thu Nov 26; applied to the preview database Nov 26). Before it `0029_tournament_end` (Zip 58: five NEW nullable columns on `tournaments`, two NEW tables `tournament_ties` and `tournament_results`, `tournament_games` REBUILT with stage 'tie' and play_to 5 allowed (every row copied), one unique index on `credit_ledger` for award rows; old code never reads or writes any of it, so a code rollback needs no database step; live since Thu Nov 19). Before it `0028_americano_scores` (Zip 61: three NEW nullable columns on `tournament_games`, `score_a`, `score_b` and `claim_by`; nothing existing changed; old code never reads them, so a code rollback needs no database step; NOT on live until Alex says OK). Before it `0027_tournament_games` (Zip 57: two NEW tables, `tournament_teams` and `tournament_games`, and three NEW nullable columns on `tournaments`, `teams_at`, `court_numbers` and `paused_at`; nothing existing changed; old code never reads them, so a code rollback needs no database step). Before it `0026_tournament_cap_16` (Zip 63: the two spot-cap triggers of 0024 replaced by the same two with 16; no table, column or row changes; old code checks 12 itself, so a code rollback needs no database step). Before it `0025_format_vote` (Zip 60: two NEW nullable columns, `tournaments.format_source` and `tournament_signups.format_vote`, nothing existing changed; a code rollback needs no database step). Before it `0024_tournament_tickets` (Zip 56: one NEW table and one NEW column, nothing existing
  changed; see STAGE_NOTES for when it went live). Before it `0023_tournaments` (Zip 55: three NEW tables, nothing existing changed; applied to live Tue Nov 17,
  about 3:40 PM Eastern, see STAGE_NOTES). Before it `0022_guest_spot_people` (Zip 42, after `0021_guest_spot`; both applied to live Sat Nov 14, see STAGE_NOTES). Before them `0020_games_index` (Zip 33: three indexes, no data, rollback statements inside the file; applied to live Wed Nov 11), before it `0019_extended_time` (Zip 31; it goes AFTER `0018_phone_tag` from Zip 30, 0018 is live since Wed Nov 11). A deploy with no new migration file skips this step. After 0019, also run the extension checks
  (read-only, every column 0): `npx wrangler d1 execute pickleball --remote --command "$(grep -v '^\s*--' scripts/integrity-checks-extension.sql)"`.
  Since Zip 56 (after `0024_tournament_tickets`) also the tournament checks (read-only, every column but `info_` ones 0):
  `npx wrangler d1 execute pickleball --remote --command "$(grep -v '^\s*--' scripts/integrity-checks-tournament.sql)"`.
- Site (Pages): `npm run deploy` (from main). It is GUARDED (Zip 28, Audit A, A-06; the last two rules added in Zip 35). `scripts/deploy.mjs` checks five
  rules in this order, stops at the first one that fails, and prints `Stopped by the "<rule>" rule`. Nothing is built or sent when it stops.
  1. **branch**: you are on the `main` branch (not another branch, not a detached checkout; a first deploy from a detached checkout once went to a preview
     called "HEAD" instead of live).
  2. **dirty**: the folder has no unsaved changes.
  3. **loud**: it is NOT loud hours: Monday and Wednesday from 6:00 PM through Tuesday and Thursday 11:00 PM, Eastern (daylight saving followed). It says
     the Eastern time it is, when loud hours end, and the override. `npm run deploy -- --override-loud-hours` goes ahead on purpose and prints a WARNING;
     it overrides ONLY this rule. The hour after Alex texts the group is also a no-deploy time; the script cannot see that, so it reminds you.
  4. **github**: this folder's `main` is exactly GitHub's `main` (`git ls-remote origin refs/heads/main`). Unpushed or un-pulled work, or GitHub not
     answering, stops it.
  5. **live**: what is live (the newest Production deployment in `wrangler pages deployment list --project-name pickleball-club --environment production --json`,
     its `Source` commit) is part of main. Live equal to main: it says so and ships the same code again. Live BEHIND main (the usual case: you just merged):
     it prints how many commits and lists exactly what this deploy ships, then goes ahead. Live on a commit main does NOT contain (something was deployed
     from somewhere else), or live unreadable (Cloudflare did not answer, or the commit is not in this folder: run `git fetch origin`): refused. There is
     no override for rules 1, 2, 4 and 5.
  It then builds and ships with `--branch main` spelled out. `npm run deploy -- --dry-run` (note the `--` before it) runs all five rules and prints the
  decision and the command without building or sending anything (a dry run that is stopped still exits 1). The rules are one pure function
  (`decide()` in `scripts/deploy.mjs`); `tests/zip35-deploy-guard.test.ts` feeds it fake clocks (every loud-hours edge, both sides of daylight saving) and
  fake git and Cloudflare facts. The build also runs `npm run check:names` first (fails if two files differ only by capital letters, which breaks the
  build on a Mac). Rollback: the previous production deployment in Cloudflare (Workers & Pages > pickleball-club > Deployments > ... > Rollback).
- Preview (fake data, never live): `npm run deploy:preview` (Zip 28). Since Zip 55 it builds with `PB_PREVIEW_BUILD=1` (preview-only screens such as the
  Tournament test page); `npm run deploy` always builds with it empty, so those screens are never in a live build. It refuses a detached checkout (the preview would be called "HEAD") and
  refuses `main` (a main deploy is the live site), builds, and ships with `--branch <your branch name>`, so the preview has a clear name. None of the
  Zip 35 rules (loud hours, GitHub, live) apply to a preview, and it reads no network before building.
  An unsaved-changes folder is allowed for a preview (it warns). Same `-- --dry-run` option. A preview needs no rollback (just deploy again).
- Error box (`pickleball-error-box`, Zip 21, only when `worker/box.ts` or `shared/errorAlerts.ts` changed; BEFORE the site, which binds to it):
  `npx wrangler deploy --config worker/box.wrangler.toml`. Rollback: `npx wrangler rollback <version id> --config worker/box.wrangler.toml`.
- Clock Worker (`pickleball-alerts-clock`, only when `worker/` changed): `npx wrangler deploy --config worker/wrangler.toml`.
- Venmo mail Worker (`pickleball-venmo-mail`, Zip 159, only when `worker-mail/` or the shared files it uses changed, and only AFTER migration 0035 is live): `npx wrangler deploy --config worker-mail/wrangler.toml`. First time only, the secret, same value on both sides and never printed: `V=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"); printf %s "$V" | npx wrangler pages secret put VENMO_MAIL_SECRET --project-name pickleball-club; printf %s "$V" | npx wrangler secret put VENMO_MAIL_SECRET --config worker-mail/wrangler.toml; unset V` (the Pages secret needs the next site deploy to take effect). Rollback: `npx wrangler rollback <version-id> --config worker-mail/wrangler.toml`, or delete the Email Routing rule to stop it at once. Then, once, the Email Routing rule (it can only point at a Worker that exists): Cloudflare dashboard > juncaj.net > Email > Email Routing > Routing rules > Create address: custom address `venmo-6wcvhy`, action "Send to a Worker", destination `pickleball-venmo-mail`, Save. Leave the other rules and the catch-all exactly as they are (Dec 15, read only: `waitlist@juncaj.net` > Worker `pickleball-alerts-clock`, `fantasy-news@juncaj.net` > Worker `fantasy-analyst`, catch-all OFF (drop)). Adding an address changes no DNS or MX record.
  Rollback: `npx wrangler rollback <version id> --config worker/wrangler.toml` (the version before, from
  `npx wrangler deployments list --config worker/wrangler.toml`).

## Right after every deploy (Zip 185, Alex: every channel, every deploy)

1. Look at live: the page loads, the data answers, the clock runs. `npm run deploy` does it by itself (`scripts/live-check.mjs --after-deploy`):
   the new page is the one being served and its script loads, `/api/up` and the game list answer, and the 5 minute clock has reached the site
   SINCE the deploy (it waits up to about 7 minutes). After a Worker deploy, or by hand any time: `npm run live-check`.
2. If anything is broken, ROLL BACK AT ONCE, then tell Alex. The site (the deployment before this one, from `wrangler pages deployment list`):
   `curl -s -X POST -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/pages/projects/pickleball-club/deployments/<deployment id>/rollback"`
   A Worker: `npx wrangler rollback <version id> --config <its toml>`. Then `npm run live-check` again. Do not try to fix forward first.

### The outside check (free; tells by Telegram)

**The Google timer (Zip 195).** GitHub starts its hourly runs hours late, so the dependable timer is `scripts/outside-timer.gs`: a Google Apps Script
in Alex's own Google account, every 10 minutes, free, not on Cloudflare. It asks the same three questions and sends the same two Telegrams
(wrong after 3 tries, fine again). Alex sets it up once:
1. script.google.com > New project. Delete what is there and paste the whole file.
2. Put the bot token and the chat ID between the quotes at the top. (They stay in his private Google project, never in this repository.)
3. Pick "start" next to Run, press Run, and Allow. Telegram says "The outside check is on."

Then remove the `schedule:` lines from `.github/workflows/outside-check.yml`, so only one of them tells (Run workflow by hand stays). A new bot token must
be typed there too. Stop it: pick "stop", press Run. Tests: `tests/zip195-outside-timer.test.ts`.

**GitHub's hourly run (until the Google timer is on).**

- `.github/workflows/outside-check.yml` runs the same look from GitHub every hour, outside Cloudflare. No player data; `/api/up`
  answers only: data ok or not, clock ok or not, minutes since the clock last ran.
- Something wrong (3 tries, a minute apart): `scripts/outside-tell.mjs` sends Alex ONE Telegram (what is wrong, the Eastern time, the link),
  straight to Telegram's API, so it works with the whole site down. Nothing more until the site is fine, then ONE "fine again". No GitHub
  issue, no email. "Already told" is a small file in GitHub's cache (`outside-told-...`).
- It needs two repository secrets (GitHub > Settings > Secrets and variables > Actions): `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, the
  same bot and chat as the site. The repository is public: never put either value anywhere else. A new bot token must be set here too.
- A missing secret, or Telegram refusing or not answering, makes the run red in GitHub. Nothing is remembered, so the next run tries again.
  With GitHub email off, a red run is only seen under Actions.
- Test it: GitHub > Actions > Outside check > Run workflow > tick "pretend the site is down" (a Telegram marked TEST). Then Run workflow
  again without the tick (or wait for the next run): "TEST: ... fine again". A test never changes what was told about the real site.
- GitHub switches scheduled jobs off after 60 days without any commit in the repository (it emails first, so with email off look at Actions).
  Turn it on again on the same page.
- The clock's last run is kept by the error box (`worker/box.ts`), so a change there is deployed before the site.

### The monthly backup to Google Drive (Zip 217; free)

NOT IN USE (Alex, Jan 1, 2027): he stopped during the setup and downloads the file by hand from the Home card. Kept in case he wants it later.

`scripts/drive-backup.gs` is a second Google Apps Script in Alex's own account, a project of its own (not the outside check's). Alex sets it up once,
easiest on a computer:
1. script.google.com > New project. Delete what is there, paste the whole file, and save.
2. Pick "start" next to Run, press Run, and Allow. Google asks to see and change his Drive files, to connect to an outside service, and to run
   when he is not there. It may first say "Google hasn't verified this app" (it is his own script): Advanced, then "Go to ... (unsafe)". The log shows the key, once, and "Not saved yet".
3. Cloudflare > Workers & Pages > pickleball-club > Settings > Variables and Secrets > Add: type Secret, name `BACKUP_SECRET`, Production, value: the key. He pastes it there
   himself. Never ask for it in chat and never print it.
4. Deploy the site (a secret only works from the next deploy on): `npm run deploy`. The same code again is fine.
5. He runs "start" again. The log says "Done", and the file is in Drive, folder "Pickleball backups".

- Did it save? Read only: `npx wrangler d1 execute pickleball --remote --command "SELECT detail, at FROM task_log WHERE task = 'drive_backup'"` (the month, and when).
- A missed month: the Home card "Monthly backup" from the 3rd. The reason is in the script's Executions list (Google may email him about a failed run too). It tries again every day.
- Stop it: run "stop" in the script. To close the site's side too, remove `BACKUP_SECRET` in Cloudflare and deploy. The Home card then comes back on the 3rd of each
  month, not the 1st.
- Change the key (lost, or seen by someone): remove `BACKUP_SECRET` and deploy right away if it was seen. Then run "newKey" in the script, put the new key in Cloudflare over
  the old one, deploy, run "start". See the key again: run "showKey".
- A new site address: change `SITE` at the top of the script. Tests: `tests/zip217-drive-backup.test.ts`.

## After

- Only if step 3 was done by hand: save the export where it is kept (only for a real deploy, never from tests; writes only to the
  `pickleball-backups` D1 database, never `wrangler r2`): `node scripts/deploy-export.mjs save live-before-<what>-<date>.sql "<what was deployed>"`. It checks the saved copy against
  the file; then the local file can be deleted. `node scripts/deploy-export.mjs list` shows the saved ones (newest 10 kept).
- Read-only live check with the read-only PIN (SITE_RULES, "Live check with the read-only PIN").
- Integrity checks again (step 5).
- Write the deployment ID, the rollback ID, the bookmark and the test counts in `docs/STAGE_NOTES.md`.
- Price locks (Zip 27): a finalized game's price rules live in the switches table (`task_log`, task `price_lock`). Since Zip 50 the backup file and the weekly copy hold them (file version 2), so a restore keeps them, like Time Travel. Only an OLD file (version 1, before Zip 50) skips them: after restoring one, switch the Settings rows back on as they were FIRST (it turns them all off), then run the one-time lock below again (docs/RESTORE.md, Plan B).
- Clock Worker: the weekly copy is made by `pickleball-alerts-clock` (worker/backup.ts reads server/backupData.ts), so a change to what a backup holds needs the Worker deployed too (see Deploy).

## Zip 27 one-time step: lock the games finalized before Zip 27 (Alex OKed, Mon Nov 9)

Right after the Zip 27 site deploy, in the same quiet window. Read-only checks before and after; if any number differs, STOP, undo the locks (last command) and tell Alex.
1. Snapshot before (read-only PIN, never written down): `READONLY_PIN=... npx vite-node scripts/money-check.ts -- --base https://pickleball.juncaj.net --out <scratch>/before.json`
2. Dry run, then the write: `npx vite-node scripts/lock-finalized.ts -- --db pickleball`, then the same with `--apply` (writes only `task_log` price_lock rows; running it twice changes nothing; ends with "still without a lock: 0").
3. Snapshot after (same command, `--out <scratch>/after.json`), then `npx vite-node scripts/money-check.ts -- --compare <scratch>/before.json <scratch>/after.json` must say IDENTICAL. A difference from a player's tap in between shows on a seat; take the after snapshot again to tell the two apart.
4. Undo, only if step 3 differs: `npx wrangler d1 execute pickleball --remote --command "DELETE FROM task_log WHERE task = 'price_lock' AND at = '<the time lock-finalized printed>'"`, then snapshot again and compare with before.
