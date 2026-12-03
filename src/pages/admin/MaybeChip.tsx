// Zip 119 (🎾119.late arrivals, picture 4): MIGHT BE LATE, one toggle chip per team (Locked doubles, Pick your partner: the teams card) or per
// player (Americano: the Rounds card), before the night starts. Off: a quiet outline, "Might be late". On: amber, "Might be late · sits first"
// (a second tag: "sits Round 2"). The server reorders only which round each team or player sits (shared/firstSit.ts); it shows only where a
// tag can do that (5 teams on 2 courts; an Americano night with sit-outs).
import "./maybe-chip119.css";

export function MaybeChip({
  tag,
  name,
  busy,
  onTap,
}: {
  tag: { words: string } | undefined;
  name: string;
  busy: boolean;
  onTap: (on: boolean) => void;
}) {
  const on = !!tag;
  return (
    <button
      type="button"
      className={on ? "mb-chip mb-on" : "mb-chip"}
      aria-pressed={on}
      aria-label={
        on
          ? `${name} might be late, ${tag!.words}. Tap to turn off.`
          : `${name} might be late`
      }
      disabled={busy}
      onClick={() => onTap(!on)}
      data-mb-chip={on ? tag!.words : "off"}
    >
      {on ? `Might be late · ${tag!.words}` : "Might be late"}
    </button>
  );
}
