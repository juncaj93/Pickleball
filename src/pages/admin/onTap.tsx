import { type ComponentType, useEffect, useState } from 'react';
import { useToast } from '../../ui';
import type { EditGameProps } from './EditGame';

/**
 * A sheet's inside that has its own file, so the first download of Admin stays small (Zip 183's setup sheet; Zip 185, Edit game too). `.load()`
 * fetches it ahead of the tap (when a gear opens, or in the quiet after Home loads). No signal: a line and the sheet closes; the next tap asks again.
 */
export function onTap<P extends object>(get: () => Promise<ComponentType<P>>, close: (p: P) => void) {
  let code: ComponentType<P> | null = null;
  const load = () => get().then((c) => (code = c));
  function OnTap(p: P) {
    const toast = useToast();
    const [Code, setCode] = useState(() => code);
    useEffect(() => {
      if (Code) return;
      let live = true;
      load().then(
        (c) => live && setCode(() => c),
        () => {
          if (!live) return;
          toast('That did not load. Check your signal and try again.', 'error');
          close(p);
        },
      );
      return () => {
        live = false;
      };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return Code ? <Code {...p} /> : null;
  }
  return Object.assign(OnTap, { load });
}

/** The Edit game form (EditGame.tsx): GameMenu.tsx and tabFiles.ts ask for it ahead. */
export const EditGameForm = onTap<EditGameProps>(() => import('./EditGame').then((m) => m.EditGameForm), (p) => p.onDone(false, false));
