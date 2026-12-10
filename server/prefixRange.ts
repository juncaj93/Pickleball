// Zip 148: "names that start with X" as a range the database can jump to. `task LIKE 'X%'` (or substr(task, 1, n) = 'X') cannot use an index, so
// each such question read every switch row (about 70) to keep a few. `task >= lo AND task < hi` finds the same names by reading only them.
// hi is the prefix with its last character bumped by one ('venue_paid:' -> 'venue_paid;'). The names are ones this site writes itself, all in
// lower case, so LIKE's "capital letters count the same" never mattered.
export function prefixRange(prefix: string): [string, string] {
  return [prefix, prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1)];
}
