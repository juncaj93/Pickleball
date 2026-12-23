import { useEffect, useState } from 'react';
import { api } from '../../lib';
import './past-guests.css';

/**
 * Zip 187: that host's own past guests as buttons under the name box on "Add a guest". Loaded only when the sheet opens (admin's first load
 * stays as it was). `taken`: the guests already on this game, never offered. No past guests, or no answer: nothing is drawn.
 */
export default function PastGuests({ hostId, hostName, taken, value, onPick }: { hostId: string; hostName: string; taken: string[]; value: string; onPick: (name: string) => void }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let gone = false;
    api<{ names: string[] }>('GET', `/api/admin/players/${hostId}/past-guests`).then(
      (d) => !gone && setNames(d.names),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [hostId]);
  // The same name whatever the capitals (shared/guestSpot.ts sameGuest).
  const on = new Set(taken.map((n) => n.toLowerCase()));
  const offered = names.filter((n) => !on.has(n.toLowerCase()));
  if (!offered.length) return null;
  return (
    <div className="ps-past-guests" role="group" aria-label={`${hostName}’s past guests`} data-ps-past-guests>
      {offered.map((n) => (
        <button key={n} type="button" className="ps-past-guest" aria-pressed={value === n} onClick={() => onPick(n)}>
          {n}
        </button>
      ))}
    </div>
  );
}
