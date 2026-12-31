import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextTasks } from '../shared/tasks';
import { MARKS, OPTS, SCENARIO, ticks } from './tick-scenarios';

// Nov 1, 2026 (Alex): the booking alerts say "Then set it to Booked" instead of "Then tap I booked it"
// (there is no I booked it button any more). This proves that wording is the ONLY change to every card
// and alert the brain makes from Oct 14 to Nov 27: putting the old words back gives the fingerprint
// stored in tests/fixtures/tick-golden.json before the change.
// Zip 8 (Nov 6): the finalize reminder moved to 10:30 PM game night, so the finalize cards appear later and their alert time
// changed; every other card was checked identical to the old code at every tick of the sweep, and the alert lines in
// tick-golden.json changed only for finalize. Fingerprints recomputed then (the Zip 7 ones were cdec146b... and d4cad9c0...).
// Zip 11 (Nov 7): the unused "I booked it" button and the game-day check (6:15 / 7:15 AM, already off under TEXTS_R2) were deleted. A
// one-off check ran the old brain (main, fb44afc) and the new one at all 12,684 ticks of both sweeps: the new cards and alerts were the old
// ones minus exactly those two things. tick-golden.json lost only its 9 ":gameday" lines. Fingerprints recomputed then (the Zip 8 ones
// were 5ce16421... and c3237a05...).
// Zip 131 (Dec 5): the booking alerts end at the Book link ("Then set it to Booked" went: the CourtReserve sync fills the court). The
// fingerprint test puts that line back too, so the stored fingerprint still proves nothing else moved.
// Zip 195: the sweep uses the words the site has sent since TEXTS_R2 went on ("Tonight", "Tomorrow"), the only ones left in the code.
// Fingerprints recomputed with the code before Zip 195 and that switch on (the older words gave 9a828865... and 840b8974...).
// Zip 204 follow-up (Alex, Dec 29, 2026): the cancel checklist says "Cancel court", not "Cancel the court"; put back below like the rest.
// Zip 207 fixes (Alex, Dec 29, 2026): the same checklist says "Cancel game", not "Cancel the session"; put back below too.
// Zip 212 (Dec 30, the 10 PM final call): a cancel follow-up within 30 minutes of the final call, and a last call due with it, are no
// longer alerts of the card. A one-off check ran main's brain and the new one at all 12,684 ticks of both sweeps: identical once those
// four alerts are taken out (two 7:00 PM games' follow-ups; one 8:00 PM game's last call and follow-up). Fingerprints recomputed then
// (before: 8762402f... and 877b5082...).
// Alex, Dec 30, 2026: the cancel follow-up (and the early warning, off in this sweep) is gone. Old brain against new at all ticks: identical
// once those alerts are taken out. Fingerprints recomputed then (before: 8574297a... and 7099fc9e...).
const OLD_CARDS = { noMarks: 'aebe74326eaf5de04415b3a3535b5adad8e8ccf5e548bcb3e201c9b63222c2b1', withMarks: '0acb3d6dd5fd3a87fe52cb0839efd5ae5fee6287823ca4adf787f595bb988dd0' };

describe('booking alert wording', () => {
  for (const [name, marks] of [['noMarks', new Set<string>()], ['withMarks', MARKS]] as const) {
    it(`only "Then tap I booked it" went, the alerts end at the Book link (${name})`, { timeout: 30_000 }, () => {
      const back = createHash('sha256');
      let seen = 0;
      for (const now of ticks()) {
        const json = JSON.stringify(nextTasks(now, SCENARIO, marks, OPTS));
        seen += json.split('. Book: ').length - 1;
        expect(json).not.toContain('Then set it to Booked');
        expect(json).not.toContain('Then tap I booked it');
        // Zip 78 (one look): "Booking for Tue Nov 17 opens at 7:00 AM.", "Now cancel the game" and the curly apostrophe are the only other
        // word changes since; put them back too, so the old fingerprint still proves nothing else moved.
        const old = json
          .replace(/(\. Book: [^"\\]+)"/g, `$1\\nThen tap I booked it: ${OPTS.links.admin}"`)
          .replaceAll('Booking for ', '')
          .replaceAll('Now cancel the game', 'Now cancel the session')
          .replaceAll('"label":"Cancel game"', '"label":"Cancel the session"')
          .replaceAll('"label":"Cancel court"', '"label":"Cancel the court"')
          .replaceAll('’', "'");
        back.update(old);
      }
      expect(seen).toBeGreaterThan(0);
      expect(back.digest('hex')).toBe(OLD_CARDS[name]);
    });
  }

  it('the golden file holds the new words', () => {
    const golden = readFileSync(new URL('./fixtures/tick-golden.json', import.meta.url), 'utf8');
    expect(golden).toContain('. Book: ');
    expect(golden).not.toContain('Then set it to Booked');
    expect(golden).not.toContain('tap I booked it');
  });
});
