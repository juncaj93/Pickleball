// Copies the three money check files (scripts/integrity-checks*.sql, the ones run before and after every deploy) into server/integritySql.ts, so the
// weekly look (server/house.ts) asks the very same questions. Run after changing one of them: node scripts/make-integrity-ts.mjs
// (tests/zip185-house.test.ts fails when they differ).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const FILES = ['integrity-checks', 'integrity-checks-extension', 'integrity-checks-tournament'];
const here = (f) => fileURLToPath(new URL(f, import.meta.url));

export function integrityTs() {
  const list = FILES.map((f) =>
    readFileSync(here(`${f}.sql`), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*--/.test(l))
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n')
      .replace(/;$/, ''),
  );
  return `// Made by scripts/make-integrity-ts.mjs from scripts/integrity-checks*.sql. Never edited by hand.\nexport const INTEGRITY_SQL: readonly string[] = ${JSON.stringify(list, null, 2)};\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) writeFileSync(here('../server/integritySql.ts'), integrityTs());
