// Zip 23's switch names (shared/totalsRefresh.ts re-exports them). Zip 116 moved them here so src/lib.ts does not pull the Totals math into the
// player's first download.
export const TOTALS_REFRESH = { task: 'totals_refresh_on', header: 'X-Totals-Refresh', link: 'totalsrefresh', env: 'TOTALS_REFRESH', name: 'Totals refresh' } as const;
