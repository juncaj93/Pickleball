// Zip 122: the light way to read a forwarded message, shared by Google's confirmation (shared/googleConfirm.ts) and the CourtReserve waitlist
// email (shared/lightWaitlist.ts). The full mail parser (postal-mime) cost 7 to 8 ms of the free plan's 10 ms CPU on a cold start, so
// nothing here is a parser: the first part of the raw message is turned into text, the header block is split off, and the one text part and
// the one HTML part are decoded by hand (quoted-printable, base64, the declared charset; up to 3 levels of multipart).
// Pure functions: no packages, no clock, no network. Nothing is stored.

export const latin1 = (bytes: Uint8Array) => {
  let s = '';
  // apply() takes the typed array as it is: spreading it walked every byte through the iterator, slow on a cold start.
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192) as unknown as number[]);
  return s;
};

export function decodeBytes(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset.trim().replace(/^"|"$/g, '').toLowerCase() || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** A string of characters 0 to 255 as the bytes they stand for (a plain loop: Array.from over a string is slow on a cold start). */
export function binaryBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Quoted-printable text (as latin1 characters) to its bytes: "=3D" is "=", a "=" at the end of a line joins the lines. */
export function qpBytes(s: string): Uint8Array {
  // One pass of the engine's own replace: soft line breaks gone, each "=XX" the character it stands for.
  return binaryBytes(s.replace(/=\r?\n/g, '').replace(/=([0-9a-fA-F]{2})/g, (_all, h: string) => String.fromCharCode(parseInt(h, 16))));
}

export function base64Bytes(s: string): Uint8Array {
  try {
    let t = s.replace(/[^A-Za-z0-9+/]/g, '');
    // A message cut off mid-way can end on a lone character that carries no whole byte: drop it.
    if (t.length % 4 === 1) t = t.slice(0, -1);
    return binaryBytes(atob(t.padEnd(Math.ceil(t.length / 4) * 4, '=')));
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

export interface Headers {
  get(name: string): string;
  /** Every value of a header that may repeat (X-Forwarded-For), in order. */
  all(name: string): string[];
}

/** The header block and the body of a message or part (split at the first blank line), headers unfolded and looked up by lower-case name. */
export function split(raw: string): { headers: Headers; body: string } {
  const m = /\r?\n\r?\n/.exec(raw);
  const head = m ? raw.slice(0, m.index) : raw;
  const body = m ? raw.slice(m.index + m[0].length) : '';
  const map = new Map<string, string[]>();
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) {
      const k = line.slice(0, i).trim().toLowerCase();
      const list = map.get(k);
      if (list) list.push(line.slice(i + 1).trim());
      else map.set(k, [line.slice(i + 1).trim()]);
    }
  }
  return { headers: { get: (n) => map.get(n)?.[0] ?? '', all: (n) => map.get(n) ?? [] }, body };
}

export const param = (value: string, name: string): string => {
  const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(value);
  return m ? (m[1] ?? m[2] ?? '') : '';
};

/** The decoded text of one part, or '' (not text, or nothing readable). */
function partText(headers: Headers, body: string): { plain: string; html: string } {
  const type = headers.get('content-type').toLowerCase();
  const enc = headers.get('content-transfer-encoding').toLowerCase();
  const charset = param(headers.get('content-type'), 'charset') || 'utf-8';
  const bytes = enc.includes('quoted-printable') ? qpBytes(body) : enc.includes('base64') ? base64Bytes(body) : binaryBytes(body);
  if (type.startsWith('text/html')) return { plain: '', html: decodeBytes(bytes, charset) };
  if (type === '' || type.startsWith('text/plain')) return { plain: decodeBytes(bytes, charset), html: '' };
  return { plain: '', html: '' };
}

/** Walk the parts (up to 3 levels of multipart) and keep the first text part and the first html part. */
export function collect(headers: Headers, body: string, depth: number, found: { plain: string; html: string }): void {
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

export const clean = (s: string) =>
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

