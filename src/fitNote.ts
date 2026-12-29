import { type RefObject, useEffect, useLayoutEffect } from 'react';

/**
 * Zip 204: the note by Pay never makes its card taller, and Pay (or the Paid pill) stays where it is without the note.
 *
 * How much room there is depends on the phone, its font and the card (a credit tag or "I paid" beside Pay, one or two lines of names), so
 * the card is measured: each arrangement below is tried on the screen, and the first that fits is kept (player-cards.css, "Zip 204"). In
 * order: the approved look; the same words borrowing the space around the row; smaller words; the tag or link moved under the note; the
 * note beside the credit tag above the buttons; the note on the line under the Paid pill; the note beside the lower of two stacked rows; the
 * smallest words. Each is tried as it lies, then with the money row held at its old height, so the words use the card's spare space and
 * nothing is pushed down. If none fits (320 wide, very large phone text) the card grows by as little as any arrangement needs, with Pay
 * still where it was.
 */
export const NOTE_FITS = [
  'base', 'tight', 'tight small', 'stack', 'stack small', 'line', 'line small', 'under', 'under small', 'under small snug', 'foot', 'foot small',
  // Narrow phones: level with the top of Pay, or the words running on as one sentence. Never under 11 px (the site's floor, Zip 78).
  'top small', 'stack flow small', 'foot flow small',
  // For a card that has to grow anyway: everything stays where it is today and the words get their own line at the foot.
  'below small',
] as const;

/** The things that must not move, as offsets from the card's corner. */
function anchors(card: HTMLElement, money: HTMLElement): number[] {
  const c = card.getBoundingClientRect();
  return [...money.querySelectorAll('.pay-btn, [data-paid]')].flatMap((el) => {
    const r = el.getBoundingClientRect();
    return [r.left - c.left, r.top - c.top, r.width, r.height];
  });
}

const touches = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

/** Do an element's own words stay inside it? (A tag squeezed into a narrow column lets its words hang out past the card.) */
function holdsItsWords(el: Element): boolean {
  const words = document.createRange();
  words.selectNodeContents(el);
  const w = words.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  return w.right <= box.right + 0.5 && w.left >= box.left - 0.5;
}

/** Is the arrangement now on the card tidy: Pay unmoved, everything readable, inside the card and apart? Height is judged by the caller. */
function tidy(card: HTMLElement, money: HTMLElement, note: HTMLElement, stay: number[]): boolean {
  if (anchors(card, money).some((v, i) => Math.abs(v - stay[i]) > 0.5)) return false;
  if (note.scrollWidth > note.clientWidth + 1) return false; // a word does not fit its column
  const c = card.getBoundingClientRect();
  const right = c.right - (parseFloat(getComputedStyle(card).paddingRight) || 0);
  const n = note.getBoundingClientRect();
  if (n.right > right + 0.5 || n.bottom > c.bottom - 5) return false;
  // Never taller than the Pay button (2.75rem, so it grows with the phone's text size), also where only the Paid pill is left.
  if (n.height > 2.75 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) + 0.5) return false;
  const names = card.querySelector('.sched-main')?.getBoundingClientRect();
  if (names && n.top < names.bottom - 0.5) return false;
  // Buttons, tags and links anywhere on the card (the line under the money row too): inside it, and none on top of another or of the words.
  const shown = [...card.querySelectorAll('.pay-btn, .pchip, .link-btn, .xt-incl, .credit-used-line')].filter((el) => el.getBoundingClientRect().width > 0);
  if (!shown.every(holdsItsWords)) return false;
  const tags = shown.map((el) => el.getBoundingClientRect());
  return tags.every((r, i) => r.right <= right + 0.5 && r.bottom <= c.bottom - 3 && !touches(r, n) && tags.every((o, j) => j <= i || !touches(r, o)));
}

/** What each money row was last fitted to, so a screen refresh that changes nothing costs nothing. */
const fitted = new WeakMap<HTMLElement, string>();

/** Everything a fit depends on: the card's size, where the money row sits in it, the phone's text size and every word on the card. */
function state(card: HTMLElement, money: HTMLElement): string {
  const top = Math.round(money.getBoundingClientRect().top - card.getBoundingClientRect().top);
  return `${card.clientWidth}|${card.offsetHeight}|${top}|${getComputedStyle(document.documentElement).fontSize}|${card.textContent}`;
}

export function fitNote(money: HTMLElement): void {
  const card = money.closest<HTMLElement>('.sched');
  const note = money.querySelector<HTMLElement>('[data-deadline-note]');
  if (!card || !note) {
    money.style.height = '';
    delete money.dataset.fit;
    fitted.delete(money);
    return;
  }
  if (money.dataset.fit && fitted.get(money) === state(card, money)) return;
  // The card as it is without the note: its height, the money row's height and where Pay sits.
  money.style.height = '';
  money.dataset.fit = 'off';
  const height = card.offsetHeight;
  const row = money.offsetHeight;
  const stay = anchors(card, money);
  let pick: { fit: string; held: string; height: number } | null = null; // the first that is no taller, else the least tall
  search: for (const fit of NOTE_FITS) {
    money.dataset.fit = fit;
    for (const held of ['', `${row}px`]) {
      money.style.height = held;
      if (!tidy(card, money, note, stay)) continue;
      const tall = card.offsetHeight;
      if (!pick || tall < pick.height) pick = { fit, held, height: tall };
      if (tall <= height) break search;
    }
  }
  money.dataset.fit = pick?.fit ?? 'grow';
  money.style.height = pick?.held ?? '';
  fitted.set(money, state(card, money));
}

/**
 * Keeps `ref`'s money row fitted: before every paint, once more after it (the page sets its game-day look on <html> after the cards have
 * measured, which moves the row), and when the card's width changes (a turned phone).
 */
export function useFitNote(ref: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const money = ref.current;
    if (!money) return;
    fitNote(money);
    const card = money.closest<HTMLElement>('.sched');
    if (!card || typeof ResizeObserver === 'undefined') return;
    let width = card.clientWidth;
    const watch = new ResizeObserver(() => {
      if (card.clientWidth === width) return;
      width = card.clientWidth;
      fitNote(money);
    });
    watch.observe(card);
    return () => watch.disconnect();
  });
  useEffect(() => {
    if (ref.current) fitNote(ref.current);
  });
}
