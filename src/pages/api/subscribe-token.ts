export const prerender = false;
import type { APIRoute } from 'astro';
import { makeFormToken } from '../../lib/subscribe-guard';

// Issues the signed timestamp token the planning kit form must carry (see src/lib/subscribe-guard.ts).
export const GET: APIRoute = () => {
  try {
    return new Response(JSON.stringify({ t: makeFormToken() }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  } catch (e) {
    console.error('subscribe-token failed', e);
    return new Response(JSON.stringify({ t: null }), { status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
};
