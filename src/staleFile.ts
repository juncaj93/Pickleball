// Zip 181 (🎾181.audit): a page left open across a deploy asks for file names that are gone (the new deploy has new names). One rule for every
// file the site fetches later (View as, the tabs, Champions, the tournament card): the site answers, so reload this page ONCE and get the new names;
// never twice inside a minute, never without a signal (src/adminRecover.ts holds the rule; the organizer file in src/adminChunk.ts uses it too).
import type { ComponentType } from 'react';
import { afterLoadFailed, RELOAD_KEY, siteAnswers } from './adminRecover';
import { liveIsBusy } from './busy';

const readReloadAt = (): number | null => {
  try {
    return Number(sessionStorage.getItem(RELOAD_KEY)) || null;
  } catch {
    return null;
  }
};

/**
 * `mayReload` is asked at the last moment (the question to the site can take 6 seconds on a weak signal, and somebody may have opened Pay or left the
 * screen by then): no means no reload, and the answer is 'busy'.
 * A built file did not arrive. 'reloading': the page is on its way out, draw nothing new. Else say why, for a Try again.
 * A reload happens only when it can be written down first (so blocked storage can never cause a reload loop), except after a tap on Try again.
 */
export async function reloadForNewFiles(userAsked = false, mayReload: () => boolean = () => true): Promise<'reloading' | 'offline' | 'failed' | 'busy'> {
  if (!(await siteAnswers())) return 'offline';
  if (!mayReload()) return 'busy';
  if (afterLoadFailed({ online: true, userAsked, lastReloadAt: readReloadAt(), nowMs: Date.now() }) !== 'reload') return 'failed';
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // Not written down: readReloadAt() says so.
  }
  if (!readReloadAt() && !userAsked) return 'failed';
  window.location.reload();
  return 'reloading';
}

/** After a tap (a tab, the cup): no sheet has opened since, so a reload closes nothing. */
export const noSheetOpen = () => !document.querySelector('dialog[open]');

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

type Mod<P> = { default: ComponentType<P> };
/**
 * For React.lazy: a part of a screen whose file is gone reloads the page (nobody tapped, so only while nobody is busy). A weak signal: it is fetched
 * again until it lands. When the page was just reloaded and it still fails, that part is left out (and the error is in the console). Without this one
 * missing file takes the whole page away.
 */
export const orNothing =
  <P,>(load: () => Promise<Mod<P>>) =>
  async (): Promise<Mod<P>> => {
    for (;;) {
      try {
        return await load();
      } catch (err) {
        // Nobody may be in the middle of something (a sheet, typing, a save on its way): the site's own rule for live updates (src/busy.ts).
        while (liveIsBusy()) await wait(500);
        const r = await reloadForNewFiles(false, () => !liveIsBusy());
        if (r === 'failed') {
          console.error(err);
          return { default: () => null };
        }
        // Weak signal: ask for the file again in a while. 'reloading': the page is going (still here in a while, the minute's rule stops a second reload).
        if (r !== 'busy') await wait(10_000);
      }
    }
  };
