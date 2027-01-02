// Zip 220 "New History": the round icon at the left of a History > Activity line (which one: shared/activityShort.ts activityIcon).
import type { ActivityIcon } from '../../../shared/activityShort';
import './activity-mark.css';

const PATHS: Partial<Record<ActivityIcon, string[]>> = {
  in: ['M8 3.9v8.2M3.9 8h8.2'],
  out: ['M3.9 8h8.2'],
  pay: ['M8 2.9v10.2', 'M10.3 5.9C9.9 4.9 9.1 4.4 8 4.4c-1.4 0-2.3.7-2.3 1.7 0 2.5 4.7 1.3 4.7 3.8 0 1.1-.9 1.7-2.4 1.7-1.2 0-2.1-.5-2.4-1.5'],
  venmo: [
    'M8 1.6A2.6 2.6 0 0 1 12.53 3.47A2.6 2.6 0 0 1 14.4 8A2.6 2.6 0 0 1 12.53 12.53A2.6 2.6 0 0 1 8 14.4A2.6 2.6 0 0 1 3.47 12.53A2.6 2.6 0 0 1 1.6 8A2.6 2.6 0 0 1 3.47 3.47A2.6 2.6 0 0 1 8 1.6Z',
    'M5.6 8.2l1.7 1.7 3.2-3.5',
  ],
};

export function ActivityMark({ icon }: { icon: ActivityIcon }) {
  const paths = PATHS[icon];
  return (
    <span className={`a-mark is-${icon}`} aria-hidden="true">
      {paths ? (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={icon === 'venmo' || icon === 'pay' ? 1.35 : 1.6} strokeLinecap="round" strokeLinejoin="round">
          {paths.map((d) => (
            <path key={d} d={d} />
          ))}
        </svg>
      ) : (
        <img src="/logo.png" alt="" width="20" height="20" />
      )}
    </span>
  );
}
