// Zip 43's switch names (shared/venueAlert.ts re-exports them). Zip 116 moved them here: src/lib.ts needs only these, and importing the whole
// venueAlert file put its charge-day code into the player's first download.
export const VENUE_ALERT = { task: 'venue_alert_on', header: 'X-Venue-Alert', sinceHeader: 'X-Venue-Alert-Since', link: 'venuealert', env: 'VENUE_ALERT', name: 'Venue charge alert' } as const;
