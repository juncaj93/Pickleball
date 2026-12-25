// The look attributes on <html>. Zip 195: these looks are the only ones now, on every screen that has loaded. The attributes stay because
// the style sheets (src/zip7.css, src/alert-cards.css, src/gameday.css, src/seat-dots.css) are written under them.
import { useLayoutEffect } from 'react';
import { tileDay, type TileDay } from '../shared/zip7';

/** Sets the <html> attributes while a screen with a loaded page is up; takes them off when the screen goes away. A screen still loading a
 *  player's View as has the alert cards only. */
export function useZip7Root(loaded: 'all' | 'alerts' | false) {
  useLayoutEffect(() => {
    if (!loaded) return;
    const root = document.documentElement;
    const set = loaded === 'all' ? ['data-tonight-glow', 'data-color-cleanup', 'data-alert-cards', 'data-seat-dots', 'data-game-day'] : ['data-alert-cards'];
    for (const a of set) root.setAttribute(a, 'on');
    return () => set.forEach((a) => root.removeAttribute(a));
  }, [loaded]);
}

/** Which tag a date tile on the organizer Home wears. */
export function adminTileDay(d: { now: string; group: { timezone: string } }, s: { startsAt: string; state: { flags: { canceled: boolean; started: boolean } } }): TileDay {
  return tileDay(s.startsAt, d.group.timezone, Date.parse(d.now), !s.state.flags.canceled && !s.state.flags.started);
}
