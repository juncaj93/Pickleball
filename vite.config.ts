import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';

/**
 * During `npm run dev`, answer /api/* with the real server code backed by a
 * local SQLite file (.data/dev.sqlite). Production uses Cloudflare Pages
 * Functions + D1 instead; the handler code is identical.
 */
function localApi(setupToken: string): Plugin {
  let db: unknown;
  // Browser tests only: shift the server clock (for example to 9:00 AM on game
  // day). Lives in the local dev server; the live site has no such thing.
  let clockOffsetMs = 0;
  return {
    name: 'local-api',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.url === '/__dev/clock' && req.method === 'POST' && process.env.DEV_CLOCK === '1') {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const { atMs } = JSON.parse(Buffer.concat(chunks).toString() || '{}');
          clockOffsetMs = typeof atMs === 'number' ? atMs - Date.now() : 0;
          res.statusCode = 204;
          return res.end();
        }
        if (!req.url?.startsWith('/api/')) return next();
        try {
          const { handleApi } = await server.ssrLoadModule('/server/app.ts');
          if (!db) {
            const { createNodeD1 } = await server.ssrLoadModule('/dev/nodeD1.ts');
            mkdirSync('.data', { recursive: true });
            db = createNodeD1(process.env.DEV_DB ?? '.data/dev.sqlite');
          }
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const headers = new Headers();
          for (const [k, val] of Object.entries(req.headers)) {
            if (typeof val === 'string') headers.set(k, val);
            else if (Array.isArray(val)) headers.set(k, val.join(', '));
          }
          const url = `http://${req.headers.host}${req.url}`;
          const request = new Request(url, {
            method: req.method,
            headers,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
          });
          const response: Response = await handleApi(request, { DB: db, SETUP_TOKEN: setupToken, CRON_SECRET: process.env.CRON_SECRET, GO_LINKS: process.env.GO_LINKS, MOTION: process.env.MOTION, MOTION_ADMIN: process.env.MOTION_ADMIN, PAY_ALWAYS: process.env.PAY_ALWAYS, ADMIN_V2: process.env.ADMIN_V2, ADMIN_R2: process.env.ADMIN_R2, ADMIN_R3: process.env.ADMIN_R3, PLAYER_FIX1: process.env.PLAYER_FIX1, PAY_SHEET: process.env.PAY_SHEET, TEXTS_R2: process.env.TEXTS_R2, LATE_FEES: process.env.LATE_FEES, LATE_FEE_SPLIT: process.env.LATE_FEE_SPLIT, MONEY_REWORK: process.env.MONEY_REWORK, INSTANT_TAPS: process.env.INSTANT_TAPS, ADJUST_CREDIT: process.env.ADJUST_CREDIT, VENMO_REQUEST: process.env.VENMO_REQUEST, HOME_COLLAPSE: process.env.HOME_COLLAPSE, TONIGHT_GLOW: process.env.TONIGHT_GLOW, COLOR_CLEANUP: process.env.COLOR_CLEANUP, PLAYER_CARDS_SIMPLE: process.env.PLAYER_CARDS_SIMPLE, ORGANIZER_READONLY_PIN: process.env.ORGANIZER_READONLY_PIN, LAST_CALL_TEXTS: process.env.LAST_CALL_TEXTS, SHORT_GAMES: process.env.SHORT_GAMES, CARD_TIME_BUTTONS: process.env.CARD_TIME_BUTTONS, CARD_CLEANUP: process.env.CARD_CLEANUP, ALERT_CARDS: process.env.ALERT_CARDS, SEAT_DOTS: process.env.SEAT_DOTS, PLAYERS_REDO: process.env.PLAYERS_REDO, SWAP_BUTTON: process.env.SWAP_BUTTON, ADMIN_UNDO: process.env.ADMIN_UNDO, SPEED_FEWER_QUERIES: process.env.SPEED_FEWER_QUERIES, SPEED_DIRECT_LOAD: process.env.SPEED_DIRECT_LOAD, SPEED_LAST_SCREEN: process.env.SPEED_LAST_SCREEN, SPEED_LAST_SCREEN_ADMIN: process.env.SPEED_LAST_SCREEN_ADMIN, GAME_DAY_CARD: process.env.GAME_DAY_CARD, AFTER_GAME_CARD: process.env.AFTER_GAME_CARD, TOTALS_REFRESH: process.env.TOTALS_REFRESH, VENUE_ALERT: process.env.VENUE_ALERT, SPENT_TOTALS: process.env.SPENT_TOTALS, CHEAPER_FIX: process.env.CHEAPER_FIX, ACTING_FOR_OTHERS: process.env.ACTING_FOR_OTHERS, PLAYERS_SHEET_REDO: process.env.PLAYERS_SHEET_REDO, CHECKIN_PAY_LINE: process.env.CHECKIN_PAY_LINE, BOOKING_HOURS: process.env.BOOKING_HOURS, GAME_DAY_TEST: process.env.GAME_DAY_TEST, SECOND_CHANCE: process.env.SECOND_CHANCE, SECOND_CHANCE_TEST: process.env.SECOND_CHANCE_TEST, PREVIEW_CALM: process.env.PREVIEW_CALM , UNPAID_NUDGE: process.env.UNPAID_NUDGE, ERROR_ALERTS: process.env.ERROR_ALERTS, EXTENDED_TIME: process.env.EXTENDED_TIME, CHRISTMAS_SKIN: process.env.CHRISTMAS_SKIN, CHRISTMAS_SKIN_PREVIEW: process.env.CHRISTMAS_SKIN_PREVIEW, HOME_SCREEN_TIP: process.env.HOME_SCREEN_TIP, HOME_SCREEN_TIP_PREVIEW: process.env.HOME_SCREEN_TIP_PREVIEW, GAME_DAY_TEXT: process.env.GAME_DAY_TEXT, GAME_DAY_TEXT_PREVIEW: process.env.GAME_DAY_TEXT_PREVIEW, TAP_GUARD_FIX: process.env.TAP_GUARD_FIX, GUEST_SPOT: process.env.GUEST_SPOT, GUEST_SPOT_PREVIEW: process.env.GUEST_SPOT_PREVIEW, COURTRESERVE_SYNC: process.env.COURTRESERVE_SYNC, VENMO_AUTO_PAID: process.env.VENMO_AUTO_PAID, VENMO_MAIL_SECRET: process.env.VENMO_MAIL_SECRET }, Date.now() + clockOffsetMs);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => {
            if (key.toLowerCase() !== 'set-cookie') res.setHeader(key, value);
          });
          const cookies = response.headers.getSetCookie();
          if (cookies.length) res.setHeader('Set-Cookie', cookies);
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          console.error(err);
          res.statusCode = 500;
          res.end('dev api error');
        }
      });
    },
  };
}

/**
 * Zip 48 (speed split): the organizer screens are their own file (src/pages/AdminEntry.tsx, fetched by src/adminChunk.ts). This writes
 * dist/admin.html: the same page as dist/index.html plus three lines at the end of its head that start the organizer files at once,
 * side by side with the main file (Cloudflare Pages serves admin.html for the /admin address). Players never get this page, so they never
 * download the organizer files. The organizer style file goes AFTER the main style file (it must come later, as it did before the split).
 * Checked by tests/zip48-split.test.ts.
 */
function adminPage(): Plugin {
  let outDir = 'dist';
  return {
    name: 'pb-admin-page',
    apply: 'build',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    writeBundle(_opts, bundle) {
      // Zip 144: the tab files (src/pages/admin/tabFiles.ts) share pieces with the organizer file, so it can be a chunk with no single
      // "facade" module: found by the module it holds.
      const isAdminEntry = (id: string | null) => /\/src\/pages\/AdminEntry\.tsx$/.test(id ?? '');
      const entry = Object.values(bundle).find((c) => c.type === 'chunk' && c.isDynamicEntry && (isAdminEntry(c.facadeModuleId) || c.moduleIds.some(isAdminEntry)));
      if (process.env.PB_ONE_FILE === '1' || !entry || entry.type !== 'chunk') return; // the tests' old-layout build: no admin.html
      const main = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry);
      const mainName = main?.type === 'chunk' ? main.fileName : '';
      // The organizer file's own imports that the player page does not already have (the shared main file is already loading).
      const js = [entry.fileName, ...entry.imports.filter((f) => f !== mainName)];
      // Zip 55: a piece the organizer file shares with a player-side file (src/tournament/parts.tsx: the tournament calendar and level list)
      // is its own small file with its own style; that style starts at once too, before the organizer style (its rules are all tc- or tm-).
      const shared = entry.imports
        .filter((f) => f !== mainName)
        .flatMap((f) => {
          const c = bundle[f];
          return c && c.type === 'chunk' ? [...(c.viteMetadata?.importedCss ?? [])] : [];
        });
      const css = [...shared, ...(entry.viteMetadata?.importedCss ?? [])];
      const lines = [
        '    <!-- Zip 48: /admin only. The organizer files, started at once (vite.config.ts, adminPage). -->',
        ...js.map((f) => `    <link rel="modulepreload" crossorigin href="/${f}">`),
        ...css.map((f) => `    <link rel="stylesheet" crossorigin href="/${f}">`),
      ];
      const html = readFileSync(path.join(outDir, 'index.html'), 'utf8');
      if (!/\n\s*<\/head>/.test(html)) throw new Error('adminPage: index.html has no </head>');
      writeFileSync(path.join(outDir, 'admin.html'), html.replace(/\n\s*<\/head>/, `\n${lines.join('\n')}\n  </head>`));
    },
  };
}

/**
 * Zip 144, the DEV SERVER only (`npm run dev` and every browser test in e2e/, never a build): the admin tab files (src/pages/admin/tabFiles.ts)
 * come in with the organizer code at once, as before Zip 144. On the dev server each tab is dozens of separate module requests, so its first
 * load can take seconds on a busy machine, and the browser scripts tap a tab and act on it at once. Built files (preview and live) keep the
 * split; e2e/zip144-tabs.cjs checks the split on a built preview.
 */
function eagerTabsInDev(): Plugin {
  return {
    name: 'pb-eager-tabs-dev',
    apply: 'serve',
    transform(code, id) {
      if (!/\/src\/pages\/admin\/tabFiles\.ts$/.test(id)) return null;
      const names: string[] = [];
      let out = code.replace(/import\(["']\.\/(\w+)(?:\.tsx)?["']\)/g, (_m, name: string) => {
        names.push(name);
        return `Promise.resolve(__eager_${name})`;
      });
      if (names.length !== 4) throw new Error(`pb-eager-tabs-dev: expected 4 tab imports in tabFiles.ts, found ${names.length}`);
      out = names.map((n) => `import * as __eager_${n} from './${n}';`).join('\n') + '\n' + out + '\nfor (const id of PRELOAD_ORDER) void loadTab(id);\n';
      return { code: out, map: null };
    },
  };
}

/**
 * Zip 48, tests only (PB_ONE_FILE=1, set by tests/zip48-split.test.ts, never by a deploy): builds the site's STYLE the way it was before
 * the split, the organizer styles inside the main style file at their old place (src/adminSlot.ts stands for src/pages/AdminEntry.tsx), and the two
 * order-keeping style copies switched back (do-now-admin.css is do-now.css itself; admin-late.css is empty). The test compares the style
 * order /admin gets from the split build with this one.
 */
function oneFile(): Plugin {
  const EMPTY = '\0pb-empty.css';
  return {
    name: 'pb-one-file',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (/(^|\/)adminSlot(\.ts)?$/.test(source)) return this.resolve('/src/pages/AdminEntry.tsx', importer, { skipSelf: true });
      if (/(^|\/)do-now-admin\.css$/.test(source)) return this.resolve(source.replace('do-now-admin.css', 'do-now.css'), importer, { skipSelf: true });
      if (/(^|\/)admin-late\.css$/.test(source)) return EMPTY;
      return null;
    },
    load(id) {
      return id === EMPTY ? '' : null;
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), localApi(env.SETUP_TOKEN || 'local-dev-setup-token'), adminPage(), eagerTabsInDev(), ...(process.env.PB_ONE_FILE === '1' ? [oneFile()] : [])],
    // Zip 12: the app version a saved copy of the player screen belongs to (src/lastScreen.ts throws away any other).
    // Zip 55: preview-only code (the Tournament test page) is built only when PB_PREVIEW_BUILD=1 (npm run deploy:preview sets it; a live deploy
    // clears it). False: the page is not in the built files at all.
    // Zip 162: the older browser scripts (a dev server with the preview build AND the test clock, e.g. e2e/zip56.cjs) test the big tournament
    // card, and most Tournament test stages are more than 7 days away (the slim row). On exactly that kind of server the big card always shows.
    // Never in a built file (`vite build` is not 'serve'), never on the preview site or live; e2e/zip162.cjs (no preview build) tests the slim row.
    define: {
      __APP_BUILD__: JSON.stringify(process.env.APP_BUILD || String(Date.now())),
      __PREVIEW_BUILD__: JSON.stringify(process.env.PB_PREVIEW_BUILD === '1'),
      __E2E_BIG_TOUR__: JSON.stringify(command === 'serve' && process.env.PB_PREVIEW_BUILD === '1' && process.env.DEV_CLOCK === '1' && process.env.PB_SLIM_TOUR !== '1'),
    },
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
      setupFiles: ['tests/setup-speed.ts'],
      // Zip 28: the default 5 seconds is too tight for the files that build a whole fake world or run a long scenario when the machine is busy
      // (preview-seed took 2.4 to 4.0 seconds a test on 4 shared cores, card-cleanup and audit-behind-clock similar). Nothing is skipped or loosened:
      // every assertion still runs; a test that really hangs still fails, just after 30 seconds. Tests that set their own longer limit keep it.
      testTimeout: 30_000,
      hookTimeout: 30_000,
    },
  };
});
