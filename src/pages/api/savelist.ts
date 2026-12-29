export const prerender = false;
import type { APIRoute } from 'astro';
import { SB_URL, SB_KEY } from '../../lib/supabase';
import { rpc, authSecret } from '../../lib/cron';
import { deliver, sendMail, textToHtml, OWNER_EMAIL } from '../../lib/mail';
import { naturalCheck, displayName, tagLinks, POSTAL_ADDRESS, SITE_URL } from '../../lib/outreach';
import { STRICT_EMAIL_RE, formTokenState, stepPage, ipHash, clientIp, domainAcceptsMail } from '../../lib/subscribe-guard';

// "Email me my list" on /my-vendors. Since 2026-12-29 this route has the same guards as the planning kit form
// (audit A finding 8: it used to mail any posted address with no honeypot, token or cap): hidden honeypot field,
// signed form token with a minimum fill time (or the one button step page, status 428, when it is missing), MX
// check, and ceg_form_gate in the database (per address hash, per recipient and overall caps, blocked domains,
// suppression list). The mail goes through deliver() as lifecycle, so the suppression list is checked again and the
// signed unsubscribe line and List-Unsubscribe headers are added. The body carries the postal address.
export const POST: APIRoute = async ({ request, redirect, clientAddress }) => {
  let form: FormData;
  try { form = await request.formData(); } catch { return redirect('/my-vendors', 303); }
  if (String(form.get('company_site') || '').trim() !== '') return redirect('/thanks?list=1', 303);
  const email = String(form.get('email') || '').trim().toLowerCase().slice(0, 200);
  const slugs = String(form.get('slugs') || '').split(',').map(s => s.trim()).filter(s => /^[a-z0-9-]{2,120}$/.test(s)).slice(0, 60);
  if (!STRICT_EMAIL_RE.test(email) || email.includes('..') || slugs.length === 0) return redirect('/my-vendors', 303);

  if (formTokenState(form, email) !== 'ok') {
    return stepPage(email, 'shortlist', { action: '/api/savelist', ask: `Send your saved vendor list to ${email.replace(/[&<>"]/g, '')}? Press the button to go on.`, extra: { slugs: slugs.join(',') }, note: '' });
  }
  if (!(await domainAcceptsMail(email))) return redirect('/my-vendors', 303);

  const secret = authSecret();
  let gate: { ok: boolean; send?: boolean; why?: string; error?: string } | null = null;
  try { gate = await rpc('ceg_form_gate', { p_secret: secret, p_form: 'savelist', p_email: email, p_ip_hash: ipHash(clientIp(request, () => clientAddress)) }); }
  catch (e) { console.error('savelist gate failed', e); }
  // Fail closed: no gate answer, no mail. The visitor sees the same page either way.
  if (!gate?.ok || !gate.send) { if (gate?.why) console.log('savelist: not sent,', gate.why); return redirect('/thanks?list=1', 303); }

  let rows: any[] = [];
  try {
    const r = await fetch(`${SB_URL}/rest/v1/p2_vendors_public?slug=in.(${slugs.join(',')})&select=name,slug,category`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
    const j = await r.json(); rows = Array.isArray(j) ? j : [];
  } catch (e) { console.error('savelist lookup failed', e); }
  if (!rows.length) return redirect('/my-vendors', 303);
  const names = rows.map((v: any) => displayName(String(v.name || '')));
  const lines = rows.map((v: any, i: number) => `${names[i]}\n${SITE_URL}/vendor/${v.slug}/`).join('\n\n');
  const subject = 'Your saved Colorado elopement vendors';
  const text = `Hi,

Here is the vendor list you saved on Colorado Elopement Guide.

${lines}

You can keep adding to it any time:
${SITE_URL}/my-vendors/

Ryan
Colorado Elopement Guide
${POSTAL_ADDRESS}

You are getting this one email because this address was typed into the saved list form on coloradoelopementguide.com.
`;
  let sent = false;
  try {
    naturalCheck(subject, 'saved list subject');
    naturalCheck(text, 'saved list body', [...rows.map((v: any) => String(v.name || '')), ...names]);
    const res = await deliver(email, subject, text, tagLinks(textToHtml(text), 'saved_list', 'couple'), { kind: 'lifecycle' });
    sent = res.ok;
    if (!res.ok) console.error('savelist send failed', res.status, res.error);
  } catch (e) { console.error('savelist render or send error', e); }
  if (sent) {
    // ceg_subscriber_add (secret gated, S9 2026-11-05): stores the address once, no nurture enrolment.
    try { await rpc('ceg_subscriber_add', { p_secret: secret, p_email: email, p_source: 'shortlist' }); } catch (e) { console.error('subscriber add failed', e); }
    await sendMail('transactional', OWNER_EMAIL, '[CEG] Shortlist emailed', `${email} saved ${rows.length} vendors:\n\n${lines}`);
  }
  return redirect('/thanks?list=1', 303);
};
export const GET: APIRoute = () => new Response('Method not allowed', { status: 405 });
