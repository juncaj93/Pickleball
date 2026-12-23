export type Get = (path: string) => Promise<{ status: number; text: string }>;
export function scriptOf(html: string): string | null;
export function look(get: Get, built?: string | null): Promise<{ problems: string[]; clockMinutes: number | null }>;
export function check(o: { get: Get; tries: number; waitMs: number; built?: string | null; sinceMs?: number | null; now?: () => number; sleep?: (ms: number) => Promise<unknown> }): Promise<string[]>;
