// Guards for the planning kit signup (/api/subscribe). Added 2026-12-29 after a scripted wave of 195 signups
// (Dec 13 to 17) used the form to mail the kit and three notes to strangers.
//   1. Signed form token. /api/subscribe-token issues `<ts>.<sig>`; an inline script in Base.astro puts it in the
//      form when the form scrolls into view. A POST needs a token that is at least 3 seconds old (fill time) and
//      at most 12 hours old.
//   2. No JavaScript, or a missing, too fast or stale token: nothing is stored or mailed. The server answers with a
//      one button page that carries a fresh token bound to that email; pressing the button (after 1.5 seconds) goes on.
//   3. Double opt in. The only email a signup produces is one confirm message. The kit and the three notes start
//      after the confirm button is pressed on /api/subscribe-confirm (GET shows a button, POST confirms, so link
//      scanners cannot confirm for anyone).
//   4. Per address hash and global hourly and daily caps, blocked domains and the suppression list are enforced in
//      ceg_subscribe_request in the database.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { resolveMx } from 'node:dns/promises';
import { authSecret, SITE } from './cron';
import { textToHtml } from './mail';
import { naturalCheck, POSTAL_ADDRESS } from './outreach';

export const FORM_MIN_MS = 3000;
export const FORM_MAX_MS = 12 * 3600 * 1000;
export const STEP_MIN_MS = 1500;
export const STEP_MAX_MS = 3600 * 1000;
export type TokenState = 'ok' | 'missing' | 'bad' | 'fast' | 'stale';

const sig = (msg: string): string => {
  const secret = authSecret();
  if (!secret) throw new Error('subscribe-guard: CEG_AUTH_SECRET missing');
  return createHmac('sha256', secret).update(msg).digest('hex').slice(0, 32);
};
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

function check(tok: string, scope: string, minMs: number, maxMs: number): TokenState {
  const t = String(tok || '').trim();
  if (!t) return 'missing';
  const m = /^([0-9a-z]{6,12})\.([0-9a-f]{32})$/.exec(t);
  if (!m) return 'bad';
  let good = false;
  try { good = same(sig(`${scope}|${m[1]}`), m[2]); } catch { return 'bad'; }
  if (!good) return 'bad';
  const age = Date.now() - parseInt(m[1], 36);
  if (!Number.isFinite(age) || age < -60000) return 'bad';
  if (age < minMs) return 'fast';
  if (age > maxMs) return 'stale';
  return 'ok';
}
const make = (scope: string) => { const ts = Date.now().toString(36); return `${ts}.${sig(`${scope}|${ts}`)}`; };

export const makeFormToken = () => make('subform');
export const checkFormToken = (tok: string) => check(tok, 'subform', FORM_MIN_MS, FORM_MAX_MS);
export const makeStepToken = (email: string) => make(`substep|${email.toLowerCase()}`);
export const checkStepToken = (tok: string, email: string) => check(tok, `substep|${email.toLowerCase()}`, STEP_MIN_MS, STEP_MAX_MS);

// Salted hash of the client address for the rate caps. The address itself is never stored.
export function ipHash(ip: string | null | undefined): string | null {
  const v = String(ip || '').trim();
  if (!v) return null;
  try { return sig(`subip|${v}`); } catch { return null; }
}

export function clientIp(request: Request, clientAddress?: () => string): string | null {
  const xf = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (xf) return xf;
  try { return clientAddress ? clientAddress() : null; } catch { return null; }
}

// False only when DNS says plainly that the domain cannot receive mail. A slow or failing resolver lets the signup
// through (the confirm email and the bounce stage are the backstop).
export async function domainAcceptsMail(email: string): Promise<boolean> {
  const domain = email.split('@')[1] || '';
  if (!domain) return false;
  try {
    const mx = await Promise.race([
      resolveMx(domain),
      new Promise<null>(res => setTimeout(() => res(null), 2500))
    ]);
    if (mx === null) return true;
    return mx.some(r => r.exchange && r.exchange !== '.' && r.exchange !== '');
  } catch (e: any) {
    const code = String(e?.code || '');
    return !(code === 'ENOTFOUND' || code === 'ENODATA');
  }
}

export const escH = (s: string) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

export const htmlPage = (title: string, body: string, status = 200) =>
  new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escH(title)}</title></head>
<body style="margin:0;background:#f2ede3;font-family:Georgia,'Times New Roman',serif;color:#1f1d1a;">
<div style="max-width:520px;margin:0 auto;padding:80px 22px;text-align:center;">
<p style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#9a6a4f;margin:0 0 14px;">Colorado Elopement Guide</p>
${body}
<p style="font-size:14px;color:#6b665e;"><a href="https://coloradoelopementguide.com/" style="color:#2f4a3f;">Back to the site</a></p>
</div></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

const BTN = 'font:inherit;font-size:17px;background:#2f4a3f;color:#fff;border:0;border-radius:6px;padding:12px 28px;cursor:pointer;';
const P = 'font-size:20px;line-height:1.5;margin:0 0 18px;';
const SMALL = 'font-size:14px;color:#6b665e;margin:0 0 18px;';
export const PDF_URL = `${SITE}/kit/colorado-elopement-planning-kit.pdf`;

// Step two of a signup that arrived without a valid form token. Status 428: nothing was stored or sent.
// The same page guards /api/savelist and /api/auth-request (2026-12-29): `action` is the route to post back to,
// `ask` the question shown, `extra` any hidden fields the form needs to carry through.
export function stepPage(email: string, source: string, opts: { action?: string; ask?: string; button?: string; extra?: Record<string, string>; note?: string } = {}): Response {
  const action = opts.action || '/api/subscribe';
  const ask = opts.ask || `Send the planning kit to ${escH(email)}? Press the button to go on.`;
  const extra = Object.entries(opts.extra || {}).map(([k, v]) => `<input type="hidden" name="${escH(k)}" value="${escH(v)}">`).join('');
  const note = opts.note ?? `You can also <a href="${PDF_URL}" style="color:#2f4a3f;">open the PDF now</a>.`;
  return htmlPage('One more step', `<p style="${P}">${ask}</p>
<form method="post" action="${escH(action)}" style="margin:0 0 18px;">
<input type="hidden" name="email" value="${escH(email)}"><input type="hidden" name="source" value="${escH(source)}"><input type="hidden" name="st" value="${escH(makeStepToken(email))}">${extra}
<div aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;"><label>Company website <input type="text" name="company_site" tabindex="-1" autocomplete="off"></label></div>
<button type="submit" style="${BTN}">${escH(opts.button || 'Yes, Send It')}</button></form>
<p style="${SMALL}">We ask this once so that nobody can use an address that is not theirs. ${note}</p>`, 428);
}

// Shared gate for the two other forms that mail whatever address is typed (/api/savelist, /api/auth-request):
// strict address pattern, signed form or step token, then the caps in ceg_form_gate (per address hash, per
// recipient and overall, blocked domains). Returns 'send' only when a mail may go out.
export const STRICT_EMAIL_RE = /^[a-z0-9._%+'-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
export function formTokenState(form: FormData, email: string): TokenState {
  const st = String(form.get('st') || '');
  return st ? checkStepToken(st, email) : checkFormToken(String(form.get('tk') || ''));
}

export function confirmButtonPage(token: string, email: string): Response {
  return htmlPage('Confirm your email', `<p style="${P}">Confirm ${escH(email)} for the Colorado Elopement Planning Kit and three short planning notes?</p>
<form method="post" action="/api/subscribe-confirm?t=${escH(token)}" style="margin:0 0 18px;"><input type="hidden" name="t" value="${escH(token)}"><input type="hidden" name="confirm" value="1">
<button type="submit" style="${BTN}">Confirm And Send The Kit</button></form>
<p style="${SMALL}">If you did not ask for this, close the page and nothing is sent.</p>`);
}

export const confirmedPage = (email: string) => htmlPage('Confirmed', `<p style="${P}">You are confirmed. The planning kit is on its way to ${escH(email)}.</p>
<p style="${SMALL}"><a href="${PDF_URL}" style="color:#2f4a3f;">Open the PDF now</a></p>`);

export const confirmGonePage = () => htmlPage('Link expired', `<p style="${P}">This confirm link is no longer valid. Ask for the kit again on the site and we will send a new one.</p>
<p style="${SMALL}"><a href="${SITE}/kit/" style="color:#2f4a3f;">Get the planning kit</a></p>`, 410);

export const confirmErrorPage = () => htmlPage('Something went wrong', `<p style="${P}">Something went wrong on our side and the confirmation did not save. Please open the link again in a minute.</p>`, 500);

// The one email a signup produces. Lifecycle kind: deliver() checks the suppression list first and adds the signed
// unsubscribe line and the List-Unsubscribe headers.
export const CONFIRM_SUBJECT = 'Confirm your email for the Colorado elopement planning kit';
export function renderConfirmMail(token: string): { subject: string; text: string; html: string } {
  const link = `${SITE}/api/subscribe-confirm?t=${encodeURIComponent(token)}`;
  const text = `Hi,

Someone asked for the Colorado Elopement Planning Kit on coloradoelopementguide.com with this address. If that was you, confirm here and the kit comes right over:
${link}

After the kit I send three short planning notes over two weeks: choosing a region and season, permits and the license, and putting your vendor team together.

If you did not ask for this, ignore this message. Nothing else is sent unless the link above is confirmed.

Ryan
Colorado Elopement Guide
${POSTAL_ADDRESS}
`;
  naturalCheck(CONFIRM_SUBJECT, 'subscribe confirm subject');
  naturalCheck(text, 'subscribe confirm body');
  return { subject: CONFIRM_SUBJECT, text, html: textToHtml(text) };
}
