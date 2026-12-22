// Zip 159 (🎾159.venmo): a small DKIM checker, so the Venmo mail Worker can prove an email really was signed by Venmo before anything
// marks a player paid. DKIM is the signature a sending domain puts on every email: a hash of the body and of the chosen headers, signed with
// a private key whose public half the domain publishes in DNS (<selector>._domainkey.<domain>). Gmail forwarding keeps Venmo's signature,
// so it still checks out when the forwarded copy arrives. Nobody but Venmo can make a signature that checks out against Venmo's key.
//
// Why here and not Cloudflare's Authentication-Results header: Zip 122 never saw what Cloudflare writes there on a forwarded copy (its
// wording is unknown), and a header is only text: if Cloudflare did not add its own, a forger could write one. This check reads Venmo's key
// itself and does the maths, so it does not depend on anyone's header.
//
// RFC 6376, the parts real mail uses: a=rsa-sha256 only, c=simple or relaxed for headers and body, no l= (a signature that covers only the
// start of the body is refused: anything could be added after it), x= expiry honoured. The key lookup is handed in (the Worker asks DNS over
// HTTPS; tests hand in their own key). Pure otherwise: no clock but the one passed in, nothing stored.

export interface DkimKeyLookup {
  /** The TXT record at `name` (its strings joined), or null when there is none. */
  (name: string): Promise<string | null>;
}

export type DkimResult =
  /** `signature`: the b= value that checked out (base64). Two emails never share one; a re-forwarded copy of the same email has the same one. */
  | { ok: true; domain: string; selector: string; signedHeaders: string[]; timestampMs: number | null; signature: string }
  | { ok: false; reason: string };

/** One header field as it sits in the message: its name and its whole raw text (continuation lines included, no final line break). */
interface Field {
  name: string;
  raw: string;
}

/** The raw message as characters 0 to 255 (one per byte), split at the first empty line. Bare line feeds count as line ends too. */
export function splitRaw(raw: string): { fields: Field[]; body: string } | null {
  const text = raw.replace(/\r?\n/g, '\r\n');
  const at = text.indexOf('\r\n\r\n');
  const head = at >= 0 ? text.slice(0, at + 2) : text.endsWith('\r\n') ? text : `${text}\r\n`;
  const body = at >= 0 ? text.slice(at + 4) : '';
  const fields: Field[] = [];
  for (const line of head.split('\r\n')) {
    if (line === '') continue;
    if (/^[ \t]/.test(line)) {
      if (!fields.length) return null;
      fields[fields.length - 1].raw += `\r\n${line}`;
      continue;
    }
    const i = line.indexOf(':');
    if (i <= 0) return null;
    fields.push({ name: line.slice(0, i).trim().toLowerCase(), raw: line });
  }
  return { fields, body };
}

/** The tag list of a DKIM-Signature or a key record ("v=1; a=rsa-sha256; ..."), folding white space removed around names and values. */
export function tagList(value: string): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const part of value.split(';')) {
    if (!part.trim()) continue;
    const i = part.indexOf('=');
    if (i <= 0) return null;
    const name = part.slice(0, i).replace(/\s+/g, '').toLowerCase();
    if (!/^[a-z][a-z0-9_]*$/.test(name) || out.has(name)) return null;
    out.set(name, part.slice(i + 1).replace(/\r\n[ \t]/g, ' ').trim());
  }
  return out;
}

const valueOf = (f: Field) => f.raw.slice(f.raw.indexOf(':') + 1);

function canonHeader(f: Field, how: 'simple' | 'relaxed'): string {
  if (how === 'simple') return f.raw;
  const value = valueOf(f)
    .replace(/\r\n(?=[ \t])/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
  return `${f.name}:${value}`;
}

export function canonBody(body: string, how: 'simple' | 'relaxed'): string {
  let b = body;
  if (how === 'relaxed') b = b.replace(/[ \t]+\r\n/g, '\r\n').replace(/[ \t]+/g, ' ').replace(/[ \t]+$/, '');
  // Trailing empty lines go; a body that is not empty ends with exactly one line break.
  b = b.replace(/(\r\n)+$/, '');
  if (how === 'relaxed' && b === '') return '';
  return `${b}\r\n`;
}

const bytesOf = (s: string): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};

function fromBase64(s: string): Uint8Array<ArrayBuffer> | null {
  const t = s.replace(/[\s]/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(t) || t.length % 4 !== 0) return null;
  try {
    return bytesOf(atob(t));
  } catch {
    return null;
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192) as unknown as number[]);
  return btoa(s);
}

/** A DER length. */
function derLen(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  for (let v = n; v > 0; v >>= 8) out.unshift(v & 0xff);
  return [0x80 | out.length, ...out];
}

/** A bare RSA public key (PKCS#1) wrapped as the SubjectPublicKeyInfo WebCrypto imports. Some domains publish the bare form. */
function spkiOfPkcs1(pkcs1: Uint8Array): Uint8Array<ArrayBuffer> {
  const algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const bitString = [0x03, ...derLen(pkcs1.length + 1), 0x00];
  const inner = algo.length + bitString.length + pkcs1.length;
  const out = new Uint8Array([0x30, ...derLen(inner), ...algo, ...bitString, ...pkcs1]);
  return out;
}

async function importKey(der: Uint8Array<ArrayBuffer>): Promise<CryptoKey | null> {
  const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  try {
    return await crypto.subtle.importKey('spki', der, alg, false, ['verify']);
  } catch {
    try {
      return await crypto.subtle.importKey('spki', spkiOfPkcs1(der), alg, false, ['verify']);
    } catch {
      return null;
    }
  }
}

/** The DKIM-Signature field with its b= value emptied (what was signed), the rest exactly as it is. */
function withoutSignature(f: Field): Field {
  const colon = f.raw.indexOf(':');
  const parts = f.raw.slice(colon + 1).split(';');
  const kept = parts.map((p) => {
    const i = p.indexOf('=');
    if (i > 0 && p.slice(0, i).replace(/\s+/g, '').toLowerCase() === 'b') return p.slice(0, i + 1);
    return p;
  });
  return { name: f.name, raw: `${f.raw.slice(0, colon + 1)}${kept.join(';')}` };
}

/** Does `d` belong to `domain` (the domain itself or one under it)? */
export function underDomain(d: string, domain: string): boolean {
  const x = d.toLowerCase().replace(/\.$/, '');
  return x === domain || x.endsWith(`.${domain}`);
}

/**
 * Check the message's DKIM signatures and answer for the first one from `domain` (or a domain under it) that checks out. Every signature
 * from that domain is tried (a domain may sign twice while it changes keys); any other domain's signatures are ignored. `mustSign` names
 * headers the signature has to cover (e.g. from, to, subject): a signature that leaves one out does not count.
 */
export async function verifyDkim(raw: string, domain: string, lookup: DkimKeyLookup, nowMs: number, mustSign: string[] = ['from']): Promise<DkimResult> {
  const msg = splitRaw(raw);
  if (!msg) return { ok: false, reason: 'unreadable' };
  const sigs = msg.fields.filter((f) => f.name === 'dkim-signature');
  if (!sigs.length) return { ok: false, reason: 'no_signature' };
  let reason = 'no_signature_from_domain';
  for (const sig of sigs) {
    const tags = tagList(valueOf(sig));
    if (!tags) {
      reason = 'bad_signature_tags';
      continue;
    }
    const d = tags.get('d') ?? '';
    if (!underDomain(d, domain)) continue;
    const r = await checkOne(msg, sig, tags, lookup, nowMs, mustSign);
    if (r.ok) return r;
    reason = r.reason;
  }
  return { ok: false, reason };
}

async function checkOne(msg: { fields: Field[]; body: string }, sig: Field, tags: Map<string, string>, lookup: DkimKeyLookup, nowMs: number, mustSign: string[]): Promise<DkimResult> {
  if (tags.get('v') !== '1') return { ok: false, reason: 'version' };
  if ((tags.get('a') ?? '').toLowerCase() !== 'rsa-sha256') return { ok: false, reason: 'algorithm' };
  if (tags.has('l')) return { ok: false, reason: 'body_length_limit' };
  const d = (tags.get('d') ?? '').toLowerCase();
  const s = tags.get('s') ?? '';
  if (!/^[a-z0-9._-]{1,63}$/i.test(s) || !/^[a-z0-9.-]{1,253}$/i.test(d)) return { ok: false, reason: 'selector' };
  const [hc, bc = 'simple'] = (tags.get('c') ?? 'simple/simple').toLowerCase().split('/');
  if ((hc !== 'simple' && hc !== 'relaxed') || (bc !== 'simple' && bc !== 'relaxed')) return { ok: false, reason: 'canonicalization' };
  const signed = (tags.get('h') ?? '')
    .split(':')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (!signed.includes('from')) return { ok: false, reason: 'from_not_signed' };
  for (const h of mustSign) if (!signed.includes(h)) return { ok: false, reason: `${h}_not_signed` };
  // A signature past its own expiry (x=) is dead. t= is the time it was made, covered by the signature itself.
  const x = tags.get('x');
  if (x !== undefined && (!/^\d{1,12}$/.test(x) || Number(x) * 1000 < nowMs)) return { ok: false, reason: 'expired' };
  const t = tags.get('t');
  const timestampMs = t !== undefined && /^\d{1,12}$/.test(t) ? Number(t) * 1000 : null;
  const i = tags.get('i');
  if (i !== undefined && !underDomain(i.slice(i.lastIndexOf('@') + 1), d)) return { ok: false, reason: 'identity' };

  // The body hash.
  const bh = fromBase64(tags.get('bh') ?? '');
  const b = fromBase64(tags.get('b') ?? '');
  if (!bh || !b || !b.length) return { ok: false, reason: 'bad_hash_tags' };
  const bodyHash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytesOf(canonBody(msg.body, bc as 'simple' | 'relaxed'))));
  if (toBase64(bodyHash) !== toBase64(bh)) return { ok: false, reason: 'body_hash' };

  // The signed headers: for each name in h=, the next instance from the BOTTOM up (a name listed twice takes the next one up; a name
  // with no instance left counts as empty, which is how a signer says "no more of these may be added").
  const used = new Map<string, number>();
  let data = '';
  for (const name of signed) {
    const all = msg.fields.filter((f) => f.name === name);
    const n = used.get(name) ?? 0;
    used.set(name, n + 1);
    const f = all[all.length - 1 - n];
    if (!f) continue;
    data += `${canonHeader(f, hc as 'simple' | 'relaxed')}\r\n`;
  }
  data += canonHeader(withoutSignature(sig), hc as 'simple' | 'relaxed');

  // The key, published by the domain.
  let record: string | null;
  try {
    record = await lookup(`${s}._domainkey.${d}`);
  } catch {
    return { ok: false, reason: 'key_lookup' };
  }
  if (!record) return { ok: false, reason: 'no_key' };
  const key = tagList(record);
  if (!key) return { ok: false, reason: 'bad_key' };
  if ((key.get('k') ?? 'rsa').toLowerCase() !== 'rsa') return { ok: false, reason: 'key_type' };
  const hashes = key.get('h');
  if (hashes !== undefined && !hashes.toLowerCase().split(':').map((x) => x.trim()).includes('sha256')) return { ok: false, reason: 'key_hash' };
  const p = key.get('p') ?? '';
  if (!p) return { ok: false, reason: 'key_revoked' };
  const der = fromBase64(p);
  if (!der) return { ok: false, reason: 'bad_key' };
  const pub = await importKey(der);
  if (!pub) return { ok: false, reason: 'bad_key' };
  const good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pub, b, bytesOf(data));
  if (!good) return { ok: false, reason: 'signature' };
  return { ok: true, domain: d, selector: s, signedHeaders: signed, timestampMs, signature: toBase64(b) };
}

/** A DNS-over-HTTPS TXT answer (application/dns-json) as the record's text: each answer's quoted strings joined, the first answer kept. */
export function txtFromDnsJson(json: unknown): string | null {
  const answers = (json as { Answer?: { type?: number; data?: string }[] })?.Answer;
  if (!Array.isArray(answers)) return null;
  for (const a of answers) {
    if (a?.type !== 16 || typeof a.data !== 'string') continue;
    const parts = [...a.data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
    return parts.length ? parts.join('') : a.data;
  }
  return null;
}
