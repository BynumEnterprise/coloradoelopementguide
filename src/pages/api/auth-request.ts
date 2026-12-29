export const prerender = false;
import type { APIRoute } from 'astro';
import { rpc, authSecret } from '../../lib/cron';
import { sendMail, textToHtml } from '../../lib/mail';
import { naturalCheck, POSTAL_ADDRESS, SITE_URL } from '../../lib/outreach';
import { STRICT_EMAIL_RE, formTokenState, stepPage, ipHash, clientIp, domainAcceptsMail } from '../../lib/subscribe-guard';

// Sign in link for the couple planner. Since 2026-12-29 it has the same guards as the planning kit form (audit A
// finding 8: it used to mail a link to any posted address behind a honeypot only): honeypot, signed form token with
// a minimum fill time (or the one button step page, status 428), MX check, and ceg_form_gate in the database
// (per address hash, per recipient and overall caps, blocked domains). No account row or token is created
// until the gate says send. Transactional: the person asked for this one link.
export const POST: APIRoute = async ({ request, redirect, clientAddress }) => {
  let form: FormData;
  try { form = await request.formData(); } catch { return redirect('/account?e=invalid', 303); }
  if (String(form.get('website_url') || '') !== '' || String(form.get('company_site') || '').trim() !== '') return redirect('/thanks?login=1', 303);
  const email = String(form.get('email') || '').trim().toLowerCase().slice(0, 200);
  const slugs = String(form.get('slugs') || '').split(',').map(s => s.trim()).filter(s => /^[a-z0-9-]{2,120}$/.test(s)).slice(0, 60).join(',');
  if (!STRICT_EMAIL_RE.test(email) || email.includes('..')) return redirect('/my-vendors?e=invalid', 303);

  if (formTokenState(form, email) !== 'ok') {
    return stepPage(email, 'login', { action: '/api/auth-request', ask: `Email a sign in link to ${email.replace(/[&<>"]/g, '')}? Press the button to go on.`, button: 'Yes, Send The Link', extra: { slugs }, note: '' });
  }
  if (!(await domainAcceptsMail(email))) return redirect('/my-vendors?e=invalid', 303);

  const secret = authSecret();
  let gate: { ok: boolean; send?: boolean; why?: string } | null = null;
  try { gate = await rpc('ceg_form_gate', { p_secret: secret, p_form: 'login', p_email: email, p_ip_hash: ipHash(clientIp(request, () => clientAddress)) }); }
  catch (e) { console.error('auth-request gate failed', e); }
  if (!gate?.ok || !gate.send) { if (gate?.why) console.log('auth-request: not sent,', gate.why); return redirect('/thanks?login=1', 303); }

  let lt = '';
  try { lt = String(await rpc<string>('ceg_request_login', { p_email: email, p_secret: secret }) || '').replace(/"/g, ''); }
  catch (e) { console.error('auth-request rpc failed', e); return redirect('/my-vendors?e=srv', 303); }
  if (!/^[0-9a-f-]{36}$/.test(lt)) return redirect('/my-vendors?e=srv', 303);
  const link = `${SITE_URL}/lt/${lt}${slugs ? `?merge=${encodeURIComponent(slugs)}` : ''}`;
  const subject = 'Your sign in link for Colorado Elopement Guide';
  const text = `Hi,

Tap this link to open your vendor planner. It works once and expires in 30 minutes:

${link}

Your planner keeps every vendor you save, with your own notes and booking status for each one, on any device.

If you did not ask for this link, ignore this message and nothing happens.

Ryan
Colorado Elopement Guide
${POSTAL_ADDRESS}
`;
  try {
    naturalCheck(subject, 'sign in link subject');
    naturalCheck(text, 'sign in link body');
    await sendMail('transactional', email, subject, text, textToHtml(text));
  } catch (e) { console.error('auth-request send error', e); }
  return redirect('/thanks?login=1', 303);
};
export const GET: APIRoute = () => new Response('Method not allowed', { status: 405 });
