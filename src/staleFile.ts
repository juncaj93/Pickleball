// Zip 181 (🎾181.audit): a page left open across a deploy asks for file names that are gone (the new deploy has new names). One rule for every
// file the site fetches later (View as, the tabs, Champions, the tournament card): the site answers, so reload this page ONCE and get the new names;
// never twice inside a minute, never without a signal (src/adminRecover.ts holds the rule; the organizer file in src/adminChunk.ts uses it too).
import type { ComponentType } from 'react';
import { afterLoadFailed, RELOAD_KEY, siteAnswers } from './adminRecover';
import { liveIsBusy, onLiveQuiet } from './busy';

function readReloadAt(): number | null {
  try {
    const v = Number(sessionStorage.getItem(RELOAD_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/**
 * A built file did not arrive. 'reloading': the page is on its way out, draw nothing new. Else say why, for a Try again.
 * A reload happens only when it can be written down first (so blocked storage can never cause a reload loop), except after a tap on Try again.
 */
export async function reloadForNewFiles(userAsked = false): Promise<'reloading' | 'offline' | 'failed'> {
  const online = await siteAnswers();
  if (afterLoadFailed({ online, userAsked, lastReloadAt: readReloadAt(), nowMs: Date.now() }) !== 'reload') return online ? 'failed' : 'offline';
  let written = false;
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    written = sessionStorage.getItem(RELOAD_KEY) !== null;
  } catch {
    written = false;
  }
  if (!written && !userAsked) return 'failed';
  window.location.reload();
  return 'reloading';
}

/** Nobody is in the middle of something (a sheet, typing, a save on its way): the site's own rule for live updates (src/busy.ts). */
const quiet = () =>
  new Promise<void>((resolve) => {
    if (!liveIsBusy()) return resolve();
    const stop = onLiveQuiet(() => {
      stop();
      resolve();
    });
  });

type Mod<P> = { default: ComponentType<P> };
/**
 * For React.lazy: a part of a screen whose file is gone reloads the page (nobody tapped, so it waits until nobody is busy). When it cannot, that part is
 * left out. Without this one missing file takes the whole page away.
 */
export const orNothing =
  <P,>(load: () => Promise<Mod<P>>) =>
  (): Promise<Mod<P>> =>
    load().catch(async () => {
      await quiet();
      if ((await reloadForNewFiles()) === 'reloading') return new Promise<never>(() => {});
      return { default: () => null };
    });
