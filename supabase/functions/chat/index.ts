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
    const { question } = await req.json(); if (!question || question.length > 600) return J({ error: 'Ask a shorter question' }, 400);
    const words = question.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w: string) => w.length > 3 && !['what', 'does', 'with', 'about', 'this', 'that', 'have', 'from', 'stored', 'studies', 'study', 'say'].includes(w));
    let rows: any[] = [];
    if (words.length) { const r = await sb.from('records').select('id,title,pub_date,url,study_type,journal,abstract,kind,drug_key').textSearch('fts', words.join(' | '), { config: 'english' }).limit(8); rows = r.data || []; }
    if (!rows.length) { const r = await sb.from('records').select('id,title,pub_date,url,study_type,journal,abstract,kind,drug_key').order('pub_date', { ascending: false }).limit(6); rows = r.data || []; }
    if (!rows.length) return J({ answer: 'There are no stored sources for the drugs on your list yet, so I cannot answer. Add a drug and wait for the daily check.', sources: [], mode: 'no sources' });
    const sources = rows.map((r) => ({ title: r.title, date: r.pub_date, url: r.url }));
    const ctx = rows.map((r, i) => `[${i + 1}] ${r.title} (${r.study_type}, ${r.pub_date}, ${r.journal || ''})\n${(r.abstract || 'No abstract stored.').slice(0, 1500)}`).join('\n\n');
    const key = Deno.env.get('GEMINI_API_KEY');
    const fallback = () => J({ answer: 'AI is unavailable right now. Closest stored passages:\n' + rows.slice(0, 4).map((r, i) => `[${i + 1}] ${r.title}: ${(r.abstract || '').slice(0, 280)}`).join('\n'), sources, mode: 'search only, no AI' });
    const sys = 'You answer questions for a medical affairs professional using ONLY the numbered sources provided. Cite every claim with [n]. Copy numbers exactly. If the sources do not answer the question, say so plainly and do not use outside knowledge. No dosing or treatment advice for individual patients. State when only an abstract was available. Be concise.';
    const provs = [{ url: Deno.env.get('LLM_URL') || 'https://api.groq.com/openai/v1/chat/completions', key: Deno.env.get('LLM_KEY'), model: Deno.env.get('LLM_MODEL') || 'llama-3.3-70b-versatile' }, { url: 'https://models.github.ai/inference/chat/completions', key: Deno.env.get('GH_MODELS_TOKEN'), model: 'openai/gpt-4.1-mini' }];
    for (const pv of provs) {
      if (!pv.key) continue;
      try {
        const r = await fetch(pv.url, { method: 'POST', headers: { authorization: `Bearer ${pv.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: pv.model, temperature: 0.1, max_tokens: 700, messages: [{ role: 'system', content: sys }, { role: 'user', content: `Sources:\n${ctx}\n\nQuestion: ${question}` }] }) });
        const t = await r.text(); let g: any = null; try { g = JSON.parse(t); } catch { g = null; }
        const ans = g?.choices?.[0]?.message?.content || ''; if (r.ok && ans) return J({ answer: ans, sources, mode: `AI (${pv.model}) on stored sources only` });
      } catch (_e) { /* try next */ }
    }
    if (!key) return fallback();
        let model = Deno.env.get('GEMINI_MODEL') || '';
    if (!model) { let ml: any = {}; try { ml = await (await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}&pageSize=100`)).json(); } catch (_e) { /* */ } const names = (ml.models || []).filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent') && /flash/.test(m.name) && !/image|tts|live|thinking|preview|exp|lite/.test(m.name)).map((m: any) => m.name.replace('models/', '')); model = names.sort().reverse()[0] || ''; }
    if (!model) return fallback();
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: `Sources:\n${ctx}\n\nQuestion: ${question}` }] }], generationConfig: { temperature: 0.1 } }) });
    if (!r.ok) return fallback();
    const g = await r.json(); const ans = g.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') || '';
    if (!ans) return fallback();
    return J({ answer: ans, sources, mode: `AI (${model}) on stored sources only` });
  } catch (e) { return J({ error: String(e) }, 500); }
});
