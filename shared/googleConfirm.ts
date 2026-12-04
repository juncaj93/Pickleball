// Zip 122: Google's "Gmail Forwarding Confirmation" email, read the LIGHT way. The full mail parser costs about 7 to 8 ms of the free
// plan's 10 ms CPU on a cold start (seen on the live Worker), so for this one message type nothing is parsed in full: only the first
// 30 KB of the raw message is looked at, its headers and the one text part are decoded by hand, and Alex reads the code and the confirm
// link himself in the Telegram (the subject, plus the first 600 characters of the text). The code is NOT hunted for in the body.
// Pure functions: no packages, no clock, no network. Nothing here is stored; the Worker sends the result on and forgets it.
import { bareAddress, GOOGLE_FORWARDING_SENDER, htmlToLines } from './waitlistEmail';

/** How much of the raw message is read. */
export const LIGHT_READ_BYTES = 30 * 1024;
/** How much of the text goes into the Telegram. */
export const BODY_CHARS = 600;
export const SUBJECT_CHARS = 300;

export interface GoogleConfirmation {
  /** The subject line, as written (control characters removed). */
  subject: string;
  /** The first 600 characters of the plain text (the HTML with its tags stripped when there is no text part). */
  body: string;
  /** Digits from a "(#123456789)" in the subject, or null. */
  code: string | null;
}

const latin1 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
};

function decodeBytes(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset.trim().replace(/^"|"$/g, '').toLowerCase() || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** Quoted-printable text (as latin1 characters) to its bytes: "=3D" is "=", a "=" at the end of a line joins the lines. */
export function qpBytes(s: string): Uint8Array {
  const joined = s.replace(/=\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < joined.length; i++) {
    const c = joined.charCodeAt(i);
    if (c === 61 && /^[0-9a-fA-F]{2}$/.test(joined.slice(i + 1, i + 3))) {
      out.push(parseInt(joined.slice(i + 1, i + 3), 16));
      i += 2;
    } else out.push(c & 0xff);
  }
  return Uint8Array.from(out);
}

function base64Bytes(s: string): Uint8Array {
  try {
    const t = s.replace(/[^A-Za-z0-9+/]/g, '');
    return Uint8Array.from(atob(t.padEnd(Math.ceil(t.length / 4) * 4, '=')), (ch) => ch.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
}

/** RFC 2047 words in a header ("=?UTF-8?B?...?=" and "=?UTF-8?Q?...?=") to text. */
export function decodeWords(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g, (_all, cs: string, enc: string, data: string) =>
      decodeBytes(enc.toLowerCase() === 'b' ? base64Bytes(data) : qpBytes(data.replace(/_/g, ' ')), cs),
    );
}

interface Headers {
  get(name: string): string;
}

/** The header block and the body of a message or part (split at the first blank line), headers unfolded and looked up by lower-case name. */
function split(raw: string): { headers: Headers; body: string } {
  const m = /\r?\n\r?\n/.exec(raw);
  const head = m ? raw.slice(0, m.index) : raw;
  const body = m ? raw.slice(m.index + m[0].length) : '';
  const map = new Map<string, string>();
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) {
      const k = line.slice(0, i).trim().toLowerCase();
      if (!map.has(k)) map.set(k, line.slice(i + 1).trim());
    }
  }
  return { headers: { get: (n) => map.get(n) ?? '' }, body };
}

const param = (value: string, name: string): string => {
  const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(value);
  return m ? (m[1] ?? m[2] ?? '') : '';
};

/** The decoded text of one part, or '' (not text, or nothing readable). */
function partText(headers: Headers, body: string): { plain: string; html: string } {
  const type = headers.get('content-type').toLowerCase();
  const enc = headers.get('content-transfer-encoding').toLowerCase();
  const charset = param(headers.get('content-type'), 'charset') || 'utf-8';
  const bytes = enc.includes('quoted-printable') ? qpBytes(body) : enc.includes('base64') ? base64Bytes(body) : Uint8Array.from(body, (c) => c.charCodeAt(0) & 0xff);
  if (type.startsWith('text/html')) return { plain: '', html: decodeBytes(bytes, charset) };
  if (type === '' || type.startsWith('text/plain')) return { plain: decodeBytes(bytes, charset), html: '' };
  return { plain: '', html: '' };
}

/** Walk the parts (up to 3 levels of multipart) and keep the first text part and the first html part. */
function collect(headers: Headers, body: string, depth: number, found: { plain: string; html: string }): void {
  const type = headers.get('content-type');
  if (/^\s*multipart\//i.test(type) && depth < 3) {
    const boundary = param(type, 'boundary');
    if (!boundary) return;
    const marker = `--${boundary}`;
    const pieces = body.split(marker).slice(1);
    for (const piece of pieces) {
      if (piece.startsWith('--')) break; // the closing marker
      const p = split(piece.replace(/^\r?\n/, ''));
      collect(p.headers, p.body, depth + 1, found);
    }
    return;
  }
  const t = partText(headers, body);
  if (t.plain && !found.plain) found.plain = t.plain;
  if (t.html && !found.html) found.html = t.html;
}

const clean = (s: string) =>
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, '');

/** At most `n` characters, never cutting a character in half. */
export function cut(s: string, n: number): string {
  const t = s.length > n ? s.slice(0, n) : s;
  return /[\ud800-\udbff]$/.test(t) ? t.slice(0, -1) : t;
}

/** Text lines tidied for a message: line ends unified, trailing spaces and runs of blank lines gone. */
export function tidy(text: string): string {
  return clean(text.replace(/\r\n?/g, '\n'))
    .split('\n')
    .map((l) => l.replace(/[ \t ]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Is it from Google's forwarding sender, and about Alex's own account? Cheap, decided on the headers (and the subject) alone first. */
function fromGoogle(envelopeFrom: string, fromHeader: string): boolean {
  return bareAddress(envelopeFrom) === GOOGLE_FORWARDING_SENDER || bareAddress(fromHeader) === GOOGLE_FORWARDING_SENDER;
}

/**
 * Google's forwarding confirmation, read from the first 30 KB of the raw message, or null (not that message: anything else goes on to the
 * normal reading). The envelope sender or the From header must be forwarding-noreply@google.com, the subject must hold "Gmail
 * Forwarding Confirmation" (Google writes "(#123456789) Gmail Forwarding Confirmation - Receive Mail from ..."), and Alex's own address
 * must be in it as a whole word (another account forwarding here is not his).
 */
export function readGoogleConfirmation(envelopeFrom: string, raw: Uint8Array): GoogleConfirmation | null {
  const text = latin1(raw.subarray(0, LIGHT_READ_BYTES));
  const top = split(text);
  if (!fromGoogle(envelopeFrom, decodeWords(top.headers.get('from')))) return null;
  const subject = clean(decodeWords(top.headers.get('subject'))).trim();
  if (!/gmail\s+forwarding\s+confirmation/i.test(subject)) return null;
  const found = { plain: '', html: '' };
  collect(top.headers, top.body, 0, found);
  const body = tidy(found.plain || (found.html ? htmlToLines(found.html).join('\n') : ''));
  if (!/(^|[^a-z0-9._+-])juncaj93@gmail\.com(?![a-z0-9._-])/i.test(`${subject}\n${body}`)) return null;
  const code = /\(#\s*(\d{4,10})\s*\)/.exec(subject)?.[1] ?? null;
  return { subject: cut(subject, SUBJECT_CHARS), body: cut(body, BODY_CHARS), code };
}

/** The Telegram's words: the code line first when the subject had one, then the subject, then the start of the text. */
export function googleConfirmationMessage(c: GoogleConfirmation): string {
  return [c.code ? `Gmail forwarding code: ${c.code}` : null, c.subject, c.body ? `\n${c.body}` : null].filter((x) => x !== null).join('\n');
}

/** What the site accepts from the Worker for this message (anything off shape is refused), tidied again on the way in. */
export function verifyGoogleConfirmation(body: Record<string, unknown>): GoogleConfirmation | null {
  if (typeof body.subject !== 'string' || typeof body.body !== 'string') return null;
  if (body.code !== null && !(typeof body.code === 'string' && /^\d{4,10}$/.test(body.code))) return null;
  const subject = cut(clean(body.subject).replace(/\s+/g, ' ').trim(), SUBJECT_CHARS);
  if (!subject) return null;
  return { subject, body: cut(tidy(body.body), BODY_CHARS), code: body.code as string | null };
}
