/**
 * Every Settings switch that is ON on the live site (SITE_RULES, PREVIEW STARTS LIKE LIVE). The preview seed (scripts/seed-preview.ts) always
 * turns all of them on, and a local test copy does with `--live` (scripts/load-small-local.ts). Read on live, read only, Wed Dec 30, 2026:
 *   SELECT DISTINCT task FROM task_log WHERE session_id IS NULL AND kind = 'mark' AND instr(task, ':') = 0
 * (left out of the answer: cr_feed, house_alerts, house_look, drive_backup, history_opened and waitlist_gmail_unreadable are kept data, and widget_feed_off is a switch that is OFF.)
 * Read it again before each preview re-seed and keep this equal to live.
 */
export const LIVE_SWITCHES_ON: readonly string[] = [
  'acting_others_on', 'adjust_credit_on', 'admin_r2_on', 'admin_r3_on', 'admin_undo_on', 'admin_v2_on', 'after_game_card_on', 'alert_cards_on',
  'alerts_cleanup_on', 'auto_finalize_on', 'booking_hours_on', 'card_cleanup_on', 'card_time_buttons_on', 'cheaper_fix_on', 'checkin_pay_line_on',
  'christmas_skin_on', 'color_cleanup_on', 'courtreserve_sync_on', 'credit_next_game_on', 'deadline_notes_on', 'early_bird_on', 'error_alerts_on', 'extended_time_on', 'game_day_card_on',
  'game_day_text_on', 'guest_spot_on', 'home_collapse_on', 'home_screen_tip_on', 'instant_taps_on', 'last_call_texts_on', 'late_fee_split_on',
  'late_fees_on', 'money_note_on', 'money_rework_on', 'overachiever_on', 'pay_always_on', 'pay_note_on', 'pay_sheet_on', 'player_cards_on',
  'player_fix1_on', 'players_redo_on', 'players_sheet_redo_on', 'quick_tourney_on', 'seat_dots_on', 'second_chance_on', 'short_games_on',
  'speed_direct_load_on', 'speed_fewer_queries_on', 'speed_last_screen_admin_on', 'speed_last_screen_on', 'spent_totals_on', 'swap_button_on',
  'tap_guard_fix_on', 'texts_r2_on', 'time_shift_on', 'tonight_glow_on', 'totals_refresh_on', 'tournaments_on', 'unpaid_nudge_on',
  'venmo_auto_paid_on', 'venmo_request_on', 'venue_alert_on',
];

/** The rows as SQL for a fake world (a switch a world already turned on keeps its own row and time). */
export function liveSwitchSql(nowMs: number): string {
  const at = new Date(nowMs).toISOString();
  return LIVE_SWITCHES_ON.map((task) => `INSERT OR IGNORE INTO task_log (id, group_id, session_id, task, kind, at) SELECT 'preview-${task}', id, NULL, '${task}', 'mark', '${at}' FROM groups;`).join('\n') + '\n';
}
