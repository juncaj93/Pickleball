// Zip 182 (🎾182.followups, Alex): "Who are you?" lists the names A to Z (capitals do not matter), with the organizer kept first. The server puts
// them in this order (server/player.ts), so the phone's saved copy, drawn first, shows the same order as the fresh answer.

const order = new Intl.Collator('en-US', { sensitivity: 'base', numeric: true });

export function namesInOrder<T extends { id: string; name: string }>(players: readonly T[], organizerId: string | null): T[] {
  return [...players].sort((a, b) => Number(b.id === organizerId) - Number(a.id === organizerId) || order.compare(a.name.trim(), b.name.trim()) || (a.id < b.id ? -1 : 1));
}
