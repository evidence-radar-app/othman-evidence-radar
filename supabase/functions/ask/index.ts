import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
const J = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, 'content-type': 'application/json' } });
// OpenRouter free tier (openrouter.ai/pricing): 50 requests/day per account, 20/min. Caps keep us under it.
const USER_CAP = 5, APP_CAP = 40;
const MODELS = ['google/gemma-4-31b-it:free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-26b-a4b-it:free', 'nvidia/nemotron-3.5-super-vl:free'];
const STOP = new Set(['what', 'does', 'with', 'about', 'this', 'that', 'have', 'from', 'stored', 'studies', 'study', 'say', 'which', 'there', 'their', 'were', 'been', 'show', 'shows', 'data', 'evidence', 'trial', 'trials', 'compared', 'effect', 'effects']);
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('authorization') || '';
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: u } = await sb.auth.getUser(); if (!u?.user) return J({ error: 'Not signed in' }, 401);
    const { data: prof } = await sb.from('profiles').select('status').eq('id', u.user.id).maybeSingle();
    if (prof?.status !== 'approved') return J({ error: 'Account not approved' }, 403);
    const { question } = await req.json(); if (!question || question.length > 500) return J({ error: 'Ask a shorter question (up to 500 characters).' }, 400);
    const adm = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const day = new Date().toISOString().slice(0, 10);
    const { data: us } = await adm.from('ask_usage').select('user_id,n').eq('day', day);
    const mine = (us || []).find((x: any) => x.user_id === u.user.id)?.n || 0; const all = (us || []).reduce((a: number, x: any) => a + x.n, 0);
    if (mine >= USER_CAP) return J({ limit: true, message: `Daily limit reached (${USER_CAP} questions per person per day). Please try tomorrow.`, remaining: 0 });
    if (all >= APP_CAP) return J({ limit: true, message: 'The free AI quota for the whole app is used up for today. Please try tomorrow.', remaining: 0 });
    const words = [...new Set(question.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').split(/\s+/).filter((w: string) => w.length > 3 && !STOP.has(w)))];
    if (!words.length) return J({ message: 'Please include a drug, condition or outcome in the question.', remaining: USER_CAP - mine });
    const cols = 'id,title,pub_date,url,study_type,journal,abstract,kind,drug_key,rel';
    let q = sb.from('records').select(cols).textSearch('fts', words.join(' | '), { config: 'english' }).neq('rel', 'weak').not('abstract', 'is', null).order('pub_date', { ascending: false }).limit(500);
    const { data: cand } = await q; let rows = (cand || []) as any[];
    // rank by number of question words in title+abstract
    const pre = words.map((w: string) => w.slice(0, Math.min(w.length, 6))); const score = (r: any) => { const t = ((r.title || '') + ' ' + (r.abstract || '')).toLowerCase(); return pre.reduce((a: number, w: string) => a + (t.includes(w) ? 1 : 0), 0); };
    rows = rows.map((r) => ({ r, s: score(r) })).sort((a, b) => b.s - a.s).slice(0, 8).map((x) => x.r);
    if (!rows.length) return J({ message: 'The stored studies for the drugs on your list do not contain anything on this question, so there is no answer. Nothing was sent to the AI.', sources: [], remaining: USER_CAP - mine });
    const sources = rows.map((r, i) => ({ n: i + 1, title: r.title, date: r.pub_date, url: r.url, journal: r.journal, type: r.study_type }));
    const ctx = rows.map((r, i) => `[${i + 1}] ${r.title} (${r.study_type || 'study'}, ${r.pub_date || ''}, ${r.journal || ''})\n${(r.abstract || '').slice(0, 1400)}`).join('\n\n');
    const sys = 'You answer for a medical affairs professional using ONLY the numbered sources. Reply with JSON only: {"sentences":[{"text":"...","cites":[1]}]}. Every sentence must state something found in the cited source(s) and list their numbers in cites. Copy numbers exactly as written. Do not use outside knowledge, give no dosing or individual patient advice. If the sources do not answer the question, return {"sentences":[]}. At most 6 sentences.';
    const key = Deno.env.get('OPENROUTER_KEY'); let raw = ''; let used = ''; const errs: string[] = [];
    for (const m of MODELS) {
      if (!key) break;
      try {
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: m, temperature: 0.1, max_tokens: 3000, messages: [{ role: 'system', content: sys }, { role: 'user', content: `Sources:\n${ctx}\n\nQuestion: ${question}` }] }) });
        const g: any = await r.json().catch(() => null); const c = g?.choices?.[0]?.message?.content || '';
        if (r.ok && c) { raw = c; used = m; break; } errs.push(`${m.split('/')[1]}: ${r.status} ${String(g?.error?.message || '').slice(0, 80)}`);
      } catch (_e) { errs.push(m + ' exception'); }
    }
    if (!raw) {
      return J({ unavailable: true, message: 'The AI is not available right now (free quota or provider busy). Showing the closest stored studies instead. Your daily count was not used.', sources, detail: errs, remaining: USER_CAP - mine });
    }
    await adm.from('ask_usage').upsert({ day, user_id: u.user.id, n: mine + 1 });
    let parsed: any = null; try { parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch { parsed = null; }
    const norm = (s: string) => s.toLowerCase().replace(/,/g, '');
    const out: any[] = []; let dropped = 0;
    for (const s of (parsed?.sentences || [])) {
      const text = String(s?.text || '').trim(); const cites = [...new Set((Array.isArray(s?.cites) ? s.cites : []).map(Number))].filter((n: number) => n >= 1 && n <= rows.length) as number[];
      if (!text || !cites.length) { dropped++; continue; }
      const src = cites.map((n) => norm((rows[n - 1].title || '') + ' ' + (rows[n - 1].abstract || ''))).join(' ');
      const nums = (norm(text).match(/\d+(\.\d+)?/g) || []).filter((x) => !cites.includes(Number(x)) || x.length > 2 || true);
      const textNoCites = norm(text.replace(/\[\d+\]/g, ''));
      const ns = textNoCites.match(/\d+(\.\d+)?/g) || [];
      if (ns.some((x) => !src.includes(x))) { dropped++; continue; }
      out.push({ text: text.replace(/\s*\[\d+(,\s*\d+)*\]/g, ''), cites });
    }
    if (!out.length) return J({ message: 'The stored studies do not answer this clearly enough to give a cited answer. See the closest studies below.', sources, dropped, dbg: raw.slice(0, 400), remaining: USER_CAP - mine - 1 });
    return J({ sentences: out, sources, dropped, model: used, remaining: USER_CAP - mine - 1, note: 'Every sentence cites stored studies. Sentences without a valid citation, or with a number not found in the cited abstract, were dropped.' });
  } catch (e) { return J({ error: String(e) }, 500); }
});
