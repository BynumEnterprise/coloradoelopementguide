// Couple emails: the planning kit (sent on subscribe and to new planner accounts) and the nurture sequence
// run by /api/cron/daily (stage "nurture"): day 3 region and season, day 7 permits and the license,
// day 12 vendor team, plus one planner nudge for couples who saved no vendors after 2 days.
// Every body passes naturalCheck and carries the Denver address and a one click unsubscribe link.
import { textToHtml, deliver, type MailResult } from './mail';
import { naturalCheck, renderOurs, tagLinks, POSTAL_ADDRESS, SITE_URL, displayName, categoryPlural, regionName, fmtDateLong } from './outreach';
import { REGIONS, CATEGORIES } from './taxonomy';

export const KIT_URL = `${SITE_URL}/kit/colorado-elopement-planning-kit.pdf`;
export type NurtureStep = 'kit' | 'region' | 'permits' | 'vendors' | 'planner_nudge';
export type CoupleMail = { subject: string; text: string; html: string; unsubUrl: string };
export type NurtureRecipient = {
  id: number; email: string; token: string; step: NurtureStep; is_couple?: boolean;
  partner_names?: string | null; region?: string | null; wedding_date?: string | null;
};

export const unsubUrl = (token: string) => `${SITE_URL}/api/unsubscribe?t=${encodeURIComponent(token)}`;

// "Hi Sam and Alex," only when the planner profile has plain names; otherwise "Hi,".
function greeting(names?: string | null): string {
  const n = String(names || '').replace(/\s+/g, ' ').trim();
  if (n && n.length <= 60 && /^[\p{L} .'&,]+$/u.test(n) && !/[\-‐-―]/.test(n)) return `Hi ${n.replace(/\s*&\s*/g, ' and ')},`;
  return 'Hi,';
}

const footer = (token: string) => `Ryan
Colorado Elopement Guide
${POSTAL_ADDRESS}

You are getting this because you asked for the planning kit or made a planner on coloradoelopementguide.com. Unsubscribe in one click: ${unsubUrl(token)}
`;

// Region guide lines. Wording follows each guide's own description.
const REGION_LINES: Record<string, string> = {
  'estes-park': 'Estes Park and Rocky Mountain National Park: the park permit, every designated ceremony site, and the best months.',
  'summit-county': 'Summit County: Sapphire Point reservations, Loveland Pass, Breckenridge and Frisco.',
  'vail-aspen': 'Vail and Aspen: Maroon Bells Amphitheater reservations, Independence Pass and the Vail Valley.',
  'telluride-san-juans': 'Telluride and the San Juans: Bridal Veil Falls, Alta Lakes, Last Dollar Road and Ridgway State Park.',
  'colorado-springs': 'Colorado Springs and Pikes Peak: the Garden of the Gods wedding areas and rules, state parks and Pikes Peak.',
  'boulder': 'Boulder: Chautauqua lawn rules, Sunrise Amphitheater, Lost Gulch and Eldorado Canyon.',
  'denver-foothills': 'Denver and the foothills: Red Rocks and Denver park permits, Mount Falcon and Guanella Pass.',
  'northern-colorado': 'Northern Colorado: Horsetooth Reservoir, Lory State Park, the Poudre Canyon and Red Feather Lakes.'
};
const REGION_ORDER = ['estes-park', 'summit-county', 'vail-aspen', 'telluride-san-juans', 'colorado-springs', 'boulder', 'denver-foothills', 'northern-colorado'];
const guideUrl = (r: string) => `${SITE_URL}/guides/${r}/`;

function finish(subject: string, body: string, token: string, label: string): CoupleMail {
  const text = `${body.trim()}\n${footer(token)}`;
  naturalCheck(subject, `${label} subject`);
  naturalCheck(text, `${label} body`);
  // UTM campaign nurture_<step> (nurture_kit, nurture_region, nurture_permits, nurture_vendors, nurture_planner_nudge).
  // The unsubscribe link (/api) and the kit PDF are left untagged by tagLinks.
  return { subject, text, html: tagLinks(textToHtml(text), `nurture_${label}`, 'couple'), unsubUrl: unsubUrl(token) };
}

export function renderKit(r: { token: string; partner_names?: string | null }): CoupleMail {
  const body = `${greeting(r.partner_names)}

Here is the Colorado Elopement Planning Kit. It is a five page PDF made to print: a twelve month timeline, the marriage license steps, a permits table for the places couples ask about most, the questions to ask every vendor before you sign, and a vendor tracker.

Download the kit:
${KIT_URL}

The same checklist is on the site if you would rather read it on screen:
${SITE_URL}/checklist/

Two things that save couples the most stress. Rocky Mountain National Park takes ceremony permit applications one year ahead of your month, and popular months fill, so if the park is on your list, check it first. And Colorado lets the two of you marry without an officiant or witnesses; the license is $30 in most counties and has to be used within 35 days.

When you start comparing vendors, the free planner keeps your shortlist, quotes, budget and this checklist in one place:
${SITE_URL}/account/

Over the next two weeks I will send three short notes: choosing a region and season, permits and the license, and putting your vendor team together. If that is more than you want, the link at the bottom stops them in one click.

Happy planning,`;
  return finish('Your Colorado elopement planning kit', body, r.token, 'kit');
}

export function renderRegion(r: NurtureRecipient): CoupleMail {
  const mine = r.region && REGION_LINES[r.region] ? r.region : null;
  const lines = REGION_ORDER.filter(k => k !== mine).map(k => `${REGION_LINES[k]}\n${guideUrl(k)}`).join('\n\n');
  const lead = mine
    ? `Your planner says you are looking at ${REGIONS[mine]?.name.replace(/&/g, 'and') || 'one region'}, so start with that guide:\n${guideUrl(mine)}\n\nIf you are still deciding, here are the others.`
    : 'Most Colorado elopements start with two choices: where and when. Each region guide covers the ceremony spots, the permit rules, the closest license office, the best months and a sample day.';
  const body = `${greeting(r.partner_names)}

${lead}

${lines}

On timing: summer brings wildflowers and afternoon thunderstorms, which is why so many couples marry at sunrise. Aspens peak in early to late September in the high country and late September to early October in the foothills. Winter closes some high roads and shortens the day, but it also clears the crowds.
${SITE_URL}/resources/colorado-fall-elopement/
${SITE_URL}/resources/winter-elopement-colorado/

If you want twenty spots side by side with their permit status, this is the page:
${SITE_URL}/resources/best-places-to-elope-in-colorado/

Talk soon,`;
  return finish('Picking your region and season', body, r.token, 'region');
}

export function renderPermits(r: NurtureRecipient): CoupleMail {
  const body = `${greeting(r.partner_names)}

This is the note on paperwork. It is the part couples worry about most, and in Colorado it is simpler than you might think.

The license. Any county clerk in Colorado can issue it and it works anywhere in the state. You both appear with photo ID (or one of you brings a notarized absentee affidavit), it is $30 in most counties, there is no waiting period, and it must be used within 35 days. Afterward the signed certificate goes back to the same clerk within 63 days.
${SITE_URL}/resources/colorado-marriage-license/

Marrying yourselves. Colorado law lets the two of you solemnize your own marriage. No officiant, no witnesses. You both sign as the parties and in the officiant block, then return the certificate. The guide shows exactly how to fill it in.
${SITE_URL}/resources/self-solemnization-colorado/

Rocky Mountain National Park. Any ceremony of two or more people needs a special use permit at one of the designated sites. The fee is $300, applications go in by email one year ahead of your month, and group size runs 10 to 30 depending on the site, counting your photographer and officiant.
${SITE_URL}/resources/rocky-mountain-national-park-wedding-permit/

Elsewhere the rules vary a lot. Garden of the Gods has no fee, Maroon Bells and Sapphire Point book through Recreation.gov, and a small ceremony with no props on most national forest land needs no permit at all. The permits page in your planning kit has the full table:
${SITE_URL}/kit/colorado-elopement-planning-kit.pdf

Best,`;
  return finish('Permits and the marriage license', body, r.token, 'permits');
}

export function renderVendors(r: NurtureRecipient): CoupleMail {
  const body = `${greeting(r.partner_names)}

Last note in this series: putting your vendor team together. The usual booking order is photographer first (good elopement photographers know the permit rules and often help choose the spot), then the location or venue, then an officiant if you want one, then a planner if you want the logistics handled, then flowers and hair and makeup.

Photographers: ${SITE_URL}/category/photographers/
Venues: ${SITE_URL}/category/venues/
Officiants: ${SITE_URL}/category/officiants/
Planners: ${SITE_URL}/category/planners/
Elopement packages (one team for the whole day): ${SITE_URL}/category/packages/
Florists: ${SITE_URL}/category/florists/
Hair and makeup: ${SITE_URL}/category/hair-makeup/

Every vendor page has a Check Availability form. Send your date, guest count and a line about what you have in mind; vendors who manage their listing get it straight away and reply to you directly.

Tap the heart on any vendor to save them. They show up in your planner, where you can mark who you contacted, log quotes and keep a budget:
${SITE_URL}/account/

Ask each one the same few questions so the answers are easy to compare: what is included hour by hour, who actually shows up, whether permit and travel fees are extra, and what happens if weather or a road closure stops you. The full list is on page four of the kit.

If you get stuck on anything, reply to this email. It comes to me.

All the best,`;
  return finish('Building your vendor team', body, r.token, 'vendors');
}

export function renderPlannerNudge(r: NurtureRecipient): CoupleMail {
  const body = `${greeting(r.partner_names)}

You set up a planner on Colorado Elopement Guide a couple of days ago, and it does not have any vendors in it yet. Here is the quickest way to get going.

Open one category, look through a few listings, and tap the heart on two or three that feel right. The next time you open your planner they are there, ready for notes on who you contacted, quotes and a budget that adds itself up. Most couples start with photographers, because a good one helps with the spot and the permit too.
${SITE_URL}/category/photographers/

Or start from a region:
${SITE_URL}/vendors/

Your planner is here whenever you want it:
${SITE_URL}/account/

If something on the site did not work the way you expected, reply and tell me. I read every one.

Thanks,`;
  return finish('A quick start for your planner', body, r.token, 'planner_nudge');
}

export function renderNurture(r: NurtureRecipient): CoupleMail {
  switch (r.step) {
    case 'kit': return renderKit(r);
    case 'region': return renderRegion(r);
    case 'permits': return renderPermits(r);
    case 'vendors': return renderVendors(r);
    case 'planner_nudge': return renderPlannerNudge(r);
    default: throw new Error(`unknown nurture step ${String((r as any).step)}`);
  }
}

// Kit and nurture go through the central sender as lifecycle mail: suppression check (fail closed), the signed
// List-Unsubscribe and List-Unsubscribe-Post headers, and the body already carries its own unsubscribe line.
export async function sendCoupleMail(to: string, m: CoupleMail): Promise<MailResult> {
  return deliver(to, m.subject, m.text, m.html, { kind: 'lifecycle' });
}

// Couple confirmation after an inquiry (/api/inquiry). One per inquiry, never for spam (ceg_inquiry_confirm
// holds the slot). Transactional: no list, no nurture enrollment. Couple text and business names are exempt
// from naturalCheck through the allow list; every word we write is checked.
export type ConfirmVendor = { slug: string; name: string; category: string; sub_region: string | null; website?: string | null; phone?: string | null };
export type ConfirmIn = {
  mode: string; vendor: ConfirmVendor; similar: { slug: string; name: string; sub_region?: string | null }[];
  names: string; email: string; weddingDate: string | null; guests: number | null; message: string;
};

export function renderInquiryConfirm(q: ConfirmIn): { subject: string; text: string; html: string } {
  const business = displayName(q.vendor.name);
  const page = `${SITE_URL}/vendor/${q.vendor.slug}/`;
  let next: (email: string) => string;
  if (q.mode === 'account') {
    next = email => `${business} manages their listing with us, so your note went straight to their inbox. When they reply, it comes to you here at ${email}. If a few days pass with no answer, check your spam folder, then try their page again:\n${page}`;
  } else {
    const ways = [q.vendor.website ? `Website: ${q.vendor.website}` : '', q.vendor.phone ? `Phone: ${q.vendor.phone}` : ''].filter(Boolean).join('\n');
    const lead = q.mode === 'notice'
      ? `${business} has not set up their free account with us yet, so we passed a note along letting them know a couple asked about their availability. Your email address stays with us until they claim the listing.`
      : `We do not have a direct email address for ${business} yet, so we are holding your note for them.`;
    next = () => `${lead} The quickest way to reach them is the website or phone listed on their page:\n${page}${ways ? `\n\n${ways}` : ''}`;
  }
  const sims = q.similar.slice(0, 3);
  const where = sims.every(s => s.sub_region === q.vendor.sub_region) ? regionName(q.vendor.sub_region) : null;
  const simBlock = sims.length
    ? `While you wait, here are ${sims.length === 1 ? 'one other' : sims.length === 2 ? 'two other' : 'three other'} ${categoryPlural(q.vendor.category)}${where ? ` couples look at for ${where}` : ' couples also look at'}:\n\n${sims.map(s => `${displayName(s.name)}\n${SITE_URL}/vendor/${s.slug}/`).join('\n\n')}\n\n`
    : '';
  const allow = [q.vendor.name, business, q.vendor.website || '', q.vendor.phone || '', ...sims.flatMap(s => [s.name, displayName(s.name)])];
  // The couple's own names, address and message are placeholders during the check (renderOurs).
  const { subject, text } = renderOurs(`confirm (${q.vendor.slug})`, { names: q.names, email: q.email, message: q.message }, allow, f => ({
    subject: `Your note to ${business} is on its way`,
    text: `${greeting(f.names)}

Thanks for sending your note through Colorado Elopement Guide. Here is a copy of what went to ${business}.

Wedding date: ${fmtDateLong(q.weddingDate) || 'not given'}
Guests: ${q.guests ?? 'not given'}

Your message:
${f.message}

What happens next. ${next(f.email)}

${simBlock}Tap the heart on any vendor to save them to your free planner, which keeps your shortlist, quotes and budget in one place:
${SITE_URL}/account/

If anything here looks wrong, reply to this email. It comes to me.

Ryan
Colorado Elopement Guide
${POSTAL_ADDRESS}

You are getting this one email because you sent an inquiry on coloradoelopementguide.com. We did not add you to any list.
`
  }));
  return { subject, text, html: tagLinks(textToHtml(text), 'inquiry_confirm', 'couple') };
}

// One confirmation for a /match/ submission (plan S4): the same note went to up to three vendors at once, so
// the couple gets a single email listing every vendor and how each one will reply. Transactional, no list.
export type MatchVendor = { slug: string; name: string; category: string; mode: string; website?: string | null; phone?: string | null };
export type MatchConfirmIn = {
  vendors: MatchVendor[]; names: string; email: string; weddingDate: string | null; guests: number | null;
  region: string | null; budget: string | null; message: string;
};

export function renderMatchConfirm(q: MatchConfirmIn): { subject: string; text: string; html: string } {
  const n = q.vendors.length;
  const count = n === 1 ? 'one vendor' : n === 2 ? 'two vendors' : 'three vendors';
  const blocks = (email: string) => q.vendors.map(v => {
    const business = displayName(v.name);
    const page = `${SITE_URL}/vendor/${v.slug}/`;
    const cat = (CATEGORIES[v.category]?.singular || 'vendor').replace(/&/g, 'and');
    let how: string;
    if (v.mode === 'account') how = `${business} manages their listing with us, so your note went straight to their inbox and their reply comes to you at ${email}.`;
    else if (v.mode === 'notice') how = `${business} has not set up their free account yet. We let them know a couple asked about their date; your email address stays with us until they claim the listing. The quickest way to reach them in the meantime is the website or phone on their page.`;
    else how = `We do not have a direct email for ${business} yet, so we are holding your note for them. Their website or phone is on their page.`;
    const ways = [v.website ? `Website: ${v.website}` : '', v.phone ? `Phone: ${v.phone}` : ''].filter(Boolean).join('\n');
    return `${business} (${cat})\n${page}\n${how}${ways && v.mode !== 'account' ? `\n${ways}` : ''}`;
  }).join('\n\n');
  const where = q.region ? regionName(q.region) : null;
  const allow = q.vendors.flatMap(v => [v.name, displayName(v.name), v.website || '', v.phone || '']);
  const { subject, text } = renderOurs('match confirm', { names: q.names, email: q.email, message: q.message, budget: q.budget || '' }, allow, f => ({
    subject: `Your note is on its way to ${count}`,
    text: `${greeting(f.names)}

Thanks for using Colorado Elopement Guide. The same note went to ${count}${where ? ` for ${where}` : ''}. Here is who got it and what happens next.

${blocks(f.email)}

A copy of what you sent:

Wedding date: ${fmtDateLong(q.weddingDate) || 'flexible'}
Guests: ${q.guests ?? 'not given'}
Budget: ${f.budget || 'not given'}

${f.message}

Give them a few days. If nobody has answered by then, check your spam folder, then try the website or phone on each vendor's page. Tap the heart on any vendor to save them to your free planner, which keeps your shortlist, quotes and budget in one place:
${SITE_URL}/account/

If anything here looks wrong, reply to this email. It comes to me.

Ryan
Colorado Elopement Guide
${POSTAL_ADDRESS}

You are getting this one email because you sent a note on coloradoelopementguide.com. We did not add you to any list.
`
  }));
  return { subject, text, html: tagLinks(textToHtml(text), 'match_confirm', 'couple') };
}

// One short note to a couple whose inquiry reached a claimed vendor late because the email failed on our side
// (audit 2026-12-29: inquiries 47 to 50 sat four weeks). Sent once, right after the delayed copies go out
// (trust-mail releasePendingInquiries). Transactional: it is about a note they sent, and no list is involved.
export type DelayNoteIn = { names: string; sentOn: string | null; vendors: { slug: string; name: string }[] };
export function renderDelayNote(q: DelayNoteIn): { subject: string; text: string; html: string } {
  const n = q.vendors.length;
  const count = n === 1 ? 'one vendor' : `${n} vendors`;
  const list = q.vendors.map(v => `${displayName(v.name)}\n${SITE_URL}/vendor/${v.slug}/`).join('\n\n');
  const when = fmtDateLong(q.sentOn);
  const allow = q.vendors.flatMap(v => [v.name, displayName(v.name)]);
  const { subject, text } = renderOurs('delay note', { names: q.names }, allow, f => ({
    subject: `Your note to ${count} was delayed on our side`,
    text: `${greeting(f.names)}

${when ? `On ${when} you` : 'A while ago you'} sent a note through Colorado Elopement Guide. A fault on our side kept it from reaching ${n === 1 ? 'the vendor' : 'the vendors'} below, and we only found it today. It has now been delivered to ${n === 1 ? 'them' : 'each of them'}, with your email address so they can answer you directly. I am sorry for the delay.

${list}

If you also wrote to a vendor who is not listed here, we do not have a direct email address for them, so the quickest way to reach them is the website or phone on their page.

If you have already booked someone, there is nothing you need to do. If anything here looks wrong, reply to this email. It comes to me.

Ryan
Colorado Elopement Guide
${POSTAL_ADDRESS}

You are getting this one email because you sent an inquiry on coloradoelopementguide.com. We did not add you to any list.
`
  }));
  return { subject, text, html: tagLinks(textToHtml(text), 'inquiry_delay_note', 'couple') };
}
