export const prerender = false;
import type { APIRoute } from 'astro';
import { rpc, authSecret } from '../../lib/cron';
import { deliver } from '../../lib/mail';
import { checkFormToken, checkStepToken, stepPage, ipHash, clientIp, domainAcceptsMail, renderConfirmMail } from '../../lib/subscribe-guard';

// Planning kit signup (EmailCapture forms). Double opt in since 2026-12-29 (see src/lib/subscribe-guard.ts):
// this route never stores a subscriber and never sends the kit. With a valid signed form token it asks
// ceg_subscribe_request (caps, blocked domains, suppression list) and, when that says send, mails one confirm
// link through deliver(). The kit and the nurture notes start in /api/subscribe-confirm after the button press.
// Without a valid token nothing is stored or mailed and the answer is the one button step page (status 428).
// Bots that fill the hidden company_site field get the normal thank you page.
const EMAIL_RE = /^[a-z0-9._%+'-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export const POST: APIRoute = async ({ request, redirect, clientAddress }) => {
  let form: FormData;
  try { form = await request.formData(); } catch { return redirect('/thanks?e=invalid', 303); }
  if (String(form.get('company_site') || '').trim() !== '') return redirect('/thanks?kit=1', 303);
  const email = String(form.get('email') || '').trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email) || email.includes('..')) return redirect('/thanks?e=invalid', 303);
  const source = String(form.get('source') || 'site').replace(/[^a-z0-9_:\/.-]/gi, '').slice(0, 40) || 'site';

  const st = String(form.get('st') || '');
  const gate = st ? checkStepToken(st, email) : checkFormToken(String(form.get('tk') || ''));
  if (gate !== 'ok') return stepPage(email, source);

  if (!(await domainAcceptsMail(email))) return redirect('/thanks?e=invalid', 303);

  const secret = authSecret();
  let sub: { ok: boolean; send?: boolean; token?: string; why?: string; error?: string } | null = null;
  try {
    sub = await rpc('ceg_subscribe_request', { p_secret: secret, p_email: email, p_source: source, p_ip_hash: ipHash(clientIp(request, () => clientAddress)) });
  } catch (e) { console.error('subscribe rpc failed', e); }
  if (!sub?.ok) return redirect(sub?.error === 'bad_email' ? '/thanks?e=invalid' : '/thanks?kit=1', 303);

  if (sub.send && sub.token) {
    let sent = false;
    try {
      const m = renderConfirmMail(sub.token);
      const res = await deliver(email, m.subject, m.text, m.html, { kind: 'lifecycle' });
      sent = res.ok;
      if (!res.ok) console.error('confirm send failed', res.status, res.error);
    } catch (e) { console.error('confirm send error', e); }
    if (!sent) { try { await rpc('ceg_subscribe_unsent', { p_secret: secret, p_token: sub.token }); } catch { /* noop */ } }
  } else if (sub.why) console.log('subscribe: no confirm sent,', sub.why);
  return redirect('/thanks?kit=1', 303);
};
export const GET: APIRoute = () => new Response('Method not allowed', { status: 405 });
