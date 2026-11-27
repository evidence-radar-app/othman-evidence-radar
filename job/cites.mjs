const SB = 'https://okdbornvueohnzllthzn.supabase.co', KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SK;
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const OAKEY = process.env.OPENALEX_KEY ? '&api_key=' + process.env.OPENALEX_KEY : '';
let rows = [];
for (let f = 0; ; f += 1000) { const r = await (await fetch(`${SB}/rest/v1/records?select=id,doi&kind=eq.study&doi=not.is.null&or=(cited_at.is.null,cited_at.lt.${new Date(Date.now() - 14 * 864e5).toISOString()})&order=id&offset=${f}&limit=1000`, { headers: H })).json(); rows = rows.concat(r); if (r.length < 1000) break; }
console.log('to fetch', rows.length);
const byDoi = new Map(); for (const r of rows) { const d = r.doi.toLowerCase().replace(/^https?:\/\/doi.org\//, ''); (byDoi.get(d) || byDoi.set(d, []).get(d)).push(r.id); }
const dois = [...byDoi.keys()]; let done = 0, found = 0, stop = false;
for (let i = 0; i < dois.length && !stop; i += 50) {
  const chunk = dois.slice(i, i + 50); const url = `https://api.openalex.org/works?filter=doi:${chunk.map(encodeURIComponent).join('|')}&per-page=100&select=doi,cited_by_count${OAKEY}`;
  const r = await fetch(url); if (!r.ok) { console.log('openalex status', r.status, (await r.text()).slice(0, 200)); stop = true; break; }
  const j = await r.json(); const got = new Map((j.results || []).map((w) => [w.doi.toLowerCase().replace(/^https?:\/\/doi.org\//, ''), w.cited_by_count]));
  const now = new Date().toISOString();
  await Promise.all(chunk.map((d) => { const ids = byDoi.get(d); const c = got.has(d) ? got.get(d) : null; if (c !== null) found++;
    return fetch(`${SB}/rest/v1/records?id=in.(${ids.join(',')})`, { method: 'PATCH', headers: H, body: JSON.stringify({ cited_by: c, cited_at: now }) }); }));
  done += chunk.length; if (i % 500 === 0) console.log('progress', done, 'found', found);
}
console.log('finished', done, 'found', found);
