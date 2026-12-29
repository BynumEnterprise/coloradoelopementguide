export const prerender = false;
import type { APIRoute } from 'astro';
import { rpc, authSecret } from '../../lib/cron';
import { sendMail, OWNER_EMAIL } from '../../lib/mail';
import { renderKit, sendCoupleMail } from '../../lib/couple-mail';
import { confirmButtonPage, confirmedPage, confirmGonePage, confirmErrorPage } from '../../lib/subscribe-guard';

// Second half of the planning kit double opt in. GET only shows one button (mail scanners open every link, so a
// GET never confirms). The button POSTs; ceg_subscribe_confirm then creates the subscriber and nurture rows and
// this route sends the kit (day 0). Days 3, 7 and 12 come from the nurture stage of /api/cron/daily.
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export const GET: APIRoute = async ({ url }) => {
  const t = String(url.searchParams.get('t') || '').trim();
  if (!UUID_RE.test(t)) return confirmGonePage();
  try {
    const p = await rpc<{ ok: boolean; email?: string; confirmed?: boolean }>('ceg_subscribe_pending_check', { p_secret: authSecret(), p_token: t });
    if (!p?.ok || !p.email) return confirmGonePage();
    return p.confirmed ? confirmedPage(p.email) : confirmButtonPage(t, p.email);
  } catch (e) { console.error('subscribe-confirm check failed', e); return confirmErrorPage(); }
};

export const POST: APIRoute = async ({ url, request }) => {
  let form: FormData | null = null;
  try { form = await request.formData(); } catch { /* noop */ }
  const t = String(url.searchParams.get('t') || form?.get('t') || '').trim();
  if (!UUID_RE.test(t) || String(form?.get('confirm') || '') !== '1') return confirmGonePage();
  const secret = authSecret();
  let c: { ok: boolean; id?: number; token?: string; email?: string; source?: string; first?: boolean; send_kit?: boolean; error?: string } | null = null;
  try { c = await rpc('ceg_subscribe_confirm', { p_secret: secret, p_token: t }); }
  catch (e) { console.error('subscribe-confirm rpc failed', e); return confirmErrorPage(); }
  if (!c?.ok || !c.id || !c.token || !c.email) return confirmGonePage();

  if (c.send_kit) {
    try {
      const m = renderKit({ token: c.token });
      const res = await sendCoupleMail(c.email, m);
      if (res.ok) await rpc('ceg_nurture_mark', { p_secret: secret, p_id: c.id, p_step: 'kit', p_via: 'subscribe', p_resend_id: res.id ?? null });
      else console.error('kit send failed', res.status, res.error);
    } catch (e) { console.error('kit send error', e); }
  }
  if (c.first) {
    try { await sendMail('transactional', OWNER_EMAIL, '[CEG] New planning kit subscriber', `New confirmed planning kit subscriber: ${c.email} (from ${c.source || 'site'}). The address confirmed by email, is stored in p2_subscribers and is enrolled in the couple emails.`); } catch { /* noop */ }
    const key = process.env.KIT_API_KEY ?? import.meta.env.KIT_API_KEY;
    if (key) {
      try {
        await fetch('https://api.kit.com/v4/subscribers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Kit-Api-Key': key },
          body: JSON.stringify({ email_address: c.email })
        });
      } catch { /* noop */ }
    }
  }
  return confirmedPage(c.email);
};
