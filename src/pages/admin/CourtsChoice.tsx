// EditGame.tsx's (and this one's) styles stay in the first file, in the place they always had (like every tab's: tabFiles.ts).
import '../../admin-r3.css';

/** Zip 172: "Courts" with a small 1 | 2 segmented control (the site's one segmented look). Held until Save. */
export function CourtsChoice({ value, onPick }: { value: 1 | 2; onPick: (n: 1 | 2) => void }) {
  return (
    <div className="courts-choice" data-courts-choice={value}>
      <span className="courts-lab" aria-hidden="true">
        Courts
      </span>
      <div className="segmented courts-seg" role="group" aria-label="Courts">
        {([1, 2] as const).map((n) => (
          <button key={n} type="button" aria-pressed={value === n} data-courts={n} onClick={() => value !== n && onPick(n)}>
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
