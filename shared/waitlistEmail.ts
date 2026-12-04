// Zip 122: the CourtReserve waitlist email, read for the Telegram it becomes. Plain functions, no packages, no clock, no network: the clock
// Worker (worker/waitlistMail.ts) hands in what a MIME parser found (subject, html, text, addresses) and gets back either the few facts
// to send to the site, or nothing (the email is dropped). The SITE then checks every fact again (server/waitlistEmail.ts), so a wrong
// Worker or a forged request can never put a stranger's link into a Telegram.
//
// Two kinds of mail are recognised, everything else is dropped without a trace:
//   1. the waitlist email forwarded from Alex's Gmail   -> a slot (date, time, court, the "Reserve Now" link) or "unreadable"
//   2. Google's "Gmail Forwarding Confirmation"          -> the code and the confirm link
// The "Remove from Waitlist" and "Notification Preferences" links (and Google's reject link) are never read into any result.

/** An email body (html or text) longer than this is dropped unread. */
export const MAX_BODY_CHARS = 100_000;
/** ... and one with more than this many "<" is not an email a person's club sent (the sample has a few hundred). */
export const MAX_TAGS = 1500;

/** The only Gmail account whose forwards are believed. */
export const ALLOWED_GMAIL = 'juncaj93@gmail.com';
/** Google's sender for the forwarding confirmation. */
export const GOOGLE_FORWARDING_SENDER = 'forwarding-noreply@google.com';

function countChar(s: string, ch: string): number {
  let n = 0;
  for (let i = s.indexOf(ch); i >= 0; i = s.indexOf(ch, i + 1)) n++;
  return n;
}

/** What the Worker reads out of a message (the parser's job). */
export interface MailFacts {
  /** The SMTP envelope sender (what Cloudflare calls `from`). */
  envelopeFrom: string;
  /** The address inside the From header, if any. */
  fromAddress: string;
  /** Values of the X-Forwarded-For header(s), as written. */
  forwardedHeaders: string[];
  subject: string;
  html: string;
  text: string;
  /** The email's own Date header, in ms, when it has a sane one. */
  dateMs: number | null;
}

/** A slot as the Worker sends it: no year yet (the email has none). */
export interface SlotFacts {
  /** 'Wed' */
  weekday: string;
  /** 1 to 12 */
  month: number;
  /** 1 to 31 */
  day: number;
  /** 24-hour clock */
  hour: number;
  minute: number;
  /** 'Court #8' */
  court: string;
  /** The "Reserve Now" address, https only, on CourtReserve. null when the email's link is not on CourtReserve (a tracking redirect) or there is none: the site then uses its own CourtReserve booking link. A redirect address is never passed on. */
  link: string | null;
  /** The email's own date, used to pick the year. */
  emailDateMs: number | null;
}

export type Parsed =
  | { kind: 'slot'; slot: SlotFacts }
  | { kind: 'unreadable' }
  | { kind: 'gmail_code'; code: string; link: string | null }
  /** Google's confirmation for Alex's account arrived but no code could be read in it (told once, so the fault is never silent). */
  | { kind: 'gmail_unreadable' };

// ---------- addresses and the sender allow-list ----------

const lower = (s: string) => s.trim().toLowerCase();

/** "Name <a@b.c>" or "a@b.c" -> "a@b.c" (lower case), or '' */
export function bareAddress(s: string): string {
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(s) ?? /([^<>\s,;"]+@[^<>\s,;"]+)/.exec(s);
  return m ? lower(m[1]) : '';
}

/** Is this address Alex's own Gmail, with or without a "+tag" (Gmail writes the envelope sender of a forward like juncaj93+caf_=...@gmail.com)? */
export function isAlexGmail(addr: string): boolean {
  const m = /^([^@+\s]+)(\+[^@\s]*)?@(gmail|googlemail)\.com$/.exec(lower(addr));
  return !!m && m[1] === ALLOWED_GMAIL.split('@')[0];
}

/**
 * Did Alex's Gmail forward this? Either the envelope sender is his Gmail (Gmail rewrites it for forwards), or Gmail's own
 * "X-Forwarded-For: juncaj93@gmail.com <the new address>" header names him as the account that forwarded it.
 */
export function forwardedByAlex(m: Pick<MailFacts, 'envelopeFrom' | 'forwardedHeaders'>): boolean {
  if (isAlexGmail(bareAddress(m.envelopeFrom))) return true;
  return m.forwardedHeaders.some((h) => h.split(/[\s,;]+/).some((tok) => isAlexGmail(bareAddress(tok))));
}

// ---------- html and text ----------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: '...', zwnj: '', zwj: '', shy: '' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/** Lines of readable text out of HTML (block ends become line breaks; scripts, styles and comments are gone). */
export function htmlToLines(html: string): string[] {
  const text = decodeEntities(
    html
      .replace(/<!--[\s\S]{0,3000}?-->/g, ' ')
      .replace(/<(script|style|head)\b[\s\S]{0,3000}?<\/\1\s*>/gi, ' ')
      .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6]|table|td|th|section|article)\s*>/gi, '\n')
      .replace(/<[^>]{0,1000}>/g, ' '),
  );
  return textToLines(text);
}

export function textToLines(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/[\s\u00a0\u200b-\u200d\ufeff]+/g, ' ').trim())
    .filter((l) => l.length > 0);
}

interface Anchor {
  href: string;
  text: string;
}

/** Every <a href> with its words (tags inside removed). Hrefs are entity-decoded (&amp; -> &). */
export function anchors(html: string): Anchor[] {
  const out: Anchor[] = [];
  for (const m of html.matchAll(/<a\b([^>]{0,2000})>([\s\S]{0,2000}?)<\/a\s*>/gi)) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1]);
    if (!href) continue;
    out.push({ href: decodeEntities((href[1] ?? href[2] ?? href[3] ?? '').trim()), text: decodeEntities(m[2].replace(/<[^>]{0,2000}>/g, ' ')).replace(/[\s\u00a0]+/g, ' ').trim() });
  }
  return out;
}

// ---------- link safety ----------

/** A web address that is https, has no user name, password or port, and (when `host` is given) sits on a host `host` accepts. */
export function safeHttps(raw: string, host?: (h: string) => boolean): string | null {
  const s = raw.trim();
  // eslint-disable-next-line no-control-regex
  if (s.length === 0 || s.length > 2000 || /[\s<>"'\\\u0000-\u001f]/.test(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  if (host && !host(u.hostname.toLowerCase())) return null;
  return u.href;
}

/** courtreserve.com and its sub-hosts (app., mobileapp., ...). Nothing that merely ends with those letters. */
export const isCourtReserveHost = (h: string): boolean => h === 'courtreserve.com' || h.endsWith('.courtreserve.com');
/** Where Google's confirm link lives. */
export const isGoogleSettingsHost = (h: string): boolean => h === 'mail-settings.google.com';

// ---------- the waitlist email ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SHORT_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DATE_RE = /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i;
const TIME_RE = /\b(\d{1,2}):(\d{2})\s*([ap])\.?m\.?(?![a-z])/i;

/** The subject says "Waitlist Notification" and the body has the waitlist email's own words or its Reserve Now link. */
export function looksLikeWaitlist(m: Pick<MailFacts, 'subject' | 'html' | 'text'>): boolean {
  if (!/waitlist\s+notification/i.test(m.subject)) return false;
  return /reserve\s+now|reservation\s+slots?\s+(are\s+)?(currently\s+)?available|spaces\s+are\s+available/i.test(`${m.html}\n${m.text}`);
}

/** The "Reserve Now" address: the link whose words are exactly that; in plain text, the address right after those words. Never any other link. */
export function reserveNowLink(m: Pick<MailFacts, 'html' | 'text'>): string | null {
  for (const a of anchors(m.html)) {
    if (/^reserve now\W*$/i.test(a.text)) {
      const ok = safeHttps(a.href, isCourtReserveHost);
      if (ok) return ok;
    }
  }
  // Plain-text version: "Reserve Now: https://..." / "Reserve Now <https://...>" / "[Reserve Now](https://...)" / the address on the next line.
  const text = m.text || htmlToLines(m.html).join('\n');
  const t = /reserve\s+now[\s:\-[\]()<>|]*(https?:\/\/[^\s<>()[\]"']+)/i.exec(text);
  return t ? safeHttps(t[1], isCourtReserveHost) : null;
}

function bodyLines(m: Pick<MailFacts, 'html' | 'text'>): string[] {
  const fromHtml = m.html ? htmlToLines(m.html) : [];
  return fromHtml.length > 0 ? fromHtml : textToLines(m.text);
}

/** The slot's date, time and court from the lines under "Details" (or the whole body when there is no such heading). */
function slotLines(lines: string[]): { date: RegExpExecArray; time: RegExpExecArray; court: string } | null {
  const from = lines.findIndex((l) => /^details:?$/i.test(l));
  const scope = from >= 0 ? lines.slice(from + 1) : lines;
  const di = scope.findIndex((l) => DATE_RE.test(l));
  if (di < 0) return null;
  const date = DATE_RE.exec(scope[di]) as RegExpExecArray;
  // The time is on the date's line or one of the next few; the court follows the time (or shares its line).
  const rest = scope.slice(di);
  const ti = rest.findIndex((l) => TIME_RE.test(l));
  if (ti < 0 || ti > 3) return null;
  const time = TIME_RE.exec(rest[ti]) as RegExpExecArray;
  const after = [rest[ti].slice(time.index + time[0].length), ...rest.slice(ti + 1, ti + 4)];
  // "Court #8 - Pickleball" (or "7:30 PM - 9:00 PM Court #8") -> "Court #8": the court's number, wherever it sits on the line.
  const found = after.map((l) => /\bcourt\s*#?\s*(\d{1,3})\b/i.exec(l)).find((x) => x);
  if (!found) return null;
  return { date, time, court: `Court #${Number(found[1])}` };
}

/** What the site accepts as a court: "Court #" and a number, nothing else (no free text can reach the Telegram). */
export const COURT_OK = /^Court #\d{1,3}$/;

/** The waitlist email's slot, or null when the date, time or court cannot be read. A Reserve Now link that is missing or not on CourtReserve is not a reason to go quiet: the slot goes with link null. */
export function readSlot(m: Pick<MailFacts, 'html' | 'text' | 'dateMs'>): SlotFacts | null {
  const found = slotLines(bodyLines(m));
  const link = reserveNowLink(m);
  if (!found) return null;
  const month = MONTHS.indexOf(found.date[2].toLowerCase()) + 1;
  const day = Number(found.date[3]);
  let hour = Number(found.time[1]);
  const minute = Number(found.time[2]);
  if (month < 1 || day < 1 || day > 31 || hour < 1 || hour > 12 || minute > 59) return null;
  hour = (hour % 12) + (found.time[3].toLowerCase() === 'p' ? 12 : 0);
  const court = found.court;
  if (!COURT_OK.test(court)) return null;
  const weekday = SHORT_DAY[WEEKDAYS.indexOf(found.date[1].toLowerCase())];
  return { weekday, month, day, hour, minute, court, link, emailDateMs: m.dateMs };
}

// ---------- Google's forwarding confirmation ----------

/**
 * Google's one message type: from forwarding-noreply@google.com, "Gmail Forwarding Confirmation" in the subject (Google writes
 * "(#123456789) Gmail Forwarding Confirmation - Receive Mail from ..." with the code in front, so the words may sit anywhere in the
 * subject), and asking on behalf of Alex's own account.
 */
export function isGmailConfirmation(m: MailFacts): boolean {
  const sender = [bareAddress(m.envelopeFrom), m.fromAddress.toLowerCase()];
  if (!sender.includes(GOOGLE_FORWARDING_SENDER)) return false;
  if (!/gmail\s+forwarding\s+confirmation/i.test(m.subject)) return false;
  // Only for Alex's own account asking: another Gmail account forwarding here is not his.
  // The address as a whole word: "ajuncaj93@gmail.com" (another account) does not count.
  return /(^|[^a-z0-9._+-])juncaj93@gmail\.com(?![a-z0-9._-])/i.test(`${m.subject}\n${m.html}\n${m.text}`);
}

/**
 * The confirmation code (digits only) and the confirm link (Google's "vf-" page; never the reject "uf-" link). The code is looked for in
 * the layouts Google has used, most reliable first: the subject's "(#123456789)"; "Confirmation code: 123456789" in the body; a 6 to 10
 * digit number after the words "confirmation code" (also "send the following confirmation code to <address>: 123456789"); and last, the
 * one lone 6 to 10 digit number in the body (outside any address).
 */
export function readConfirmation(m: Pick<MailFacts, 'subject' | 'html' | 'text'>): { code: string; link: string | null } | null {
  const text = `${bodyLines(m).join('\n')}\n${m.text}`;
  const noUrls = text.replace(/https?:\/\/\S+/gi, ' ').replace(/[^\s<>"']+@[^\s<>"']+/g, ' ');
  const code =
    /\(#\s*(\d{4,10})\s*\)/.exec(m.subject)?.[1] ??
    /confirmation\s+code\s*:?\s*(\d{4,10})\b/i.exec(noUrls)?.[1] ??
    /confirmation\s+code[^\d]{0,200}?(?<![\d])(\d{6,10})(?![\d])/i.exec(text.replace(/https?:\/\/\S+/gi, ' '))?.[1] ??
    lone(noUrls);
  if (!code) return null;
  const urls = [...anchors(m.html).map((a) => a.href), ...(text.match(/https:\/\/[^\s<>()[\]"']+/g) ?? [])];
  const vf = urls.map((u) => safeHttps(u, isGoogleSettingsHost)).find((u): u is string => !!u && /^\/mail\/vf-/.test(new URL(u).pathname));
  return { code, link: vf ?? null };
}

/** The only 6 to 10 digit number in the text, or undefined (none, or more than one different one). */
function lone(text: string): string | undefined {
  const found = [...new Set(text.match(/(?<![\d])\d{6,10}(?![\d])/g) ?? [])];
  return found.length === 1 ? found[0] : undefined;
}

// ---------- the whole decision ----------

/**
 * What to do with a message: a Parsed result to send to the site, or null to drop it silently (wrong sender, wrong subject,
 * anything that is neither of the two kinds). Pure: the same mail always gives the same answer.
 */
export function classifyMail(m: MailFacts): Parsed | null {
  // A real waitlist or Google email is a few KB. Anything this big is dropped unread (keeps the reading fast on a hostile message).
  if (m.html.length > MAX_BODY_CHARS || m.text.length > MAX_BODY_CHARS || countChar(m.html, '<') > MAX_TAGS) return null;
  if (isGmailConfirmation(m)) {
    const c = readConfirmation(m);
    // Google's confirmation for his account whose code cannot be read is told once, never silence (he removes the address and adds it again).
    return c ? { kind: 'gmail_code', code: c.code, link: c.link } : { kind: 'gmail_unreadable' };
  }
  if (!forwardedByAlex(m) || !looksLikeWaitlist(m)) return null;
  const slot = readSlot(m);
  return slot ? { kind: 'slot', slot } : { kind: 'unreadable' };
}

// ---------- the site's side: checking the POST, the year, the words ----------

/** What the site accepts from the Worker's POST. Anything off shape is refused (null). */
export function verifyBody(body: Record<string, unknown>): Parsed | null {
  if (body.kind === 'unreadable') return { kind: 'unreadable' };
  if (body.kind === 'gmail_unreadable') return { kind: 'gmail_unreadable' };
  if (body.kind === 'gmail_code') {
    if (typeof body.code !== 'string' || !/^\d{4,10}$/.test(body.code)) return null;
    const link = typeof body.link === 'string' ? safeHttps(body.link, isGoogleSettingsHost) : null;
    return { kind: 'gmail_code', code: body.code, link: link && /^\/mail\/vf-/.test(new URL(link).pathname) ? link : null };
  }
  if (body.kind !== 'slot') return null;
  const n = (k: string) => (typeof body[k] === 'number' && Number.isInteger(body[k]) ? (body[k] as number) : NaN);
  const month = n('month');
  const day = n('day');
  const hour = n('hour');
  const minute = n('minute');
  const weekday = typeof body.weekday === 'string' ? body.weekday : '';
  const court = typeof body.court === 'string' ? body.court : '';
  const link = typeof body.link === 'string' ? safeHttps(body.link, isCourtReserveHost) : null;
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59)) return null;
  // A link that is not on CourtReserve is null here too (the site's own booking link is used then); it is never passed on.
  if (!SHORT_DAY.includes(weekday) || !COURT_OK.test(court)) return null;
  const emailDateMs = typeof body.emailDateMs === 'number' && Number.isFinite(body.emailDateMs) ? body.emailDateMs : null;
  return { kind: 'slot', slot: { weekday, month, day, hour, minute, court, link, emailDateMs } };
}

/**
 * The year the email left out: the one (last, this or next, around the day the email came) in which that month and day fall on
 * the weekday it names, nearest to that day. null when no year fits (a made-up date).
 */
export function slotYear(slot: Pick<SlotFacts, 'weekday' | 'month' | 'day'>, aroundMs: number, tz: string, localYear: (ms: number, tz: string) => number): number | null {
  const y = localYear(aroundMs, tz);
  let best: { year: number; gap: number } | null = null;
  for (const year of [y - 1, y, y + 1]) {
    const d = new Date(Date.UTC(year, slot.month - 1, slot.day, 12));
    if (d.getUTCMonth() !== slot.month - 1 || d.getUTCDate() !== slot.day) continue; // Feb 30 and the like
    if (SHORT_DAY[d.getUTCDay()] !== slot.weekday) continue;
    const gap = Math.abs(d.getTime() - aroundMs);
    if (!best || gap < best.gap) best = { year, gap };
  }
  return best ? best.year : null;
}

/** "Court opened: Wed Dec 2, 7:30 PM, Court #8. Book now: <link>" (the linker turns "Book now" into the tappable words). */
export function slotMessage(slot: Pick<SlotFacts, 'weekday' | 'month' | 'day' | 'hour' | 'minute' | 'court'>, link: string): string {
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][slot.month - 1];
  const h12 = slot.hour % 12 === 0 ? 12 : slot.hour % 12;
  const time = `${h12}:${String(slot.minute).padStart(2, '0')} ${slot.hour >= 12 ? 'PM' : 'AM'}`;
  return `Court opened: ${slot.weekday} ${month} ${slot.day}, ${time}, ${slot.court}. Book now: ${link}`;
}

export const GMAIL_UNREADABLE_MESSAGE = 'Gmail sent the forwarding confirmation but I could not read the code. In Gmail, remove the address and add it again.';
export const UNREADABLE_MESSAGE = 'A CourtReserve waitlist email came in but I could not read it. Check your email.';

export function codeMessage(code: string, link: string | null): string {
  return link ? `Gmail forwarding code: ${code}. Confirm it: ${link}` : `Gmail forwarding code: ${code}`;
}
