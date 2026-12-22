// Zip 159 (🎾159.venmo): reading a forwarded Venmo "paid you" email and checking Venmo's DKIM signature. Every email here is FAKE: built and
// signed with a throwaway test key by a different program (the mailauth package, run once outside the site; tests/fixtures/venmo/mails.json),
// so the site's own checker (shared/dkim.ts) is tested against someone else's signing code. Nothing here touches the network.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonBody, splitRaw, tagList, txtFromDnsJson, verifyDkim } from '../shared/dkim';
import { centsOf, checkVenmoMail, isVenmoGmail, freshness, noteFrom, paymentSubject, readSiteNote, readVenmoMail, txnIdFrom, verifyPaymentBody, verifyRejectedBody } from '../shared/venmoMail';

const FX = JSON.parse(readFileSync(new URL('./fixtures/venmo/mails.json', import.meta.url), 'utf8')) as {
  selector: string;
  signTimeMs: number;
  publicKey: string;
  publicKeyPkcs1: string;
  mails: Record<string, string>;
};
const NOW = FX.signTimeMs + 60_000;
const ENVELOPE = 'alexjuncaj+caf_=venmo-test=juncaj.net@gmail.com';
const bytes = (s: string) => new TextEncoder().encode(s);
const latin = (s: string) => String.fromCharCode(...bytes(s));
/** The test key, as DNS would give it for <selector>._domainkey.venmo.com. Nothing else answers. */
const keys = (record = `v=DKIM1; k=rsa; p=${FX.publicKey}`) => {
  const asked: string[] = [];
  const lookup = async (name: string) => {
    asked.push(name);
    return name === `${FX.selector}._domainkey.venmo.com` ? record : null;
  };
  return Object.assign(lookup, { asked });
};

describe('DKIM: the signature an independent signer made checks out, and any change breaks it', () => {
  it('relaxed/relaxed and simple/simple signatures pass, with the forwarding headers Gmail and Cloudflare add on top', async () => {
    for (const name of ['game', 'gameSimple', 'account', 'htmlOdd']) {
      const r = await verifyDkim(latin(FX.mails[name]), 'venmo.com', keys(), NOW, ['from', 'to', 'subject']);
      expect(r, name).toMatchObject({ ok: true, domain: 'venmo.com', selector: FX.selector, timestampMs: FX.signTimeMs });
    }
  });
  it('a key published in the bare PKCS#1 form works too', async () => {
    expect((await verifyDkim(latin(FX.mails.game), 'venmo.com', keys(`v=DKIM1; p=${FX.publicKeyPkcs1}`), NOW)).ok).toBe(true);
  });
  it('a changed body, a changed subject, a changed amount: refused', async () => {
    const m = latin(FX.mails.game);
    const body = m.replace('Pickleball Tue Dec 15 - Ryan', 'Pickleball Tue Dec 15 - Blair');
    expect(await verifyDkim(body, 'venmo.com', keys(), NOW)).toEqual({ ok: false, reason: 'body_hash' });
    const subject = m.replace('Subject: Ryan Smith paid you $14.00', 'Subject: Ryan Smith paid you $41.00');
    expect(await verifyDkim(subject, 'venmo.com', keys(), NOW)).toEqual({ ok: false, reason: 'signature' });
  });
  it('the wrong key, no key, a revoked key, a lookup that fails: refused', async () => {
    const other = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const spki = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('spki', other.publicKey))));
    expect(await verifyDkim(latin(FX.mails.game), 'venmo.com', keys(`p=${spki}`), NOW)).toEqual({ ok: false, reason: 'signature' });
    expect(await verifyDkim(latin(FX.mails.game), 'venmo.com', async () => null, NOW)).toEqual({ ok: false, reason: 'no_key' });
    expect(await verifyDkim(latin(FX.mails.game), 'venmo.com', keys('v=DKIM1; p='), NOW)).toEqual({ ok: false, reason: 'key_revoked' });
    expect(
      await verifyDkim(latin(FX.mails.game), 'venmo.com', async () => {
        throw new Error('dns down');
      }, NOW),
    ).toEqual({ ok: false, reason: 'key_lookup' });
  });
  it('a valid signature from ANOTHER domain does not count as Venmo', async () => {
    const lookup = async () => `p=${FX.publicKey}`;
    expect(await verifyDkim(latin(FX.mails.otherDomain), 'venmo.com', lookup, NOW)).toEqual({ ok: false, reason: 'no_signature_from_domain' });
    expect((await verifyDkim(latin(FX.mails.otherDomain), 'venmo-payments.example', lookup, NOW)).ok).toBe(true);
  });
  it('no signature, an l= tag, a header the caller needs left unsigned, an expired x=: refused', async () => {
    const m = latin(FX.mails.game);
    expect(await verifyDkim(m.replace(/DKIM-Signature:[\s\S]*?(?=\r\nFrom:)\r\n/, ''), 'venmo.com', keys(), NOW)).toEqual({ ok: false, reason: 'no_signature' });
    expect(await verifyDkim(m.replace('q=dns/txt;', 'q=dns/txt; l=10;'), 'venmo.com', keys(), NOW)).toEqual({ ok: false, reason: 'body_length_limit' });
    expect(await verifyDkim(m, 'venmo.com', keys(), NOW, ['from', 'reply-to'])).toEqual({ ok: false, reason: 'reply-to_not_signed' });
    expect(await verifyDkim(m.replace('q=dns/txt;', 'q=dns/txt; x=1;'), 'venmo.com', keys(), NOW)).toEqual({ ok: false, reason: 'expired' });
  });
  it('pieces: tag lists, body canonicalization, the DNS answer', () => {
    expect(tagList('v=1; a=rsa-sha256;\r\n b=abc')?.get('b')).toBe('abc');
    expect(tagList('v=1; v=2')).toBeNull();
    expect(canonBody('a  b \r\n\r\n\r\n', 'relaxed')).toBe('a b\r\n');
    expect(canonBody('', 'simple')).toBe('\r\n');
    expect(canonBody('', 'relaxed')).toBe('');
    expect(splitRaw('From: x\r\n folded\r\n\r\nbody')?.fields[0].raw).toBe('From: x\r\n folded');
    expect(txtFromDnsJson({ Answer: [{ type: 16, data: '"v=DKIM1; k=rsa; " "p=ABC"' }] })).toBe('v=DKIM1; k=rsa; p=ABC');
    expect(txtFromDnsJson({ Status: 3 })).toBeNull();
  });
});

describe('reading the email: what is a payment to Alex', () => {
  it('a genuine "paid you": the ID, the amount in cents, the payer, the note, the time', async () => {
    const r = await checkVenmoMail(ENVELOPE, bytes(FX.mails.game), NOW, keys());
    expect(r).toEqual({ ok: true, txnId: '4212345678901234567', amountCents: 1400, payer: 'Ryan Smith', note: 'Pickleball Tue Dec 15 - Ryan', paidAtMs: FX.signTimeMs, sure: true });
  });
  it('"paid $18.00 to your Venmo account", an HTML-only base64 email, a ticket note', async () => {
    const r = await checkVenmoMail(ENVELOPE, bytes(FX.mails.account), NOW, keys());
    expect(r).toMatchObject({ ok: true, amountCents: 1800, payer: 'Peter Jones', note: 'The Cold Open ticket - Peter', txnId: '4212345678901234569' });
  });
  it('HTML oddities: tags inside the note, &nbsp;, curly quotes and apostrophe, soft line breaks', async () => {
    const r = await checkVenmoMail(ENVELOPE, bytes(FX.mails.htmlOdd), NOW, keys());
    expect(r).toMatchObject({ ok: true, amountCents: 900, note: "Pickleball Thu Dec 17 - D'Angelo" });
  });
  it('a personal payment (any other note) is still read, with no note: the site records it as no match', async () => {
    expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails.personal), NOW, keys())).toMatchObject({ ok: true, amountCents: 650, note: null });
  });
  it('two different site notes in one email: no note', async () => {
    expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails.twoNotes), NOW, keys())).toMatchObject({ ok: true, note: null });
  });
  it('"You paid", a payment to someone else: refused (with only the amount and the ID); a paid request: shown to Alex, never marked (Zip 175)', async () => {
    expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails.youPaid), NOW, keys())).toEqual({ ok: false, reason: 'not_a_payment', amountCents: null, txnId: '4212345678901234571' });
    expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails.request), NOW, keys())).toMatchObject({ ok: 'unknown', amountCents: 1400, subject: 'Ryan Smith paid your $14.00 request' });
    expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails.otherRecipient), NOW, keys())).toMatchObject({ ok: false, reason: 'not_to_alex', amountCents: 1400 });
  });
  it('FORGED: a made-up email with no signature, or the right signature on a changed note: refused, never a payment', async () => {
    const forged = FX.mails.game.replace(/DKIM-Signature:[\s\S]*?(?=\r\nFrom:)\r\n/, '');
    expect(await checkVenmoMail(ENVELOPE, bytes(forged), NOW, keys())).toMatchObject({ ok: false, reason: 'dkim_no_signature' });
    const changed = FX.mails.game.split('Pickleball Tue Dec 15 - Ryan').join('Pickleball Tue Dec 15 - Blair');
    expect(await checkVenmoMail(ENVELOPE, bytes(changed), NOW, keys())).toMatchObject({ ok: false, reason: 'dkim_body_hash' });
    // A forger who adds a second Subject on top (signatures check the bottom one) is refused before anything is read.
    const twoSubjects = `Subject: Ryan Smith paid you $90.00\r\n${FX.mails.game}`;
    expect(await checkVenmoMail(ENVELOPE, bytes(twoSubjects), NOW, keys())).toMatchObject({ ok: false, reason: 'repeated_header' });
    // A faked Authentication-Results header changes nothing: the signature itself is checked.
    const faked = `Authentication-Results: mx.cloudflare.net; dkim=pass header.d=venmo.com\r\n${forged}`;
    expect(await checkVenmoMail(ENVELOPE, bytes(faked), NOW, keys())).toMatchObject({ ok: false, reason: 'dkim_no_signature' });
  });
  it('not forwarded by Alex: refused', async () => {
    const noFwd = FX.mails.game.replace('X-Forwarded-For: alexjuncaj@gmail.com venmo-test@juncaj.net\r\n', '');
    expect(await checkVenmoMail('someone@evil.example', bytes(noFwd), NOW, keys())).toMatchObject({ ok: false, reason: 'not_forwarded_by_alex' });
  });
  it("ONLY alexjuncaj@gmail.com (Alex, Dec 15): To with a +tag, dots or the waitlist account, and a forward by the waitlist account, are refused", async () => {
    for (const name of ['toPlus', 'toDots', 'toWaitlist']) expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails[name]), NOW, keys()), name).toMatchObject({ ok: false, reason: 'not_to_alex' });
    const byWaitlist = FX.mails.game.replace('X-Forwarded-For: alexjuncaj@gmail.com venmo-test@juncaj.net', 'X-Forwarded-For: juncaj93@gmail.com venmo-test@juncaj.net');
    expect(await checkVenmoMail('juncaj93+caf_=venmo-test=juncaj.net@gmail.com', bytes(byWaitlist), NOW, keys())).toMatchObject({ ok: false, reason: 'not_forwarded_by_alex' });
    expect(isVenmoGmail('alexjuncaj+caf_=venmo-test=juncaj.net@gmail.com')).toBe(true);
    expect(isVenmoGmail('alex.juncaj@gmail.com')).toBe(true);
    expect(isVenmoGmail('juncaj93@gmail.com')).toBe(false);
    expect(isVenmoGmail('alexjuncaj@gmail.com.evil.example')).toBe(false);
    expect(isVenmoGmail('alexjuncaj2@gmail.com')).toBe(false);
  });
  it('REPLAYED weeks later: refused as too old (the site also never counts one Transaction ID twice)', async () => {
    expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails.game), FX.signTimeMs + 8 * 86_400_000, keys())).toMatchObject({ ok: false, reason: 'too_old' });
    expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails.game), FX.signTimeMs - 3600_000, keys())).toMatchObject({ ok: false, reason: 'too_old' });
  });
  it('a big amount with a thousands comma reads to the cent; over $1,000 is never marked, only shown (Zip 175)', async () => {
    expect(centsOf('$1,234.50')).toBe(123450);
    expect(await checkVenmoMail(ENVELOPE, bytes(FX.mails.bigAmount), NOW, keys())).toMatchObject({ ok: 'unknown', amountCents: 123450 });
  });
  it('too big a message: refused unread', () => {
    expect(readVenmoMail(ENVELOPE, new Uint8Array(500 * 1024))).toMatchObject({ ok: false, reason: 'too_big' });
  });
});

describe('small readers', () => {
  it('subjects', () => {
    expect(paymentSubject('Ryan Smith paid you $14.00')).toEqual({ payer: 'Ryan Smith', amountCents: 1400 });
    expect(paymentSubject('Ryan Smith paid $14.00 to your Venmo account. Leave it in Venmo or transfer it to your bank account.')).toEqual({ payer: 'Ryan Smith', amountCents: 1400 });
    expect(paymentSubject('You paid Ryan Smith $14.00')).toBeNull();
    expect(paymentSubject('You paid $14.00 to your Venmo account')).toBeNull();
    expect(paymentSubject('Ryan Smith paid your $14.00 request')).toBeNull();
    expect(paymentSubject('Ryan Smith requests $14.00')).toBeNull();
    expect(paymentSubject('Ryan Smith paid you $14')).toBeNull();
    expect(paymentSubject('Ryan Smith paid you $0.00')).toBeNull();
  });
  it("the site's own notes and nothing else", () => {
    expect(readSiteNote('Pickleball Tue Dec 15 - Ryan')).toEqual({ kind: 'game', weekday: 'Tue', month: 12, day: 15, name: 'Ryan' });
    expect(readSiteNote('“Pickleball Tue Dec 15 - Christopher V.”')).toMatchObject({ name: 'Christopher V.' });
    expect(readSiteNote('The Cold Open ticket - Peter')).toEqual({ kind: 'ticket', tournament: 'The Cold Open', name: 'Peter' });
    expect(readSiteNote('Pickleball Tue Dec 15, Thu Dec 17 - Ryan')).toBeNull();
    expect(readSiteNote('Pickleball 2 games on Thu Dec 17 - Ryan')).toBeNull();
    expect(readSiteNote('Pickleball Tue Dec 15 - Ryan + extra time')).toBeNull();
    expect(readSiteNote('Pickleball Tue Dec 15 - guest Billy')).toBeNull();
    expect(readSiteNote('Pickleball Tue Dec 15')).toBeNull();
    expect(readSiteNote('Pickleball Tue Dec 15 refund')).toBeNull();
    expect(readSiteNote('coffee')).toBeNull();
  });
  it('one note and one Transaction ID, or none', () => {
    expect(noteFrom(['x', 'Pickleball Tue Dec 15 - Ryan', 'Pickleball Tue Dec 15 - Ryan'])).toBe('Pickleball Tue Dec 15 - Ryan');
    expect(noteFrom(['Pickleball Tue Dec 15 - Ryan', 'Pickleball Tue Dec 15 - Blair'])).toBeNull();
    expect(txnIdFrom(['Transaction ID', '1234567890'])).toBe('1234567890');
    expect(txnIdFrom(['Transaction ID: 1234567890', 'Transaction ID: 1234567891'])).toBeNull();
    expect(txnIdFrom(['no id here'])).toBeNull();
  });
  it('freshness', () => {
    expect(freshness(0, FX.signTimeMs, NOW)).toEqual({ ok: true, atMs: FX.signTimeMs });
    expect(freshness(NOW - 1000, null, NOW).ok).toBe(true);
  });
  it('what the site accepts from the Worker', () => {
    const good = { txnId: '4212345678901234567', amountCents: 1400, payer: 'Ryan Smith', note: 'Pickleball Tue Dec 15 - Ryan', paidAtMs: NOW };
    expect(verifyPaymentBody(good)).toEqual({ ...good, sure: true });
    expect(verifyPaymentBody({ ...good, sure: false })).toEqual({ ...good, sure: false });
    expect(verifyPaymentBody({ ...good, sure: 'no' })).toBeNull();
    expect(verifyPaymentBody({ ...good, note: 'coffee' })).toBeNull();
    expect(verifyPaymentBody({ ...good, note: null })).toMatchObject({ note: null });
    expect(verifyPaymentBody({ ...good, amountCents: 14.5 })).toBeNull();
    expect(verifyPaymentBody({ ...good, txnId: 'abc' })).toBeNull();
    expect(verifyRejectedBody({ txnId: null, amountCents: 650 })).toEqual({ txnId: null, amountCents: 650, why: null });
    expect(verifyRejectedBody({ payer: 'x', why: 'Ryan Smith' })).toEqual({ txnId: null, amountCents: null, why: null });
    expect(verifyRejectedBody({ why: 'not_to_you' })).toEqual({ txnId: null, amountCents: null, why: 'not_to_you' });
    expect(verifyRejectedBody({ amountCents: -1 })).toBeNull();
  });
});
