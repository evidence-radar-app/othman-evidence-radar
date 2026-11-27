import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
const J = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, 'content-type': 'application/json' } });
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('authorization') || '';
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: u } = await sb.auth.getUser(); if (!u?.user) return J({ error: 'Not signed in' }, 401);
    const { data: prof } = await sb.from('profiles').select('status').eq('id', u.user.id).maybeSingle();
    if (prof?.status !== 'approved') return J({ error: 'Account not approved' }, 403);
    const { drug_key } = await req.json();
    const { data: w } = await sb.from('watchlist').select('drug_key').eq('drug_key', drug_key).maybeSingle();
    if (!w) return J({ error: 'Not on your list' }, 404);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: cur } = await admin.from('fetch_jobs').select('status,updated_at').eq('drug_key', drug_key).maybeSingle();
    if (cur && (cur.status === 'queued' || cur.status === 'running') && Date.now() - new Date(cur.updated_at).getTime() < 20 * 60e3) return J({ ok: true, already: true });
    await admin.from('fetch_jobs').upsert({ drug_key, status: 'queued', message: 'Queued. Starting the full backlog fetch…', count: 0, updated_at: new Date().toISOString() });
    const r = await fetch('https://api.github.com/repos/evidence-radar-app/othman-evidence-radar/actions/workflows/daily.yml/dispatches', { method: 'POST', headers: { authorization: `Bearer ${Deno.env.get('GH_DISPATCH_TOKEN')}`, accept: 'application/vnd.github+json', 'user-agent': 'radar' }, body: JSON.stringify({ ref: 'main', inputs: { drug_key } }) });
    if (r.status !== 204) { await admin.from('fetch_jobs').upsert({ drug_key, status: 'error', message: 'Could not start the fetch (' + r.status + '). It will run in the daily check.', updated_at: new Date().toISOString() }); return J({ error: 'dispatch failed ' + r.status }, 502); }
    return J({ ok: true });
  } catch (e) { return J({ error: String(e) }, 500); }
});
