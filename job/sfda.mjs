// Saudi (SFDA) public lists + news, and page-change watcher for regulator/guideline sites.
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import crypto from 'crypto';
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const UA = 'Mozilla/5.0 (compatible; OthmanEvidenceRadar/1.0; medical-affairs monitoring; low frequency, once a day)';
const log = [];
const txt = (h) => (h || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
async function get(u) { const r = await fetch(u, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en' }, redirect: 'follow' }); const t = await r.text(); if (!r.ok || /Request Rejected|Access Denied/i.test(t.slice(0, 3000))) throw new Error(`${r.status}${/Rejected|Denied/i.test(t.slice(0, 3000)) ? ' blocked' : ''}`); return t; }
const robotsOk = async (u) => { try { const o = new URL(u); const r = await fetch(o.origin + '/robots.txt', { headers: { 'user-agent': UA } }); if (!r.ok) return true; const t = await r.text(); let on = false; for (const l of t.split('\n')) { const s = l.trim(); if (/^user-agent:\s*\*/i.test(s)) on = true; else if (/^user-agent:/i.test(s)) on = false; else if (on && /^disallow:/i.test(s)) { const p = s.split(':')[1].trim(); if (p && p !== '/' && o.pathname.startsWith(p)) return false; if (p === '/') return false; } } return true; } catch { return true; } };
function tables(html) { const rows = []; let head = null; for (const m of html.matchAll(/<tr[\s\S]*?<\/tr>/gi)) { const th = [...m[0].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((x) => txt(x[1])); const td = [...m[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => txt(x[1])); if (th.length && !td.length) head = th.map((h) => h.toLowerCase()); else if (td.length && head) rows.push(Object.fromEntries(head.map((h, i) => [h, td[i]]))); } return rows; }
const col = (r, ...ks) => { for (const k of ks) for (const h of Object.keys(r)) if (h.includes(k)) return r[h]; return null; };
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

async function sfdaList(list, url, maxPages, full = false) {
  let total = 0, pages = 0, err = false;
  for (let p = 0; p < maxPages; p++) {
    let html; try { html = await get(p ? `${url}${url.includes('?') ? '&' : '?'}page=${p}` : url); } catch (e) { err = true; log.push(`sfda/${list} page ${p}: ${e.message}`); break; }
    const rows = tables(html); if (!rows.length) { if (!p) log.push(`sfda/${list}: no table rows found (page may load data by script)`); break; }
    const items = rows.map((r) => { const o = { list, trade: col(r, 'trade'), scientific: col(r, 'scientific', 'active'), strength: col(r, 'strength'), form: col(r, 'dosage', 'doesage', 'form'), company: col(r, 'company', 'applicant', 'holder'), item_date: (col(r, 'approval date', 'date') || '').match(/\d{4}-\d{2}-\d{2}/)?.[0] || null, request_type: col(r, 'request type'), details_url: url }; o.uid = `sfda:${list}:` + sha([o.trade, o.scientific, o.strength, o.form, o.item_date, o.request_type].join('|')); return o; });
    const seen = new Set(); const uniq = items.filter((i) => !seen.has(i.uid) && seen.add(i.uid));
    const { data: have } = await sb.from('sfda_items').select('uid').in('uid', uniq.map((i) => i.uid)); const hs = new Set((have || []).map((x) => x.uid));
    const fresh = uniq.filter((i) => !hs.has(i.uid)); total += uniq.length; pages++;
    if (fresh.length) await sb.from('sfda_items').upsert(fresh, { onConflict: 'uid', ignoreDuplicates: true });
    if (!fresh.length && p > 0 && !full) break; // nothing new on this page: older pages already stored (a full backfill reads every page)
    if (full) await new Promise((ok) => setTimeout(ok, 300));
  }
  log.push(`sfda/${list}: ${total} rows over ${pages} page(s)`);
  return { total, pages, err };
}
async function sfdaNews() {
  try {
    const html = await get('https://sfda.gov.sa/en/news'); const out = new Map();
    for (const m of html.matchAll(/<a\s[^>]*href=["']([^"']*\/news\/\d+)["'][^>]*>([\s\S]*?)<\/a>/gi)) { const t = txt(m[2]); const u = m[1].startsWith('http') ? m[1] : 'https://sfda.gov.sa' + (m[1].startsWith('/') ? '' : '/') + m[1]; if (t.length > 15 && !out.has(u)) out.set(u, t); }
    if (!out.size) log.push('sfda/news debug: html ' + html.length + ' chars, news links ' + (html.match(/\/news\/\d+/g) || []).length);
    const rows = [...out].map(([u, t]) => ({ uid: 'sfdanews:' + u, list: 'news', trade: t, details_url: u }));
    if (rows.length) await sb.from('sfda_items').upsert(rows, { onConflict: 'uid', ignoreDuplicates: true });
    log.push(`sfda/news: ${rows.length} items`);
  } catch (e) { log.push('sfda/news: ' + e.message); }
}
// ---- SFDA withdrawal / recall database -------------------------------------------------------
// Withdrawals are published outside the approvals lists, in a searchable database at
// /ar/drugs_circulars_withdrawal. The listing carries the trade name, product type, recall action,
// recall level and date; the notice page adds the scientific name, registration number, affected
// batches, manufacturer and the reason. Only items matching the watchlist become records (check.mjs).
const WD_BASE = 'https://www.sfda.gov.sa/ar/drugs_circulars_withdrawal';
function wdListing(html) {
  const out = [];
  for (const m of html.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const row = m[0];
    const link = row.match(/href="([^"]*drugs_circulars_withdrawal\/(\d+))"/i);
    if (!link) continue;
    const td = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => txt(x[1]));
    if (td.length < 5) continue;
    const id = link[2];
    out.push({ uid: 'sfda:withdrawal:' + id, list: 'withdrawal', trade: td[0] || null, request_type: [td[2], td[3]].filter(Boolean).join(' \u00b7 ') || null, item_date: (td[4] || '').match(/\d{4}-\d{2}-\d{2}/)?.[0] || null, details_url: `${WD_BASE}/${id}` });
  }
  return out;
}
function wdProduct(html, trade) {
  const t = txt(html);
  const o = { scientific: null, reg_no: null, batch: null, company: null, reason: null };
  const i = t.indexOf('Manufacturer');
  if (i >= 0) {
    let seg = t.slice(i + 'Manufacturer'.length).trim();
    if (trade && seg.toLowerCase().startsWith(trade.toLowerCase())) seg = seg.slice(trade.length).trim();
    const rm = seg.match(/(^|\s)(\d{5,}(?:[-\/]\d+)*)(\s|$)/);
    if (rm) {
      const at = seg.indexOf(rm[2], rm.index);
      o.scientific = seg.slice(0, at).trim() || null;
      o.reg_no = rm[2];
      let rest = seg.slice(at + rm[2].length).trim();
      const ab = rest.match(/^All batches\b/i);
      if (ab) { o.batch = 'All batches'; rest = rest.slice(ab[0].length).trim(); }
      const cut = rest.search(/\u0627\u0644\u062a\u0635\u0646\u064a\u0641|\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062a\u062d\u0636\u0631|\u0627\u0644\u062a\u0627\u0631\u064a\u062e/);
      o.company = (cut > 0 ? rest.slice(0, cut) : rest).trim() || null;
    } else o.scientific = seg.split(/\s{2,}/)[0] || null;
  }
  const ri = t.indexOf('\u0633\u0628\u0628 \u0627\u0644\u0633\u062d\u0628');
  if (ri >= 0) {
    let rs = t.slice(ri + '\u0633\u0628\u0628 \u0627\u0644\u0633\u062d\u0628'.length).trim();
    const stop = rs.indexOf('\u0627\u0644\u062a\u0648\u0635\u064a\u0627\u062a');
    if (stop > 0) rs = rs.slice(0, stop);
    o.reason = rs.replace(/\s+/g, ' ').trim().slice(0, 700) || null;
  }
  return o;
}
async function sfdaWithdrawals(maxPages = 20, full = false) {
  let pages = 0, total = 0; let fresh = [];
  for (let p = 0; p < maxPages; p++) {
    let html; try { html = await get(p ? `${WD_BASE}?page=${p}` : WD_BASE); } catch (e) { log.push(`sfda/withdrawal page ${p}: ${e.message}`); break; }
    const rows = wdListing(html); if (!rows.length) break;
    pages++; total += rows.length;
    const { data: have } = await sb.from('sfda_items').select('uid').in('uid', rows.map((r) => r.uid));
    const hs = new Set((have || []).map((x) => x.uid));
    const nw = rows.filter((r) => !hs.has(r.uid));
    fresh = fresh.concat(nw);
    if (!nw.length && p > 0 && !full) break;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  // The fields that only the notice page carries, newest notices first (50 per run).
  const todo = fresh.slice(0, 50);
  for (const it of todo) {
    try { Object.assign(it, wdProduct(await get(it.details_url), it.trade)); } catch (e) { log.push(`sfda/withdrawal detail ${it.uid}: ${e.message}`); }
    await new Promise((ok) => setTimeout(ok, 250));
  }
  if (fresh.length) await sb.from('sfda_items').upsert(fresh, { onConflict: 'uid', ignoreDuplicates: true });
  log.push(`sfda/withdrawal: ${total} rows over ${pages} page(s), ${fresh.length} new, ${todo.length} enriched`);
  return { total, pages, fresh: fresh.length };
}
async function wdBackfillDetails() {
  const { data } = await sb.from('sfda_items').select('uid,trade,details_url').eq('list', 'withdrawal').is('reg_no', null).limit(50);
  let n = 0;
  for (const it of data || []) {
    try { const o = wdProduct(await get(it.details_url), it.trade); if (o.reg_no || o.scientific) { await sb.from('sfda_items').update(o).eq('uid', it.uid); n++; } } catch (e) { log.push(`sfda/withdrawal enrich ${it.uid}: ${e.message}`); }
    await new Promise((ok) => setTimeout(ok, 250));
  }
  if (n) log.push(`sfda/withdrawal: enriched ${n} stored notice(s)`);
}
// Registration numbers of the registered-drug list (each row's details link carries id=<registration>).
// Chunked, 80 pages a run, so the index builds over a few days without hammering the site.
function regRows(html) {
  const out = [];
  for (const m of html.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const row = m[0];
    const link = row.match(/details_data\?nid=\d+&(?:amp;)?id=([^&"']+)/i);
    if (!link) continue;
    const td = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => txt(x[1]));
    if (td.length < 5) continue;
    out.push({ reg_no: decodeURIComponent(link[1]), scientific: td[0] || null, trade: td[1] || null, strength: td[2] || null, form: td[3] || null });
  }
  return out;
}
async function regIndex(chunk = 80) {
  const URL = 'https://sfda.gov.sa/en/drugs-list';
  const { data: prog } = await sb.from('job_log').select('summary').like('summary', 'SFDA-REGLIST progress:%').order('id', { ascending: false }).limit(1);
  let start = 0; if (prog && prog[0]) { const m = prog[0].summary.match(/progress:\s*(\d+)/); if (m) start = Number(m[1]); }
  const rows = []; let last = start;
  for (let p = start; p < start + chunk; p++) {
    let html; try { html = await get(p ? `${URL}?page=${p}` : URL); } catch (e) { log.push(`sfda/reglist page ${p}: ${e.message}`); break; }
    const found = regRows(html); if (!found.length) break;
    rows.push(...found); last = p + 1;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  if (rows.length) {
    const seen = new Set(); const uniq = rows.filter((r) => r.reg_no && !seen.has(r.reg_no) && seen.add(r.reg_no));
    for (let i = 0; i < uniq.length; i += 500) await sb.from('sfda_reg').upsert(uniq.slice(i, i + 500), { onConflict: 'reg_no', ignoreDuplicates: true });
  }
  await sb.from('job_log').insert({ summary: `SFDA-REGLIST progress: ${last}` });
  log.push(`sfda/reglist: pages ${start}-${Math.max(start, last - 1)}, ${rows.length} rows`);
}

const PAGES = [
  ['sfda-approvals', 'SFDA new drug approvals', 'https://sfda.gov.sa/en/new-sfda-drug-approvals', 'sa'],
  ['sfda-under-study', 'SFDA drugs under registration', 'https://sfda.gov.sa/en/underStudyingList', 'sa'],
  ['sfda-news', 'SFDA news', 'https://sfda.gov.sa/en/news', 'sa'],
  ['sfda-safety', 'SFDA safety alerts', 'https://sfda.gov.sa/en/safety_alert', 'sa'],
  ['ema-human-new', 'EMA new human medicines', 'https://www.ema.europa.eu/en/human-medicine-new.xml', 'eu'],
  ['ema-news', 'EMA news', 'https://www.ema.europa.eu/en/news.xml', 'eu'],
  ['eda-news', 'Egyptian Drug Authority news', 'https://www.edaegypt.gov.eg/en/', 'eg'],
  ['oarsi-guidelines', 'OARSI guidelines', 'https://oarsi.org/education/oarsi-guidelines', 'guideline'],
  ['esceo-news', 'ESCEO', 'https://www.esceo.org/', 'guideline'],
  ['acr-guidelines', 'ACR clinical practice guidelines', 'https://rheumatology.org/clinical-practice-guidelines', 'guideline'],
  ['eular-recs', 'EULAR recommendations', 'https://www.eular.org/recommendations-management', 'guideline'],
  ['nice-osteoarthritis', 'NICE osteoarthritis guidance', 'https://www.nice.org.uk/guidance/ng226', 'guideline'],
  ['fda-novel-2026', 'FDA novel drug approvals', 'https://www.fda.gov/drugs/novel-drug-approvals-fda/novel-drug-approvals-2026', 'us'],
];
async function watch() {
  const changed = [];
  for (const [id, name, url, region] of PAGES) {
    const { data: prev } = await sb.from('watched_pages').select('*').eq('id', id).maybeSingle();
    const row = { id, name, url, region, last_checked: new Date().toISOString() };
    try {
      if (!(await robotsOk(url))) { row.status = 'robots-disallowed'; row.note = 'robots.txt disallows automated access; not fetched'; }
      else { const html = await get(url); const text = txt(html).slice(0, 60000); const h = sha(text); row.status = 'ok'; row.note = `${text.length} chars`;
        if (!prev || !prev.last_hash) { row.last_hash = h; row.last_text = text.slice(0, 20000); row.last_changed = null; }
        else if (prev.last_hash !== h) { row.last_hash = h; row.last_text = text.slice(0, 20000); row.last_changed = new Date().toISOString(); changed.push({ id, name, url }); }
        else { row.last_hash = prev.last_hash; row.last_changed = prev.last_changed; } }
    } catch (e) { row.status = /blocked|403|429/.test(e.message) ? 'blocked' : 'error'; row.note = e.message; row.last_hash = prev?.last_hash ?? null; row.last_changed = prev?.last_changed ?? null; }
    await sb.from('watched_pages').upsert(row, { onConflict: 'id' });
    log.push(`watch/${id}: ${row.status}${row.note ? ' (' + row.note + ')' : ''}`);
  }
  return changed;
}
// One-time backfill of the whole approved list (the site has about 65 pages); afterwards only the newest pages are read each day.
const { data: bfDone } = await sb.from('job_log').select('id').like('summary', 'SFDA-BACKFILL approved done%').limit(1);
const needBackfill = !(bfDone && bfDone.length);
const ap = await sfdaList('approved', 'https://sfda.gov.sa/en/new-sfda-drug-approvals', needBackfill ? 90 : 12, needBackfill);
if (needBackfill && ap && !ap.err && ap.pages >= 20) { await sb.from('job_log').insert({ summary: `SFDA-BACKFILL approved done: ${ap.total} rows over ${ap.pages} pages` }); log.push('sfda/approved: full backfill done'); }
await sfdaList('under_registration', 'https://sfda.gov.sa/en/underStudyingList', 12);
await sfdaNews();
const { data: wdDone } = await sb.from('job_log').select('id').like('summary', 'SFDA-WITHDRAWAL-BACKFILL done%').limit(1);
const wd = await sfdaWithdrawals(wdDone && wdDone.length ? 4 : 20, !(wdDone && wdDone.length));
if (!(wdDone && wdDone.length) && wd && wd.pages >= 15) await sb.from('job_log').insert({ summary: `SFDA-WITHDRAWAL-BACKFILL done: ${wd.total} rows over ${wd.pages} pages` });
await wdBackfillDetails();
await regIndex();
const changed = await watch();
if (changed.length && process.env.VAPID_PRIVATE) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
  const { data: subs } = await sb.from('push_subs').select('endpoint,sub');
  const payload = JSON.stringify({ title: 'Regulator / guideline page updated', body: changed.map((c) => c.name).join(', '), url: './#sources' });
  let n = 0; for (const s of subs || []) { try { await webpush.sendNotification(s.sub, payload); n++; } catch (e) { if ([404, 410].includes(e.statusCode)) await sb.from('push_subs').delete().eq('endpoint', s.endpoint); } }
  log.push(`page-change push sent ${n}`);
}
await sb.from('job_log').insert({ summary: ('SFDA+watch\n' + log.join('\n')).slice(0, 4000) });
console.log(log.join('\n'));
