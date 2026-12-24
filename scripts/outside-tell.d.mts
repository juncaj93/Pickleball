export type Told = { real?: boolean; test?: boolean };
export type Say = { key: 'real' | 'test'; down: boolean };
type Env = Record<string, string | undefined>;
export function eastern(ms: number): string;
export function words(o: { down: boolean; test: boolean; problems: string[]; now: number }): string;
export function plan(o: { fine: boolean; pretend: boolean; state: Told }): Say[];
export function send(env: Env, text: string, doFetch?: typeof fetch): Promise<void>;
export function tell(o: { env: Env; fine: boolean; pretend: boolean; problems: string[]; state: Told; remember: (next: Told) => void; fetch?: typeof fetch; now?: number }): Promise<Say[]>;
