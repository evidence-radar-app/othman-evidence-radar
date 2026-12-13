import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { CFG } from './config.js?v=20261202142358';
import { pick } from './export.js?v=20261202142358';
const sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON);
const $ = (id) => document.getElementById(id);
const LIGHTCOLS = 'snap,nsz,q,cited_by,topics,vs,grp,id,uid,drug_key,kind,title,pub_date,study_type,journal,is_oa,pmid,pmcid,doi,url,pdf_url,status';
async function withAbstracts(items) { const need = items.filter((r) => r.abstract === undefined); for (let i = 0; i < need.length; i += 80) { const ids = need.slice(i, i + 80).map((r) => r.id); const { data } = await sb.from('records').select('id,abstract').in('id', ids); const m = Object.fromEntries((data || []).map((x) => [x.id, x.abstract])); need.slice(i, i + 80).forEach((r) => (r.abstract = m[r.id] || '')); } return items; }
async function withAuthors(list) { if (list._au) return list; for (let f = 0; f < 10000; f += 500) { const { data } = await sb.from('records').select('id,authors').eq('drug_key', list._key).order('id').range(f, f + 499); (data || []).forEach((x) => { const r = list.find((y) => y.id === x.id); if (r) r.authors = x.authors; }); if ((data || []).length < 500) break; } list._au = true; return list; }
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let me = null, view = 'home', drug = null, wl = [], mode = 'in', sel = new Set(), cache = {};
const show = (id) => { for (const x of ['auth', 'wait', 'app']) $(x).classList.toggle('hide', x !== id); };

$('sw').onclick = () => { mode = mode === 'in' ? 'up' : 'in'; $('go').textContent = mode === 'in' ? 'Sign in' : 'Create account'; $('sw').textContent = mode === 'in' ? 'Create account' : 'I have an account'; $('nm').classList.toggle('hide', mode === 'in'); $('am').textContent = ''; };
$('go').onclick = async () => {
  const email = $('em').value.trim(), password = $('pw').value; $('am').textContent = ''; $('am').className = 'msg';
  if (!email || password.length < 8) { $('am').textContent = 'Enter an email and a password of at least 8 characters.'; return; }
  $('go').disabled = true;
  const r = mode === 'in' ? await sb.auth.signInWithPassword({ email, password }) : await sb.auth.signUp({ email, password, options: { data: { name: $('nm').value.trim() } } });
  $('go').disabled = false;
  if (r.error) { $('am').textContent = r.error.message; return; }
  if (!r.data.session) { $('am').className = 'msg ok'; $('am').textContent = 'Account created. Check your email to confirm, then sign in.'; return; }
  boot();
};
const resetState = () => { me = null; view = 'home'; drug = null; sel.clear(); window._sr = null; window._s = null; window._f = 'all'; const mm = $('main'); if (mm) mm.innerHTML = ''; const pw = $('pw'); if (pw) pw.value = ''; };
const out = async () => { try { await sb.auth.signOut(); } catch (e) { /* sign out locally anyway */ } resetState(); show('auth'); };
$('wo').onclick = out; $('so').onclick = out; $('wr').onclick = () => boot();
const goHome = () => { view = 'home'; drug = null; window._f = 'all'; render(); }; $('brand').onclick = goHome; $('mbrand').onclick = goHome; $('mhome').onclick = goHome;
document.querySelectorAll('.nav[data-v]').forEach((n) => (n.onclick = () => { view = n.dataset.v; drug = null; render(); }));

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { show('auth'); return; }
  let p = null; for (let t = 0; t < 4 && !p; t++) { const r = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle(); p = r.data; if (!p) await new Promise((ok) => setTimeout(ok, 1200)); }
  me = p;
  view = 'home'; drug = null;
  if (!p) { show('wait'); $('wt').textContent = 'Setting up your profile. Press Check again in a moment.'; return; }
  if (p.status !== 'approved') { show('wait'); $('wt').textContent = p.status === 'pending' ? 'Your account was created. The admin must approve it before you get access.' : `Your account status is: ${p.status}. Contact the admin.`; return; }
  show('app'); $('navadmin').classList.toggle('hide', p.role !== 'admin');
  await loadWl(); render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
async function loadWl() {
  const { data } = await sb.from('watchlist').select('*').order('created_at');
  wl = data || [];
  const { data: al } = await sb.from('alerts').select('record_id,read,records(drug_key,rel)').eq('read', false);
  const cnt = {}; (al || []).forEach((a) => { const k = a.records?.rel === 'weak' ? null : a.records?.drug_key; if (k) cnt[k] = (cnt[k] || 0) + 1; });
  $('wl').innerHTML = wl.map((d) => `<div class="nav ${drug === d.drug_key ? 'on' : ''}" data-d="${esc(d.drug_key)}"><span>${d.kind === 'area' ? '◎ ' : ''}${esc(d.label)}</span>${cnt[d.drug_key] ? `<span class="badge">${cnt[d.drug_key]}</span>` : ''}</div>`).join('') + '<div class="nav" id="adddrug" style="border:1px dashed #5b6f9e;justify-content:center;color:#9fb0d8">+ Add drug or therapy area</div>';
  $('wl').querySelectorAll('[data-d]').forEach((n) => (n.onclick = () => { drug = n.dataset.d; view = 'drug'; sel.clear(); window._sr = null; window._s = null; render(); }));
  $('adddrug').onclick = addDrug;
  const tot = (al || []).length; $('ub').textContent = tot; $('ub').classList.toggle('hide', !tot);
  if (me?.role === 'admin') { const { count } = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'); $('pb').textContent = count; $('pb').classList.toggle('hide', !count); }
}
function addDrug() {
  const dlg = document.createElement('dialog'); dlg.innerHTML = `<form method="dialog" class="dlg"><h3>Add to your watchlist</h3><div class="seg"><label><input type="radio" name="k" value="drug" checked> Drug</label><label><input type="radio" name="k" value="area"> Therapy area</label></div>
<input id="dn" placeholder="Name, e.g. Diacerein or Osteoarthritis" required><input id="ds" placeholder="Other names or spellings, comma separated (optional)"><p class="m">A therapy area follows every drug and topic under it: new studies, trials, guidelines and regulatory news all alert you.</p><div class="row"><button class="p" value="ok">Add</button><button value="cancel" formnovalidate>Cancel</button></div></form>`;
  document.body.appendChild(dlg); dlg.showModal();
  dlg.addEventListener('close', async () => {
    const ok = dlg.returnValue === 'ok'; const kind = dlg.querySelector('input[name=k]:checked').value; const name = dlg.querySelector('#dn').value.trim(); const syn = dlg.querySelector('#ds').value; dlg.remove();
    if (!ok || !name) return;
    const terms = [name, ...syn.split(',')].map((x) => x.trim()).filter(Boolean);
    const key = (kind === 'area' ? 'area-' : '') + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const { error } = await sb.from('watchlist').upsert({ drug_key: key, label: name, kind, query: terms.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ') });
    if (error) { alert(error.message); return; }
    await loadWl(); drug = key; view = 'drug'; sel.clear(); render();
    startFetch(key);
  });
}
async function startFetch(key) {
  try { const { data: { session } } = await sb.auth.getSession(); await fetch(CFG.CHAT_URL.replace('/chat', '/fetchnow'), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token, apikey: CFG.SUPABASE_ANON }, body: JSON.stringify({ drug_key: key }) }); } catch (e) { /* status shows below */ }
  pollJob(key);
}
let pollT = null;
function pollJob(key) {
  clearTimeout(pollT);
  const tick = async () => {
    const { data: j } = await sb.from('fetch_jobs').select('*').eq('drug_key', key).maybeSingle();
    const box = $('jobbox');
    if (view === 'drug' && drug === key && box) {
      if (j && (j.status === 'queued' || j.status === 'running')) { box.innerHTML = `<div class="card"><b>Fetching everything about this item…</b><div class="m">${esc(j.message || '')} ${j.count ? j.count + ' stored so far' : ''}</div><div class="bar"><i></i></div></div>`; }
      else if (j && j.status === 'error') box.innerHTML = `<div class="card m" style="color:#b3261e">${esc(j.message)}</div>`;
      else if (j && j.status === 'done') { box.innerHTML = ''; if (!window._jobdone?.[key]) { (window._jobdone ||= {})[key] = 1; if (window._lc) delete window._lc[key]; await render(); return; } }
    }
    if (j && (j.status === 'queued' || j.status === 'running' || !j)) pollT = setTimeout(tick, 4000);
    else if (!j) pollT = setTimeout(tick, 4000);
  };
  tick();
}
const isSafety = (r) => r.kind === 'regulatory' && (/^Safety/.test(r.study_type || '') || /referral|safety|pharmacovigilance|withdraw|suspen|PRAC|DHPC|recall|restrict/i.test(r.title || ''));

const SYN = { oa: ['osteoarthritis'], osteoarthritis: ['oa', 'arthrosis'], rct: ['randomized controlled trial', 'randomised controlled trial'], copd: ['chronic obstructive pulmonary disease'], bph: ['benign prostatic hyperplasia'], luts: ['lower urinary tract symptoms'], gi: ['gastrointestinal'], mi: ['myocardial infarction'], ae: ['adverse events'], qol: ['quality of life'], fev1: ['forced expiratory volume'], lama: ['long-acting muscarinic antagonist'], laba: ['long-acting beta agonist'], nsaid: ['nonsteroidal anti-inflammatory'], nsaids: ['nonsteroidal anti-inflammatory'], ics: ['inhaled corticosteroid'], 'meta-analysis': ['meta analysis', 'systematic review'], ed: ['erectile dysfunction'], ckd: ['chronic kidney disease'], t2dm: ['type 2 diabetes'], pk: ['pharmacokinetics'], il1: ['interleukin-1', 'il-1'] };
function buildTsq(q) {
  const words = (x) => x.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); const phrase = (x) => { const w = words(x); return w.length ? '(' + w.join(' <-> ') + ')' : ''; };
  const parts = []; const re = /(-?)"([^"]+)"|(-?)(\S+)/g; let m; const used = [];
  while ((m = re.exec(q))) { const neg = !!(m[1] || m[3]); const raw = m[2] || m[4]; const base = phrase(raw); if (!base) continue;
    if (neg) { parts.push('!' + base); continue; }
    const key = raw.toLowerCase(); const syn = m[2] ? [] : (SYN[key] || []); if (syn.length) used.push(`${raw} = ${syn.join(' / ')}`);
    parts.push('(' + [base, ...syn.map(phrase)].filter(Boolean).join(' | ') + ')'); }
  return { tsq: parts.join(' & '), used };
}
const hlTitle = (h) => esc(h).replace(/\[\[/g, '<mark>').replace(/\]\]/g, '</mark>');
const kindTag = (r) => `<span class="tag t-${r.kind}">${isSafety(r) ? "SAFETY" : ({ study: "STUDY", guideline: r.study_type === "Guideline-related publication" ? "GUIDELINE-RELATED" : "GUIDELINE", regulatory: "REGULATORY", trial: "TRIAL", news: "NEWS, NOT EVIDENCE" }[r.kind] || r.kind)}</span>${r.rel === 'area' ? '<span class="tag" style="background:#eef6ff;color:#1b5e9e">THERAPY AREA</span>' : ''}`;
const GN = { rct: 'Randomised controlled trial', meta: 'Meta-analysis / systematic review', review: 'Review', obs: 'Observational', case: 'Case report / series', preclinical: 'Preclinical', other: 'Not stated' };
const snapHtml = (r) => { const s = r.snap || {}; const v = (x) => (x ? esc(x) : '<i>not stated</i>'); return `<div class="m" style="margin:6px 0;padding:6px 8px;background:#f4f7fb;border-radius:8px;line-height:1.5"><b>Study snapshot</b> (copied from the abstract, nothing inferred)<br><b>Type:</b> ${esc(GN[r.grp || 'other'])}${r.study_type && r.study_type !== 'Journal Article' ? ' (' + esc(r.study_type) + ')' : ''} · <b>Participants:</b> ${v(s.n)} · <b>Duration:</b> ${v(s.d)}<br><b>Primary endpoint:</b> ${v(s.e)}</div>`; };
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const vanc = (r, i) => { const au = (r.authors || []).map((a) => a.n).filter(Boolean); const A = au.length > 6 ? au.slice(0, 6).join(', ') + ', et al' : au.join(', '); const d = String(r.pub_date || '').split('-'); const date = d[0] ? [d[0], d[1] ? MON[+d[1] - 1] : '', ''].filter(Boolean).join(' ') : ''; return `${i + 1}. ${A ? A + '. ' : ''}${String(r.title || '').replace(/\.$/, '')}. ${r.journal ? r.journal + '. ' : ''}${date}${r.doi ? '. doi:' + r.doi : r.pmid ? '. PMID: ' + r.pmid : ''}.`; };
const risOf = (r) => ['TY  - JOUR', ...(r.authors || []).filter((a) => a.n).map((a) => 'AU  - ' + a.n), 'TI  - ' + r.title, 'JO  - ' + (r.journal || ''), 'PY  - ' + String(r.pub_date || '').slice(0, 4), r.doi ? 'DO  - ' + r.doi : '', r.pmid ? 'AN  - PMID ' + r.pmid : '', 'UR  - ' + (r.url || ''), 'ER  - '].filter(Boolean).join('\n');
const cardHtml = (r, selectable) => `<div class="card"><div>${selectable ? `<input type="checkbox" data-sel="${r.id}" style="width:auto;margin-right:8px" ${sel.has(r.id) ? 'checked' : ''}>` : ''}${kindTag(r)}${r.is_oa ? '<span class="tag t-oa">Open access</span>' : r.kind === 'study' || r.kind === 'guideline' ? '<span class="tag t-cl">No free PDF</span>' : ''}${r.q ? `<span class="tag t-cl" title="SCImago Journal Rank best quartile (2024 edition). Journals not in SJR show no badge.">${r.q}</span>` : ''}${r.cited_by != null ? `<span class="tag t-cl" title="Citations counted by OpenAlex">Cited by ${r.cited_by}</span>` : ''}<span class="m">${esc(r.study_type || '')} · ${esc(r.pub_date || '')} · ${esc(r.journal || '')}</span>${(r.topics || []).includes('h2h') && r.vs ? `<span class="tag t-trial">Compared with: ${esc(r.vs)}</span>` : ''}</div>
<div class="title">${r._hl || esc(r.title)}</div><div class="m">${r.pmid ? 'PMID ' + esc(r.pmid) : ''} ${r.pmcid ? '· ' + esc(r.pmcid) : ''} ${r.doi ? '· DOI ' + esc(r.doi) : ''} ${r.status ? '· Status: ' + esc(({ AP: 'Approved (AP)', TA: 'Tentatively approved (TA)' })[r.status] || r.status) : ''}</div>
${r.kind === 'study' ? snapHtml(r) : ''}<div class="row">${r.pdf_url ? `<a class="btn p" href="${esc(r.pdf_url)}" target="_blank" rel="noopener">Download PDF</a>` : ''}<a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener">Open source</a><button data-sum="${r.id}">Summary</button><button data-share="${r.id}">Share</button><button data-save="${r.id}">Save</button></div><div id="s${r.id}"></div></div>`;
function summaryText(r) {
  const sents = (r.abstract || '').split(/(?<=[.!?])\s+/).filter(Boolean); const concl = sents.slice(-2).join(' ');
  const ref = `${r.title}. ${r.journal || ''} ${r.pub_date || ''}. ${r.pmid ? 'PMID ' + r.pmid + '. ' : ''}${r.doi ? 'DOI ' + r.doi : r.url}`;
  return `Type: ${r.study_type || 'n/a'}${r.status ? ' | Status: ' + r.status : ''}\n${r.abstract ? `Abstract (first sentences): ${sents.slice(0, 2).join(' ')}\nConclusion as written: ${concl}` : 'No abstract stored. Open the source.'}\nSource basis: ${r.abstract ? 'abstract only' : 'metadata only'} (extract, not an AI interpretation).\nReference: ${ref}`;
}
async function shareItem(r) {
  const url = r.url || location.href; const data = { title: r.title, text: r.title, url };
  try { if (navigator.share) { await navigator.share(data); return 'Shared'; } } catch (e) { if (e.name === 'AbortError') return 'Share'; }
  try { await navigator.clipboard.writeText(`${r.title}\n${url}`); return 'Link copied'; } catch { prompt('Copy this link', url); return 'Share'; }
}
function wire(root, list) {
  root.querySelectorAll('[data-share]').forEach((b) => (b.onclick = async () => { const r = list.find((x) => x.id == b.dataset.share); const t = await shareItem(r); b.textContent = t; setTimeout(() => (b.textContent = 'Share'), 2000); }));
  root.querySelectorAll('[data-sum]').forEach((b) => (b.onclick = async () => { const r = list.find((x) => x.id == b.dataset.sum); await withAbstracts([r]); $('s' + r.id).innerHTML = `<div class="sum">${esc(summaryText(r))}</div>`; }));
  root.querySelectorAll('[data-save]').forEach((b) => (b.onclick = async () => { const { error } = await sb.from('saved').upsert({ record_id: +b.dataset.save }); b.textContent = error ? 'Error' : 'Saved'; }));
  root.querySelectorAll('[data-sel]').forEach((c) => (c.onchange = () => (c.checked ? sel.add(+c.dataset.sel) : sel.delete(+c.dataset.sel))));
}
async function render() {
  if (view === 'admin' && me?.role !== 'admin') { view = 'home'; drug = null; }
  document.querySelector('.side')?.classList.remove('open');
  document.querySelectorAll('.nav[data-v]').forEach((n) => n.classList.toggle('on', n.dataset.v === view && !drug));
  const host = $('main'); host.innerHTML = ''; const m = document.createElement('div'); host.appendChild(m); m.innerHTML = '<p class="m">Loading…</p>';
  if (view === 'home') await homeView(m);
  else if (view === 'feed') {
    const { data } = await sb.from('alerts').select('id,read,created_at,records(*)').order('created_at', { ascending: false }).limit(60);
    const list = (data || []).map((a) => ({ ...a.records, _a: a })).filter((r) => r.id && r.rel !== 'weak');
    m.innerHTML = `<div class="top"><h2>Alerts feed</h2><button id="mr">Mark all read</button></div>` + (list.length ? list.map((r) => cardHtml(r, false)).join('') : '<div class="card m">No alerts yet. When a new study, trial update, guideline or regulatory item appears for a drug on your list, it shows here and you get a notification. Open a drug on the left to see what is already stored.</div>');
    wire(m, list); const mr = $('mr'); if (mr) mr.onclick = async () => { await sb.from('alerts').update({ read: true }).eq('read', false); loadWl(); render(); };
  } else if (view === 'drug') {
    const d = wl.find((x) => x.drug_key === drug); if (!d) { view = 'home'; return render(); }
    const COLS = 'snap,nsz,q,cited_by,rel,topics,vs,grp,id,uid,drug_key,kind,title,pub_date,study_type,journal,is_oa,pmid,pmcid,doi,url,pdf_url,status';
    window._lc ||= {}; let list; const hit = window._lc[drug];
    if (hit && Date.now() - hit.t < 300000 && !window._jobdone?.__fresh) list = hit.l.slice();
    else {
      m.innerHTML = `<div class="top"><h2>${esc(d.label)}</h2></div><div class="card"><b>Loading everything stored for ${esc(d.label)}…</b><div class="m">Large items take a few seconds the first time. Next opens are instant.</div><div class="bar"><i></i></div></div>`;
      const { count } = await sb.from('records').select('id', { count: 'exact', head: true }).eq('drug_key', drug); const n = Math.min(count || 0, 20000);
      const pages = await Promise.all(Array.from({ length: Math.ceil(n / 1000) }, (_, k) => sb.from('records').select(COLS).eq('drug_key', drug).order('pub_date', { ascending: false }).order('id').range(k * 1000, k * 1000 + 999)));
      list = pages.flatMap((p) => p.data || []); window._lc[drug] = { t: Date.now(), l: list.slice() };
    }
    const weak = list.filter((r) => r.rel === 'weak'); list = list.filter((r) => r.rel !== 'weak'); window._weak = weak; if (window._sr) { const ix = new Map(window._sr.map((x, i) => [x.id, i])); list = list.filter((r) => ix.has(r.id)).map((r) => ({ ...r, _hl: hlTitle(window._sr[ix.get(r.id)].hl) })).sort((a, b) => ix.get(a.id) - ix.get(b.id)); }
    const { data: fj } = await sb.from('fetch_jobs').select('checked,status').eq('drug_key', drug).maybeSingle(); window._checked = fj?.checked || ''; cache = Object.fromEntries(list.map((r) => [r.id, r]));
    if (!m.isConnected) return;
    const f = window._f || 'all'; window._list = list; list._key = drug; const G = window._g || 'all'; const T = window._t || 'all'; const shown = f === 'weak' ? weak : list.filter((r) => (f === 'safety' ? isSafety(r) : f === 'all' ? r.kind !== 'news' : r.kind === f && (f !== 'study' || ((G === 'all' || (r.grp || 'other') === G) && (T === 'all' || (r.topics || ['other']).includes(T))))));
    const GR = [['rct', 'Randomised controlled trials'], ['meta', 'Meta-analyses / systematic reviews'], ['review', 'Reviews'], ['obs', 'Observational'], ['case', 'Case reports / series'], ['preclinical', 'Preclinical (animal / in vitro)'], ['other', 'Other']]; const gn = (g) => list.filter((r) => r.kind === 'study' && (r.grp || 'other') === g).length;
    const TP = [['h2h', 'Head-to-head'], ['eff', 'Efficacy'], ['safe', 'Safety / tolerability'], ['pk', 'Pharmacokinetics'], ['econ', 'Pharmacoeconomics'], ['other', 'Other']]; const inG = (r) => G === 'all' || (r.grp || 'other') === G; const tn = (t) => list.filter((r) => r.kind === 'study' && inG(r) && (r.topics || ['other']).includes(t)).length;
    const TOPS = `<div class="row" id="tchips"><span class="m" style="align-self:center">Topic:</span><button data-t="all" ${T === 'all' ? 'class="p"' : ''}>Any topic</button>${TP.map(([t, l]) => `<button data-t="${t}" ${T === t ? 'class="p"' : ''}>${l} (${tn(t)})</button>`).join('')}</div>`;
    const S = window._s || {}; const SEARCH = `<div class="card" id="sbox"><div class="row"><input id="q" style="flex:1 1 260px;width:auto;min-width:220px" placeholder='Search title, abstract, authors. Use "exact phrase" and -exclude' value="${esc(S.q || '')}"><select id="sort" style="width:auto;flex:none"><option value="rel" ${S.sort !== 'new' ? 'selected' : ''}>Most relevant</option><option value="new" ${S.sort === 'new' ? 'selected' : ''}>Newest</option><option value="cited" ${S.sort === 'cited' ? 'selected' : ''}>Most cited</option></select><button class="p" id="qgo" style="flex:none">Search</button><button id="qclr">Clear</button></div><div class="row"><input id="yf"  type="number" placeholder="Year from" style="width:110px;flex:none" value="${esc(S.from || '')}"><input id="yt"  type="number" placeholder="Year to" style="width:110px;flex:none" value="${esc(S.to || '')}"><input id="jn"  placeholder="Journal contains" style="width:170px;flex:none" value="${esc(S.journal || '')}"><input id="cn"  placeholder="Author country (e.g. Egypt)" style="width:190px;flex:none" value="${esc(S.country || '')}"><input id="mn" type="number" min="0" placeholder="Min participants" style="width:150px;flex:none" value="${esc(S.minn || '')}"><select id="sq" style="width:auto;flex:none"><option value="">Any journal quartile</option>${['Q1','Q2','Q3','Q4'].map((k) => `<option ${S.qt === k ? 'selected' : ''}>${k}</option>`).join('')}</select><input id="mc" type="number" min="0" placeholder="Min citations" style="width:130px;flex:none" value="${esc(S.minc || '')}"><label class="m"><input id="oa" type="checkbox" style="width:auto" ${S.oa ? 'checked' : ''}> Open access only</label></div>${window._sr ? `<p class="m">${list.length} results${S.used && S.used.length ? ' · synonyms used: ' + esc(S.used.join('; ')) : ''}. "Smart" here means a medical synonym and abbreviation list plus stemmed full-text ranking; it is not AI and does not understand meaning.</p>` : ''}</div>`;
    const chips = f === 'study' ? `<div class="row" id="gchips"><button data-g="all" ${G === 'all' ? 'class="p"' : ''}>All studies (${list.filter((r) => r.kind === 'study').length})</button>${GR.map(([g, l]) => `<button data-g="${g}" ${G === g ? 'class="p"' : ''}>${l} (${gn(g)})</button>`).join('')}</div>${TOPS}<p class="m">Each study is placed in one study-type group only. Publication-type tags from Europe PMC decide first; title and abstract keywords are used only when the tags do not say. "Other" holds letters, comments, non-randomised trials and articles without a clear design.</p>` : '';
    const n = (k) => list.filter((r) => r.kind === k).length;
    m.innerHTML = `<div class="top"><h2>${esc(d.label)}</h2><div class="row" style="margin:0"><button class="p" id="ppt">Build PPT (<span id="sc">${sel.size}</span> selected)</button><button id="rf">Refresh</button><button id="gl">Evidence at a glance</button><button id="mp">Meeting pack (PPT)</button><button id="exp">Export Word summary</button><button id="rm">Remove</button></div></div>
<div class="m" style="margin-top:6px">${list.filter((r) => r.kind !== 'news').length} items stored · ${n('study')} published studies (journals, via Europe PMC) · ${list.filter((r) => r.kind === 'guideline' && r.study_type !== 'Guideline-related publication').length} guidelines + ${list.filter((r) => r.study_type === 'Guideline-related publication').length} guideline-related publications · ${n('trial')} registered trials (ClinicalTrials.gov) · ${n('regulatory')} regulatory · ${n('news')} news · query: ${esc(d.query)}</div>
<div id="jobbox"></div>${SEARCH}<div class="row">${['all', 'study', 'guideline', 'trial', 'regulatory', 'safety', 'news', 'speakers', 'weak'].map((k) => `<button data-f="${k}" ${f === k ? 'class="p"' : ''}>${({ all: 'All', study: 'Published studies', guideline: 'Guidelines and related', trial: 'Registered trials', regulatory: 'Regulatory', safety: 'Safety alerts', news: 'News', speakers: 'International speakers', weak: `Weak matches (${weak.length})` })[k]}</button>`).join('')}</div>` +
      chips + (f === 'speakers' ? speakersHtml(await withAuthors(list)) : !shown.length && f === 'regulatory' && fj?.status === 'done' ? `<div class="card m"><b>No regulatory items found for this term.</b> Sources checked: SFDA registered and under-registration lists, EMA referrals, EMA medicines, EMA news, FDA (Drugs@FDA). Result counts per source: ${esc(window._checked || 'n/a')}. Not covered because there is no public feed: Egyptian Drug Authority (EDA) and the SFDA full drug list.</div>` : shown.length ? shown.slice(0, window._lim || 100).map((r) => cardHtml(r, true)).join('') + (shown.length > (window._lim || 100) ? `<div class="row"><button id="more">Show more (${shown.length - (window._lim || 100)} left)</button></div>` : '') : (window._sr || f !== 'all' ? '<div class="card m">No results for these filters. Loosen a filter or press Clear.</div>' : '<div class="card m">Nothing stored yet. The full backlog is being fetched now, this page fills in by itself.</div>'));
    wire(m, list.concat(weak)); m.querySelectorAll('[data-sel]').forEach((c) => c.addEventListener('change', () => ($('sc').textContent = sel.size)));
    m.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { window._f = b.dataset.f; window._g = 'all'; window._t = 'all'; render(); }));
    if (!fj) startFetch(drug); else pollJob(drug); const sc = $('spcsv'); if (sc) sc.onclick = () => speakersCsv(d); m.querySelectorAll('[data-oc]').forEach((b) => (b.onclick = () => orcidLookup(b.dataset.oc, document.getElementById('oc-' + b.dataset.oc)))); if ($('more')) $('more').onclick = () => { window._lim = (window._lim || 100) + 200; render(); };
    $('qgo').onclick = async () => { const q = $('q').value.trim(); const b = buildTsq(q); window._s = { q, sort: $('sort').value, from: $('yf').value, to: $('yt').value, journal: $('jn').value, country: $('cn').value, minc: $('mc').value, qt: $('sq').value, minn: $('mn').value, oa: $('oa').checked, used: b.used };
      const x = window._s; const active = q || x.from || x.to || x.journal || x.country || x.oa || x.minc || x.minn || x.qt || x.sort === 'cited'; if (!active) { window._sr = null; return render(); }
      $('qgo').textContent = 'Searching…'; const { data, error } = await sb.rpc('search_records', { p_drug: drug, p_tsq: b.tsq, p_from: x.from ? +x.from : null, p_to: x.to ? +x.to : null, p_oa: x.oa, p_journal: x.journal, p_country: x.country, p_minc: x.minc ? +x.minc : 0, p_q: x.qt || '', p_minn: x.minn ? +x.minn : 0, p_sort: x.sort, p_limit: 3000 });
      if (error) { $('qgo').textContent = 'Error: ' + error.message.slice(0, 60); return; } window._sr = data || []; window._lim = 100; render(); };
    $('qclr').onclick = () => { window._s = null; window._sr = null; render(); };
    m.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => { window._t = b.dataset.t; window._lim = 100; render(); }));
    m.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => { window._g = b.dataset.g; window._lim = 100; render(); }));
    m.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => (window._lim = 100)));
    $('ppt').onclick = () => buildPpt(d, list); $('mp').onclick = () => meetingPack(d, list); $('rf').onclick = () => { delete window._lc[drug]; window._jobdone = {}; startFetch(drug); }; if ($('spq')) wireNotes(m); const sq = $('spq'); if (sq) sq.oninput = () => { const v = sq.value.toLowerCase(); m.querySelectorAll('[data-sp]').forEach((c) => c.classList.toggle('hide', !c.dataset.sp.includes(v))); };
     $('exp').onclick = () => exportSummary(d, list); $('gl').onclick = () => glance(d, list); if (window._openGlance === drug) { const tgt = drug; let n = 0, seen = 0; const iv = setInterval(() => { n++; if (n > 40 || view !== 'drug' || drug !== tgt) { clearInterval(iv); window._openGlance = null; return; } if ($('glbox')) { if (++seen >= 3) { clearInterval(iv); window._openGlance = null; } return; } seen = 0; const gb = $('gl'); if (gb && !document.querySelector('.bar')) gb.click(); }, 1000); }
    $('rm').onclick = async () => { if (confirm('Remove this from your list?')) { await sb.from('watchlist').delete().eq('drug_key', drug); drug = null; view = 'home'; await loadWl(); render(); } };
    await sb.from('alerts').update({ read: true }).in('record_id', list.map((r) => r.id)).eq('read', false); loadWl();
  } else if (view === 'saved') {
    const { data } = await sb.from('saved').select('record_id,records(*)').order('created_at', { ascending: false }); const list = (data || []).map((s) => s.records).filter(Boolean);
    m.innerHTML = `<div class="top"><h2>Reference library (saved studies)</h2><div class="row" style="margin:0"><button class="p" id="vcopy">Copy Vancouver references</button><button id="vtxt">Download Vancouver (.txt)</button><button id="vris">Download RIS (EndNote / Zotero / Mendeley)</button><button id="vev">Evidence table (CSV)</button></div></div><p class="m">${list.length} saved. Vancouver style as stored: up to 6 authors then et al, title, journal, date, DOI. Volume and page numbers are not stored, so they are left out.</p>` + (list.length ? list.map((r) => cardHtml(r, false)).join('') : '<div class="card m">Nothing saved yet.</div>'); wire(m, list); const VT = () => list.map(vanc).join('\n'); $('vcopy').onclick = async () => { try { await navigator.clipboard.writeText(VT()); $('vcopy').textContent = 'Copied'; } catch (e) { $('vcopy').textContent = 'Copy blocked, use download'; } }; $('vtxt').onclick = () => dlBlob(new Blob([VT()], { type: 'text/plain' }), 'references-vancouver.txt'); $('vris').onclick = () => dlBlob(new Blob([list.map(risOf).join('\n')], { type: 'application/x-research-info-systems' }), 'references.ris'); $('vev').onclick = () => evidenceCsv(list);
  } else if (view === 'compare') await compareView(m);
  else if (view === 'digest') await digestView(m);
  else if (view === 'conf') await confView(m);
  else if (view === 'sa') await saView(m);
  else if (view === 'news') await newsView(m);
  else if (view === 'sources') await sourcesView(m);
  else if (view === 'chat') chatView(m);
  else if (view === 'settings') settingsView(m);
  else if (view === 'admin') adminView(m);
}
async function homeView(m) {
  const { data: al } = await sb.from('alerts').select('records(drug_key,rel)').eq('read', false); const unread = {}; (al || []).forEach((a) => { const k = a.records?.rel === 'weak' ? null : a.records?.drug_key; if (k) unread[k] = (unread[k] || 0) + 1; });
  const cards = await Promise.all(wl.map(async (d) => {
    const [{ count }, { data: last }, { data: jb }] = await Promise.all([sb.from('records').select('id', { count: 'exact', head: true }).neq('rel', 'weak').neq('kind', 'news').eq('drug_key', d.drug_key), sb.from('records').select('title,pub_date,kind').neq('rel', 'weak').neq('kind', 'news').eq('drug_key', d.drug_key).order('pub_date', { ascending: false, nullsFirst: false }).limit(1), sb.from('fetch_jobs').select('status,message').eq('drug_key', d.drug_key).maybeSingle()]);
    const busy = jb && (jb.status === 'queued' || jb.status === 'running'); const l = last?.[0];
    return `<div class="hc" data-hd="${esc(d.drug_key)}">${unread[d.drug_key] ? `<span class="new">${unread[d.drug_key]} new</span>` : ''}<h3>${d.kind === 'area' ? '◎ ' : ''}${esc(d.label)}</h3><div class="m">${d.kind === 'area' ? 'Therapy area' : 'Drug'}</div><div class="n"><span><b>${count || 0}</b>items</span><span><b>${unread[d.drug_key] || 0}</b>new alerts</span></div><div class="l">${busy ? 'Fetching the full backlog…' : l ? `<span class="m">Latest · ${esc(l.pub_date || '')} · ${esc(l.kind)}</span><br>${esc(l.title.slice(0, 120))}` : 'Nothing stored yet.'}</div></div>`;
  }));
  m.innerHTML = `<div class="top"><h2>Home</h2></div><p class="m">${wl.length ? 'Tap a card to open everything stored for it.' : 'You are not following anything yet.'}</p><div class="hg">${cards.join('')}<div class="hc" id="hadd" style="display:flex;align-items:center;justify-content:center;border-style:dashed;color:#2f5fd0;min-height:140px">+ Add drug or therapy area</div></div>`;
  m.querySelectorAll('[data-hd]').forEach((c) => { const b = document.createElement('button'); b.textContent = 'Evidence at a glance'; b.style.marginTop = '10px'; b.onclick = (e) => { e.stopPropagation(); drug = c.dataset.hd; view = 'drug'; sel.clear(); window._openGlance = c.dataset.hd; render(); }; c.appendChild(b); });
  m.querySelectorAll('[data-hd]').forEach((c) => (c.onclick = () => { drug = c.dataset.hd; view = 'drug'; sel.clear(); render(); }));
  $('hadd').onclick = addDrug;
  if (wl.some((d) => false)) return;
}
const COUNTRIES = ['United States', 'USA', 'United Kingdom', 'UK', 'Germany', 'France', 'Italy', 'Spain', 'Egypt', 'Saudi Arabia', 'China', 'Japan', 'Korea', 'India', 'Canada', 'Australia', 'Brazil', 'Netherlands', 'Belgium', 'Switzerland', 'Sweden', 'Denmark', 'Norway', 'Turkey', 'Iran', 'Pakistan', 'Vietnam', 'Thailand', 'Malaysia', 'Taiwan', 'Poland', 'Greece', 'Portugal', 'Austria', 'Mexico', 'Argentina', 'United Arab Emirates', 'Jordan', 'Lebanon', 'Singapore', 'Hong Kong', 'Israel', 'Russia', 'Ukraine', 'Indonesia', 'Nigeria', 'South Africa', 'Ireland', 'Finland', 'Czech Republic', 'Hungary'];
const countryOf = (a) => COUNTRIES.find((c) => new RegExp('\\b' + c + '\\b', 'i').test(a || '')) || '';

const snKey = (e) => (e.orcid ? 'orcid:' + e.orcid : 'n:' + e.n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
async function wireNotes(root) {
  const { data } = await sb.from('speaker_notes').select('skey,note,tags'); const m = new Map((data || []).map((r) => [r.skey, r]));
  root.querySelectorAll('[data-tg]').forEach((i) => { const r = m.get(i.dataset.tg); if (r) i.value = r.tags || ''; });
  root.querySelectorAll('[data-nt]').forEach((i) => { const r = m.get(i.dataset.nt); if (r) i.value = r.note || ''; });
  root.querySelectorAll('[data-sv]').forEach((b) => (b.onclick = async () => { const k = b.dataset.sv; const tg = root.querySelector(`[data-tg="${CSS.escape(k)}"]`).value, nt = root.querySelector(`[data-nt="${CSS.escape(k)}"]`).value; const { error } = await sb.from('speaker_notes').upsert({ skey: k, name: b.dataset.nm, tags: tg, note: nt, updated_at: new Date().toISOString() }, { onConflict: 'user_id,skey' }); root.querySelector(`[data-ss="${CSS.escape(k)}"]`).textContent = error ? ' Not saved: ' + error.message : ' Saved'; }));
}
function speakersHtml(list) {
  const map = new Map();
  for (const r of list) for (const a of r.authors || []) { if (!a?.n) continue; const k = a.n.toLowerCase().replace(/\./g, '').trim(); const e = map.get(k) || { n: a.n, aff: '', orcid: '', email: '', pubs: [], trials: [] }; if (!e.aff && a.a) e.aff = a.a; if (!e.orcid && a.o) e.orcid = a.o; const em = (a.a || '').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/); if (em && !e.email) e.email = em[0]; if (r.kind === 'trial') e.trials.push({ r, role: a.role }); else e.pubs.push(r); map.set(k, e); }
  const all = [...map.values()].sort((x, y) => y.pubs.length + y.trials.length - (x.pubs.length + x.trials.length)); window._spAll = all; const arr = all.slice(0, 150);
  if (!arr.length) return '<div class="card m">No author data stored yet for this item. It is filled by the next fetch (use Refresh).</div>';
  return `<p class="m">Authors and investigators taken from public publication and ClinicalTrials.gov records stored for this item. Affiliation, ORCID and an email appear only when the paper or registry itself publishes them. Country is read from the affiliation text. Names with initials only can belong to different people, so check the affiliation. LinkedIn links are search links, nothing is scraped. No phone numbers or private contact details are collected.</p><div class="row"><input id="spq" placeholder="Filter by name, institution or country" style="flex:1"><button class="p" id="spcsv">Export all ${all.length} speakers (CSV)</button></div>` + arr.map((e) => {
    const c = countryOf(e.aff); const key = (e.n + ' ' + e.aff + ' ' + c).toLowerCase();
    return `<div class="card" data-sp="${esc(key)}"><div><b>${esc(e.n)}</b> ${c ? `<span class="tag t-oa">${esc(c)}</span>` : ''}</div>${e.orcid ? `<div class="m">ORCID: <a href="https://orcid.org/${esc(e.orcid)}" target="_blank" rel="noopener">${esc(e.orcid)}</a></div>` : ''}<div class="m">${esc(e.aff || 'Affiliation not published in the record')}</div><div class="m">${e.pubs.length} publication${e.pubs.length === 1 ? '' : 's'} on this topic${e.trials.length ? ' · ' + e.trials.length + ' trial role' + (e.trials.length === 1 ? '' : 's') + ': ' + esc([...new Set(e.trials.map((t) => (t.role || '').replace(/_/g, ' ').toLowerCase()))].join(', ')) : ''}${e.email ? ' · Email printed in the paper: ' + esc(e.email) : ''}</div><div class="m">Email: ${e.email ? esc(e.email) + ' (printed in the paper)' : 'not published in the records'} · Phone: not publicly available in the records · LinkedIn: <a href="https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(e.n + ' ' + (e.aff || '').split(',').slice(0, 2).join(' '))}" target="_blank" rel="noopener">people search (name + affiliation)</a></div>${e.orcid ? `<div class="m"><button data-oc="${esc(e.orcid)}">Check public ORCID profile</button> <span id="oc-${esc(e.orcid)}"></span></div>` : ''}<div class="m"><b>My notes and tags</b> (private to you)<div class="row"><input data-tg="${esc(snKey(e))}" placeholder="Tags, e.g. KOL, advisory board, EAU" style="flex:1 1 200px"><button data-sv="${esc(snKey(e))}" data-nm="${esc(e.n)}">Save</button></div><textarea data-nt="${esc(snKey(e))}" rows="2" placeholder="Your notes about this speaker" style="width:100%;box-sizing:border-box"></textarea><span class="m" data-ss="${esc(snKey(e))}"></span></div><details><summary class="m">Show publications and trials</summary>${e.pubs.slice(0, 8).map((r) => `<div class="m">· <a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title.slice(0, 110))}</a> (${esc(String(r.pub_date || '').slice(0, 4))})</div>`).join('')}${e.trials.slice(0, 5).map((t) => `<div class="m">· Trial: <a href="${esc(t.r.url)}" target="_blank" rel="noopener">${esc(t.r.title.slice(0, 110))}</a></div>`).join('')}</details></div>`; }).join('');
}
async function orcidLookup(id, out) {
  out.textContent = 'Checking…';
  try { const r = await fetch(`https://pub.orcid.org/v3.0/${id}/person`, { headers: { accept: 'application/json' } }); if (!r.ok) throw new Error(r.status); const j = await r.json();
    const em = (j.emails?.email || []).map((x) => x.email); const urls = (j['researcher-urls']?.['researcher-url'] || []).map((x) => ({ n: x['url-name'], u: x.url?.value })).filter((x) => x.u);
    const li = urls.find((x) => /linkedin\.com/i.test(x.u));
    out.innerHTML = `Public ORCID record: email ${em.length ? esc(em.join(', ')) : 'not public'} · LinkedIn ${li ? `<a href="${esc(li.u)}" target="_blank" rel="noopener">listed by the researcher</a>` : 'not listed'}${urls.filter((x) => x !== li).slice(0, 3).map((x) => ` · <a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.n || 'link')}</a>`).join('')}`;
  } catch (e) { out.textContent = 'Could not read ORCID (' + e.message + ').'; }
}
function speakersCsv(d) {
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const head = ['Name', 'Affiliation', 'Country (from affiliation)', 'ORCID', 'ORCID link', 'Email (only if printed in a paper)', 'Phone', 'LinkedIn people search', 'Publications on this topic', 'Trial roles', 'Trial role types', 'Source links (publications)'];
  const rows = (window._spAll || []).map((e) => [e.n, e.aff, countryOf(e.aff), e.orcid, e.orcid ? 'https://orcid.org/' + e.orcid : '', e.email || 'not published in the records', 'not publicly available', 'https://www.linkedin.com/search/results/people/?keywords=' + encodeURIComponent(e.n + ' ' + (e.aff || '').split(',').slice(0, 2).join(' ')), e.pubs.length, e.trials.length, [...new Set(e.trials.map((t) => (t.role || '').replace(/_/g, ' ').toLowerCase()))].join('; '), e.pubs.slice(0, 15).map((r) => r.url).join(' ; ')]);
  dlBlob(new Blob(['\ufeff' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${d.label}-speakers.csv`);
}
function meetingPack(d, list) {
  const top = (k, n, f) => list.filter((r) => r.kind === k && (!f || f(r))).slice(0, n);
  const items = [...top('guideline', 6), ...top('regulatory', 6), ...list.filter((r) => r.kind === 'trial').sort((a, b) => (/recruit/i.test(b.status || '') ? 1 : 0) - (/recruit/i.test(a.status || '') ? 1 : 0)).slice(0, 6), ...top('study', 10, (r) => /randomi|meta|systematic/i.test(r.study_type || '') && r.abstract)];
  if (!items.length) { alert('Nothing stored yet for this item.'); return; }
  buildPpt(d, items, true);
}
async function digestView(m) {
  const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  let html = `<div class="top"><h2>Weekly digest</h2></div><p class="m">Everything dated ${since} or later for your watchlist, grouped by item. Guidelines, safety and regulatory items first. The same summary is pushed to your phone once a week (Monday) if notifications are on.</p>`;
  const lists = [];
  for (const d of wl) { const { data } = await sb.from('records').select(LIGHTCOLS).eq('drug_key', d.drug_key).gte('pub_date', since).neq('rel', 'weak').order('pub_date', { ascending: false }).limit(300); lists.push([d, data || []]); }
  const rank = (r) => (r.kind === 'guideline' ? 0 : isSafety(r) ? 1 : r.kind === 'regulatory' ? 2 : r.kind === 'trial' ? 3 : 4);
  for (const [d, l] of lists) {
    const c = (k) => l.filter((r) => r.kind === k).length;
    html += `<div class="card"><b>${esc(d.label)}</b><p class="m">${l.length} new this week: ${c('study')} published studies · ${c('guideline')} guidelines · ${c('trial')} registered trial updates · ${c('regulatory')} regulatory · ${c('news')} news (not evidence)${l.filter(isSafety).length ? ` (${l.filter(isSafety).length} safety)` : ''}</p></div>`;
    const top = l.slice().sort((a, b) => rank(a) - rank(b)).slice(0, 12); top._key = d.drug_key; window._list = (window._list || []).concat(top);
    html += top.map((r) => cardHtml(r, false)).join('') + (l.length > 12 ? `<p class="m">+ ${l.length - 12} more in ${esc(d.label)}.</p>` : '');
  }
  m.innerHTML = html + (wl.length ? '' : '<div class="card m">Add a drug first.</div>'); wire(m, lists.flatMap(([, l]) => l));
}
async function confView(m) {
  const { CONFS, AREAS, CONF_VERIFIED } = await import('./conferences.js?v=20261202142358');
  const today = new Date().toISOString().slice(0, 10);
  const mine = (c) => wl.filter((d) => c.areas.some((a) => (AREAS[a] || [a]).some((k) => (d.label + ' ' + d.drug_key).toLowerCase().includes(k)))).map((d) => d.label);
  const list = CONFS.filter((c) => c.end >= today).sort((a, b) => a.start.localeCompare(b.start));
  const f = window._cf || 'mine'; const shown = list.filter((c) => f === 'all' || mine(c).length);
  m.innerHTML = `<div class="top"><h2>Conferences</h2></div><p class="m">Upcoming congresses for the therapy areas of your watchlist, with dates taken from each society's own page or announcement (last verified ${CONF_VERIFIED}). This is a curated list, not a complete calendar: societies not listed here are not covered yet. Each row links to its source.</p><div class="row"><button data-cf="mine" ${f === 'mine' ? 'class="p"' : ''}>For my watchlist</button><button data-cf="all" ${f === 'all' ? 'class="p"' : ''}>All listed</button></div>` +
    (shown.map((c) => `<div class="card"><b>${esc(c.name)}</b><div class="m">${c.start} to ${c.end} · ${esc(c.place)}</div>${mine(c).length ? `<div class="m">Relevant to: ${esc(mine(c).join(', '))}</div>` : ''}${c.note ? `<div class="m">${esc(c.note)}</div>` : ''}<div class="row"><a href="${esc(c.url)}" target="_blank" rel="noopener"><button>Source</button></a></div></div>`).join('') || '<div class="card m">No listed congress matches your watchlist yet. Switch to "All listed".</div>');
  m.querySelectorAll('[data-cf]').forEach((b) => (b.onclick = () => { window._cf = b.dataset.cf; render(); }));
}
async function compareView(m) {
  const vals = window._cmpq || ['', '', '', ''];
  m.innerHTML = `<div class="top"><h2>Compare drugs</h2></div><p class="m">Type 2 to 4 drugs of your choice (any drug, not only your watchlist). Generic names work best, for example silodosin or tamsulosin. Numbers come live from public sources: PubMed, ClinicalTrials.gov, openFDA drug labels, Drugs@FDA, the EMA medicines and referral lists, Health Canada's drug database and the SFDA lists stored in this app. You can also type a brand name when it is a single-ingredient product. <b>Counts show how much research exists, not which drug is better.</b> Every row of the comparison names its source. A head-to-head trial is listed only when the registry record shows each drug in its own separate arm.</p><div class="card"><div id="cmpin" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px">${vals.map((v, i) => `<input data-q="${i}" value="${esc(v)}" placeholder="Drug ${i + 1}${i < 2 ? '' : ' (optional)'}" autocomplete="off">`).join('')}</div><div class="row" style="margin-top:10px"><button class="p" id="cmpgo">Compare</button><button id="cmpclr">Clear</button></div></div><div id="cmpout"></div>`;
  const read = () => [...m.querySelectorAll('[data-q]')].map((x) => x.value.trim().replace(/["\\]/g, ''));
  const go = () => { window._cmpq = read(); runCompare(m, window._cmpq.filter((x) => x).filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i).slice(0, 4)); };
  $('cmpgo').onclick = go; $('cmpclr').onclick = () => { window._cmpq = ['', '', '', '']; compareView(m); };
  m.querySelectorAll('[data-q]').forEach((x) => (x.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }));
  if (vals.filter((x) => x).length >= 2) go();
}
const _fetchT = async (u, ms = 12000) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { return await fetch(u, { signal: c.signal }); } finally { clearTimeout(t); } };
const _j = async (u, ms) => { const r = await _fetchT(u, ms); if (!r.ok) throw new Error(r.status); return r.json(); };
const _sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// PubMed (NCBI E-utilities) allows about 3 requests a second without a key, so calls are spaced out and a 429 is retried.
let _pmAt = 0;
const _pm = async (path) => {
  for (let k = 0; k < 3; k++) {
    const now = Date.now(); const wait = Math.max(0, _pmAt + 380 - now); _pmAt = now + wait; if (wait) await _sleep(wait);
    try { const r = await _fetchT('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/' + path, 15000); if (r.status === 429) { await _sleep(900); continue; } if (!r.ok) return null; return await r.json(); } catch (e) { /* retry once more */ }
  }
  return null;
};
const _ta = (d) => `("${d}"[Title/Abstract])`;
const _pmUrl = (q) => `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(q)}`;
const _epmcUrl = _pmUrl;
const _pmCount = async (q) => { const j = await _pm('esearch.fcgi?db=pubmed&retmode=json&retmax=0&term=' + encodeURIComponent(q)); const c = j && j.esearchresult && j.esearchresult.count; return c == null ? null : { hitCount: Number(c) }; };
const _epmc = _pmCount;
const _ct = (qs) => _j(`https://clinicaltrials.gov/api/v2/studies?${qs}&countTotal=true&fields=NCTId,BriefTitle,OverallStatus,Phase`).catch(() => null);
const _PT = { rct: '"randomized controlled trial"[pt]', meta: '"meta-analysis"[pt]', sr: 'systematic[sb]', gl: '"practice guideline"[pt]' };
async function fdaApproval(d) {
  // Original approval is read from NDA/BLA applications searched by active ingredient. Generic (ANDA) approvals are only a fallback and are labelled as such.
  const want = String(d).toLowerCase().trim();
  const base = 'https://api.fda.gov/drug/drugsfda.json?search=products.active_ingredients.name:';
  const earliest = async (pre) => {
    for (const nm of [`%22${encodeURIComponent(d)}%22`, `${encodeURIComponent(d)}*`]) {
      let rows = [];
      try { const j = await _j(`${base}${nm}+AND+application_number:${pre}*&limit=100`); rows = j.results || []; } catch (e) { rows = []; }
      const single = rows.filter((r) => { const prods = r.products || []; return prods.length && prods.every((p) => (p.active_ingredients || []).length === 1 && String((p.active_ingredients[0] || {}).name || '').toLowerCase().includes(want)); });
      const firsts = [];
      for (const r of single) for (const sub of r.submissions || []) if (sub.submission_status === 'AP' && sub.submission_type === 'ORIG' && sub.submission_status_date) firsts.push({ app: r.application_number, date: sub.submission_status_date, brand: ((r.products || [])[0] || {}).brand_name || '' });
      if (firsts.length) { firsts.sort((x, y) => String(x.date).localeCompare(String(y.date))); return firsts[0]; }
    }
    return null;
  };
  for (const pre of ['NDA', 'BLA']) { const r = await earliest(pre); if (r) return Object.assign({ kind: pre }, r); }
  const g = await earliest('ANDA'); return g ? Object.assign({ kind: 'ANDA' }, g) : null;
}
async function fdaClass(d) {
  const out = {};
  for (const [k, field] of [['epc', 'openfda.pharm_class_epc'], ['moa', 'openfda.pharm_class_moa']]) {
    for (const q of [`openfda.generic_name:%22${encodeURIComponent(d)}%22`, `openfda.generic_name:${encodeURIComponent(d)}*`]) {
      try {
        const j = await _j(`https://api.fda.gov/drug/label.json?search=${q}+AND+_exists_:${field}&limit=10`);
        const dl = String(d).toLowerCase(); const single = (x) => { const g = [].concat((x.openfda && x.openfda.generic_name) || []).map((y) => String(y).toLowerCase()); const SALT = /^(hydrochloride|hcl|sodium|potassium|bromide|hydrobromide|besylate|maleate|sulfate|succinate|tartrate|mesylate|calcium|citrate|acetate|phosphate|fumarate|monohydrate|anhydrous|usp|dihydrate|magnesium)( (hydrochloride|hcl|sodium|potassium|monohydrate|anhydrous|usp|dihydrate))*$/; return g.length && g.every((y) => y.startsWith(dl) && (y.slice(dl.length).trim() === '' || SALT.test(y.slice(dl.length).trim()))); };
        const fk = field.split('.')[1]; const votes = {};
        (j.results || []).filter((x) => single(x) && x.openfda[fk] && [].concat(x.openfda[fk]).length).forEach((x) => { const v = String([].concat(x.openfda[fk])[0]); votes[v] = (votes[v] || 0) + 1; });
        const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
        if (best) { out[k] = best[0]; break; }
      } catch (e) { /* try the wildcard form */ }
    }
  }
  return out;
}
async function fdaLabel(d) {
  const want = String(d).toLowerCase().trim();
  const gen = (r) => String((r.openfda && r.openfda.generic_name && [].concat(r.openfda.generic_name)[0]) || '').toLowerCase().trim();
  const brandOf = (r) => String((r.openfda && r.openfda.brand_name && [].concat(r.openfda.brand_name)[0]) || '').toLowerCase().trim();
  const len = (r) => String((r.indications_and_usage && r.indications_and_usage[0]) || '').length;
  const pick = (arr) => {
    if (!arr || !arr.length) return null;
    const exact = arr.filter((r) => gen(r) === want); const near = arr.filter((r) => gen(r).startsWith(want));
    let pool = exact.length ? exact : (near.length ? near : arr);
    const rxOnly = pool.filter((r) => /PRESCRIPTION/i.test([].concat((r.openfda && r.openfda.product_type) || []).join(' ')) && len(r) > 40); if (rxOnly.length) pool = rxOnly;
    const branded = pool.filter((r) => brandOf(r) && brandOf(r) !== want);
    const hasCls = (r) => (r.openfda && r.openfda.pharm_class_epc && r.openfda.pharm_class_epc.length ? 1 : 0);
    const rx = (r) => (/PRESCRIPTION/i.test([].concat((r.openfda && r.openfda.product_type) || []).join(' ')) && len(r) > 40 ? 1 : 0);
    return (branded.length ? branded : pool).slice().sort((a, b) => (rx(b) - rx(a)) || (hasCls(b) - hasCls(a)) || (len(b) - len(a)))[0];
  };
  for (const f of ['openfda.generic_name', 'openfda.brand_name']) {
    try { const j = await _j(`https://api.fda.gov/drug/label.json?search=${f}:%22${encodeURIComponent(d)}%22&limit=20`); const r = pick(j.results); if (r) return r; } catch (e) { /* try next field */ }
  }
  return null;
}
const _wordIn = (hay, w) => new RegExp('(^|[^a-z0-9])' + String(w).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test(String(hay || '').toLowerCase());
const _single = (m) => !/[;,]| and | \+ /i.test(m.sub || '');
let _emaP = null;
const emaData = () => (_emaP = _emaP || fetch('data/ema.json?v=' + (window._V || Date.now())).then((r) => (r.ok ? r.json() : null)).catch(() => null));
async function emaFacts(d) {
  const j = await emaData(); if (!j) return null;
  return { updated: j.updated, meds: j.medicines.filter((x) => _wordIn(x.sub, d) || _wordIn(x.inn, d)), refs: j.referrals.filter((x) => _wordIn(x.inn, d)) };
}
async function hcFacts(d) {
  const B = 'https://health-products.canada.ca/api/drug/';
  const ai = await _j(B + 'activeingredient/?lang=en&type=json&ingredientname=' + encodeURIComponent(d), 10000);
  const codes = [...new Set((Array.isArray(ai) ? ai : []).filter((x) => _wordIn(x.ingredient_name, d)).map((x) => x.drug_code))];
  const chk = codes.slice(0, 8); const one = (x) => (Array.isArray(x) ? x[0] : x);
  const st = await Promise.all(chk.map((c) => _j(B + 'status/?lang=en&type=json&id=' + c, 10000).then(one).catch(() => null)));
  const pr = await Promise.all(chk.slice(0, 3).map((c) => _j(B + 'drugproduct/?lang=en&type=json&id=' + c, 10000).then(one).catch(() => null)));
  return { total: codes.length, checked: chk.length, marketed: st.filter((x) => x && /marketed/i.test(x.status)).length, brands: [...new Set(pr.filter(Boolean).map((x) => x.brand_name).filter(Boolean))] };
}
// Brand names are mapped to the ingredient only when RxNorm (US National Library of Medicine) recognises the exact typed name.
async function resolveName(d) {
  try {
    const r = await _j('https://rxnav.nlm.nih.gov/REST/rxcui.json?name=' + encodeURIComponent(d), 8000);
    const id = r.idGroup && r.idGroup.rxnormId && r.idGroup.rxnormId[0]; if (!id) return { d, note: '' };
    const p = await _j(`https://rxnav.nlm.nih.gov/REST/rxcui/${id}/properties.json`, 8000); const tty = p.properties && p.properties.tty;
    if (tty === 'BN') {
      const rel = await _j(`https://rxnav.nlm.nih.gov/REST/rxcui/${id}/related.json?tty=IN`, 8000);
      const ins = [...new Set(((rel.relatedGroup || {}).conceptGroup || []).flatMap((g) => g.conceptProperties || []).map((x) => String(x.name).toLowerCase()))];
      if (ins.length === 1) return { d: ins[0], note: `${d} is a brand name. It is compared here as ${ins[0]} (RxNorm, US National Library of Medicine).` };
      if (ins.length > 1) return { d, note: `${d} is a brand of a combination product (${ins.join(' + ')}). Type one generic name to compare a single drug.` };
    }
  } catch (e) { /* keep the name as typed */ }
  return { d, note: '' };
}

const _CB = 'https://www.ebi.ac.uk/chembl/api/data';
async function chemblFacts(d) {
  try {
    const q = encodeURIComponent(d); const low = String(d).toLowerCase().trim();
    let m = null;
    const a = await _j(`${_CB}/molecule.json?molecule_synonyms__molecule_synonym__iexact=${q}&limit=5`, 12000).catch(() => null);
    const ok = (x) => x && (String(x.pref_name || '').toLowerCase() === low || (x.molecule_synonyms || []).some((y) => String(y.molecule_synonym || '').toLowerCase() === low));
    m = a && (a.molecules || []).find((x) => x.max_phase != null && ok(x)) || a && (a.molecules || [])[0] || null;
    if (!m) { const b = await _j(`${_CB}/molecule/search.json?q=${q}&limit=5`, 12000).catch(() => null); m = b && (b.molecules || []).find(ok) || null; }
    if (!m) return { found: false };
    const id = m.molecule_chembl_id; const atcCode = (m.atc_classifications || [])[0] || '';
    const [mech, ind, atc] = await Promise.all([
      _j(`${_CB}/mechanism.json?molecule_chembl_id=${id}`, 12000).catch(() => null),
      _j(`${_CB}/drug_indication.json?molecule_chembl_id=${id}&limit=30`, 12000).catch(() => null),
      atcCode ? _j(`${_CB}/atc_class.json?level5=${atcCode}`, 12000).catch(() => null) : null,
    ]);
    const mm = [...new Set(((mech && mech.mechanisms) || []).map((x) => x.mechanism_of_action).filter((x) => x && !/^unknown$/i.test(x)))];
    const inds = []; ((ind && ind.drug_indications) || []).sort((x, y) => (y.max_phase_for_ind || 0) - (x.max_phase_for_ind || 0)).forEach((x) => { if (x.mesh_heading && !inds.some((z) => z.n === x.mesh_heading)) inds.push({ n: x.mesh_heading, p: Number(x.max_phase_for_ind) || 0 }); });
    const ac = atc && atc.atc && atc.atc[0];
    return { found: true, id, name: m.pref_name || d, phase: Number(m.max_phase) || 0, type: m.molecule_type || '', atcCode, atcText: ac ? [ac.level3_description, ac.level4_description].filter(Boolean).join(' / ').toLowerCase() : '', mech: mm, inds: inds.slice(0, 5), fa: m.first_approval || null };
  } catch (e) { return null; }
}
async function regFacts(d) {
  const [fda, sf, guide, fdaapp, fdacls, sfdaapp, ema, hc, cb] = await Promise.all([
    fdaLabel(d),
    sb.from('sfda_items').select('list,trade,scientific,company,strength,form').or(`scientific.ilike.%${d}%,trade.ilike.%${d}%`).limit(50).then((r) => r.data || []).catch(() => null),
    sb.from('records').select('title,pub_date,journal,url,study_type').eq('drug_key', String(d).toLowerCase().replace(/[^a-z0-9]+/g, '-')).eq('kind', 'guideline').order('pub_date', { ascending: false, nullsFirst: false }).limit(3).then((r) => r.data || []).catch(() => null),
    fdaApproval(d), fdaClass(d),
    sb.from('sfda_items').select('trade,scientific,item_date,list').eq('list', 'approved').or(`scientific.ilike.%${d}%,trade.ilike.%${d}%`).order('item_date', { ascending: true }).limit(3).then((r) => r.data || []).catch(() => null),
    emaFacts(d).catch(() => null), hcFacts(d).catch(() => null), chemblFacts(d),
  ]);
  return { d, fda, sf, guide, fdaapp, fdacls, sfdaapp, ema, hc, cb };
}
async function resFacts(d) {
  const base = _ta(d);
  const [tot, rct, meta, sr, gl, ctAll, ctRec, ctP3] = await Promise.all([
    _epmc(base), _epmc(`${base} AND ${_PT.rct}`), _epmc(`${base} AND ${_PT.meta}`), _epmc(`${base} AND ${_PT.sr}`), _epmc(`${base} AND ${_PT.gl}`),
    _ct(`query.intr=${encodeURIComponent(d)}&pageSize=1`), _ct(`query.intr=${encodeURIComponent(d)}&filter.overallStatus=RECRUITING&pageSize=1`), _ct(`query.intr=${encodeURIComponent(d)}&filter.advanced=${encodeURIComponent('AREA[Phase]PHASE3')}&pageSize=1`),
  ]);
  return { tot, rct, meta, sr, gl, ctAll, ctRec, ctP3 };
}
async function pairFacts(a, b) {
  const both = `${_ta(a)} AND ${_ta(b)}`; const typed = `${both} AND (${_PT.rct} OR ${_PT.meta} OR ${_PT.sr})`;
  const pmS = async () => {
    const j = await _pm('esearch.fcgi?db=pubmed&retmode=json&retmax=8&term=' + encodeURIComponent(typed)); if (!j || !j.esearchresult) return null;
    const ids = j.esearchresult.idlist || []; const out = { hitCount: Number(j.esearchresult.count || 0), resultList: { result: [] } };
    if (ids.length) { const x = await _pm('esummary.fcgi?db=pubmed&retmode=json&id=' + ids.join(',')); if (!x || !x.result) return null; out.resultList.result = ids.map((id) => { const r = x.result[id] || {}; return { pmid: id, title: r.title, pubYear: String(r.pubdate || '').slice(0, 4), journalTitle: r.source, pubTypeList: { pubType: r.pubtype || [] } }; }); }
    return out;
  };
  const [e, c, v] = await Promise.all([pmS().catch(() => null), _ct(`query.intr=${encodeURIComponent('"' + a + '" AND "' + b + '"')}&pageSize=8`),
    _j(`https://clinicaltrials.gov/api/v2/studies?query.intr=${encodeURIComponent(a)}&query.term=${encodeURIComponent(b)}&pageSize=12&fields=NCTId,BriefTitle,Phase,EnrollmentCount,Condition,ArmGroupInterventionName,PrimaryOutcomeMeasure,HasResults,StudyType`).catch(() => null)]);
  return { a, b, typed, e, c, v };
}
// A study counts as a verified direct comparison only when both drug names appear among its own arm interventions.
function directComparisons(p) {
  const a = String(p.a).toLowerCase().trim(), b = String(p.b).toLowerCase().trim();
  const studies = (p.v && p.v.studies) || [];
  const word = (hay, w) => new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test(hay);
  return studies.filter((st) => {
    const ps = st.protocolSection || {};
    const type = String((ps.designModule && ps.designModule.studyType) || '');
    if (type && !/interventional/i.test(type)) return false;
    const groups = ((ps.armsInterventionsModule && ps.armsInterventionsModule.armGroups) || []).map((g) => ((g.interventionNames || []).join(' ')).toLowerCase());
    if (!groups.length || groups.length > 5) return false;
    const hasA = groups.filter((g) => word(g, a) && !word(g, b));
    const hasB = groups.filter((g) => word(g, b) && !word(g, a));
    const combo = groups.filter((g) => word(g, a) && word(g, b));
    return !combo.length && hasA.length > 0 && hasB.length > 0;
  });
}
async function runCompare(m, drugs) {
  const o = $('cmpout'); let notes = []; const tok = (window._cmpTok = (window._cmpTok || 0) + 1); const stale = () => tok !== window._cmpTok;
  if (drugs.length < 2) { o.innerHTML = '<div class="card m">Type at least two different drugs.</div>'; return; }
  o.innerHTML = '<div class="card m">Looking up public sources for ' + drugs.map(esc).join(', ') + '... this takes a few seconds.</div>';
  const pairs = [];
  const render = (facts, pf, loading) => {
    if (stale()) return;
  const n = (j, k) => (j ? (j[k] ?? 0) : null); const fmt = (v) => (v === null ? (loading ? 'loading...' : 'unavailable') : Number(v).toLocaleString('en'));
  const li = (a, t) => `<a href="${esc(a)}" target="_blank" rel="noopener">${t}</a>`;
  const card = (f) => {
    const d = f.d, base = _ta(d); const lab = f.fda;
    const row = (k, v) => `<div style="display:flex;justify-content:space-between;gap:10px;border-top:1px solid #eef0f5;padding:5px 0"><span class="m">${k}</span><b style="text-align:right">${v}</b></div>`;
    const genName = lab && lab.openfda && lab.openfda.generic_name ? String([].concat(lab.openfda.generic_name)[0]) : '';
    const combo = !!genName && / and | \+ /i.test(genName) && genName.toLowerCase().trim() !== String(f.d).toLowerCase().trim();
    const ind = lab && lab.indications_and_usage ? String(lab.indications_and_usage[0]).replace(/^\s*(1\s*)?INDICATIONS?\s*(AND|&)\s*USAGE\s*/i, '').slice(0, 320) : '';
    const brands = lab && lab.openfda && lab.openfda.brand_name ? [...new Set(lab.openfda.brand_name)].slice(0, 4).join(', ') : '';
    const mfr = lab && lab.openfda && lab.openfda.manufacturer_name ? lab.openfda.manufacturer_name[0] : '';
    const sf = f.sf; const sfLine = sf === null ? 'unavailable' : sf.length ? `${sf.length} item${sf.length > 1 ? 's' : ''}: ` + [...new Set(sf.map((x) => `${x.trade || x.scientific}${x.company ? ' (' + x.company + ')' : ''}`))].slice(0, 3).map(esc).join('; ') : 'none in the lists stored here (the app only collects SFDA items for watchlist drugs and areas)';
    return `<div class="card"><h3 style="margin:0 0 6px">${esc(d)}</h3>
      <div class="m"><b>Research activity</b> (PubMed, title or abstract mentions) ${li(_epmcUrl(base), 'open')}</div>
      ${row('Publications', fmt(n(f.tot, 'hitCount')))}${row('Randomised controlled trials', fmt(n(f.rct, 'hitCount')))}${row('Meta-analyses', fmt(n(f.meta, 'hitCount')))}${row('Systematic reviews', fmt(n(f.sr, 'hitCount')))}${row('Practice guidelines (publication type)', fmt(n(f.gl, 'hitCount')))}
      <div class="m" style="margin-top:8px"><b>Registered trials</b> (ClinicalTrials.gov, drug as intervention) ${li('https://clinicaltrials.gov/search?intr=' + encodeURIComponent(d), 'open')}</div>
      ${row('Trials', fmt(n(f.ctAll, 'totalCount')))}${row('Recruiting now', fmt(n(f.ctRec, 'totalCount')))}${row('Phase 3', fmt(n(f.ctP3, 'totalCount')))}
      <div class="m" style="margin-top:8px"><b>US FDA label</b> (openFDA)</div>
      ${lab ? `${row('Label product', esc(genName || 'not stated') + (combo ? ' (combination product, not the single drug)' : ''))}${row('Brand names', esc(brands || 'not stated'))}${row('Manufacturer on this label record', esc(mfr || 'not stated'))}${row('Boxed warning on label', lab.boxed_warning ? 'yes' : 'none listed')}${ind ? `<div class="m" style="margin-top:4px">Indication (label text): ${esc(ind)}${ind.length >= 320 ? '...' : ''}</div>` : ''}<div class="m">One FDA label record for this name; brand, manufacturer and indication are read from that record. FDA label records also include repackagers, so the manufacturer is not always the originator.</div>` : '<div class="m">No FDA label found under this name.</div>'}
      <div class="m" style="margin-top:8px"><b>Saudi SFDA</b> (lists stored in this app)</div><div class="m">${sfLine}</div>
      <div class="m" style="margin-top:8px"><b>EMA</b>: not queried here. ${li('https://www.ema.europa.eu/en/search?search_api_fulltext=' + encodeURIComponent(d), 'Search EMA for ' + esc(d))}</div></div>`;
  };
  const cell = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const ymd = (x) => { const t = String(x || ''); return t.length === 8 ? t.slice(0, 4) + '-' + t.slice(4, 6) + '-' + t.slice(6, 8) : t; };
  const HEAD = /^(INDICATIONS? (AND|&) USAGE|DOSAGE AND ADMINISTRATION|CONTRAINDICATIONS|WARNINGS? AND (PRECAUTIONS|CAUTIONS)|ADVERSE REACTIONS|BOXED WARNING|WARNING)\s*[:.]?\s*/i;
  const strip = (t) => { let x = cell(t).replace(/^[\s.]+/, '').replace(/^\(?\d+(\.\d+)*\.?\)?\s*/, ''); for (let k = 0; k < 2; k++) x = x.replace(HEAD, ''); return x; };
  const cut = (t, max) => { if (t.length <= max) return t; const c = t.slice(0, max); const d = c.lastIndexOf('. '); return (d > max * 0.5 ? c.slice(0, d + 1) : c + '...'); };
  const sents = (t) => cell(t).split(/(?<=\.)\s+/);
  const tidy = (v, max) => cut(strip(v), max);
  const sec = (lab, keys, max) => { for (const k of keys) { const v = lab && lab[k]; if (v && [].concat(v).length) return tidy([].concat(v)[0], max); } return ''; };
  const pick = (lab, keys, re, max) => {
    for (const k of keys) { const v = lab && lab[k]; if (v && [].concat(v).length) {
      const list = sents(strip([].concat(v)[0])).filter((x) => x.length > 25 && !/described (below|elsewhere)|^the following|are described/i.test(x));
      const hit = list.find((x) => re.test(x)) || list[0];
      if (hit) return cut(hit, max);
    } }
    return '';
  };
  const cbLink = (f) => (f.cb && f.cb.id ? ' ' + li('https://www.ebi.ac.uk/chembl/compound_report_card/' + f.cb.id + '/', 'ChEMBL') : '');
  const cbFbF = (f) => '<span class="m">' + (f.fda ? 'Not on the FDA label record, from ChEMBL: ' : 'Fallback, no FDA label: ') + '</span>';
  const cbName = (f) => (f.cb && f.cb.found ? cbFbF(f) + 'drug record "' + esc(f.cb.name) + '" in ChEMBL (EMBL-EBI)' + (f.cb.phase >= 4 ? ', highest development phase 4 (marketed somewhere)' : f.cb.phase ? ', highest phase reached ' + f.cb.phase + ' (not marketed)' : '') + cbLink(f) : '');
  const cbAtc = (f) => (f.cb && f.cb.atcCode ? cbFbF(f) + 'WHO ATC ' + esc(f.cb.atcCode) + (f.cb.atcText ? ': ' + esc(f.cb.atcText) : '') + ' (via ChEMBL)' + cbLink(f) : '');
  const cbMech = (f) => (f.cb && f.cb.found ? (f.cb.mech && f.cb.mech.length ? cbFbF(f) + esc(f.cb.mech.slice(0, 2).join('; ')) + ' (ChEMBL)' + cbLink(f) : cbFbF(f) + 'ChEMBL records no mechanism of action for this drug' + cbLink(f)) : '');
  const cbInd = (f) => (f.cb && f.cb.inds && f.cb.inds.length ? cbFbF(f) + 'conditions recorded in ChEMBL (a database of indications and trials, not an approved label): ' + esc(f.cb.inds.map((x) => x.n + (x.p >= 4 ? ' (approved somewhere)' : ' (phase ' + x.p + ')')).join('; ')) + cbLink(f) : '');
  const cls = (f, k) => { const c = f.fdacls || {}; return c[k] || ''; };
  const AE = /(most common|commonly reported|adverse reactions? (leading|reported|resulting))/i;
  const AEBAD = /mean age|were older|baseline|randomi[sz]ed|placebo-controlled|study population|demographic/i;
  const ae = (f) => {
    const v = f.fda && f.fda.adverse_reactions; if (!v || ![].concat(v).length) return '';
    const list = sents(strip([].concat(v)[0])).filter((x) => x.length > 25 && !/described (below|elsewhere)|^the following|are described/i.test(x) && !AEBAD.test(x));
    const hit = list.find((x) => AE.test(x) && /%/.test(x) && x.length < 400);
    return hit ? cut(hit, 220) : 'see the adverse reactions section of the label (section 6)';
  };
  const glLine = (f) => (f.guide === null ? 'could not be read' : f.guide.length ? f.guide.map((g) => g.url ? li(g.url, esc(g.title || 'guideline')) : esc(g.title || 'guideline')).join('; ') : 'none stored');
  const prod = (f) => { const lab = f.fda; if (!lab) return ''; const b = lab.openfda && lab.openfda.brand_name ? [...new Set([].concat(lab.openfda.brand_name))] : []; const g = lab.openfda && lab.openfda.generic_name ? [].concat(lab.openfda.generic_name)[0] : ''; return (b.length ? b.slice(0, 2).join(', ') : (g || 'name not stated')) + (b.length ? ' (' + (g || '') + ')' : ''); };
  const emaLine = (f) => 'not verified here ' + li('https://www.ema.europa.eu/en/medicines?search_api_fulltext=' + encodeURIComponent(f.d), 'search EMA');
  const sfdaLine = (f) => { const sf = f.sfdaapp; return sf === null ? 'could not be read' : (sf && sf.length ? 'on the SFDA approved list' + (sf[0].item_date ? ', item dated ' + esc(sf[0].item_date) : ', date not stated') + ' (' + esc([...new Set(sf.map((x) => x.trade || x.scientific))].slice(0, 2).join(', ')) + ') ' + li('https://sfda.gov.sa/en/new-sfda-drug-approvals', 'SFDA list') : 'no SFDA approved-list item stored in this app for this name'); };
  const emaNone = 'none found: no centrally authorised medicine with this substance in the EMA list. It may be authorised nationally in EU member states; the EMA list covers central approvals only.';
  const emaFirst = (f) => { const e = f.ema; if (!e) return 'could not be read'; const s1 = e.meds.filter(_single).filter((x) => x.d).sort((x, y) => x.d.localeCompare(y.d))[0]; return s1 ? 'first centrally authorised ' + esc(s1.d) + ' (' + esc(s1.n) + ') ' + (s1.u ? li(s1.u, 'EMA page') : '') : emaNone; };
  const emaMeds = (f) => { const e = f.ema; if (!e) return 'could not be read'; const sg = e.meds.filter(_single); const combo = e.meds.length - sg.length; if (!sg.length && !combo) return emaNone; const au = sg.filter((x) => /^authorised$/i.test(x.s)); const other = sg.filter((x) => !/^authorised$/i.test(x.s)); const nm = (a) => a.slice(0, 4).map((x) => (x.u ? li(x.u, esc(x.n)) : esc(x.n))).join(', '); return (au.length ? 'authorised: ' + nm(au) : 'none currently authorised as a single-ingredient product') + (other.length ? '; other status: ' + nm(other) + ' (' + esc([...new Set(other.map((x) => x.s))].join(', ')) + ')' : '') + (combo ? '; plus ' + combo + ' combination product' + (combo > 1 ? 's' : '') : '') + ' <span class="m">(EMA list of ' + esc(e.updated) + ')</span>'; };
  const emaRefs = (f) => { const e = f.ema; if (!e) return 'could not be read'; return e.refs.length ? e.refs.slice(0, 3).map((r) => (r.u ? li(r.u, esc(r.n)) : esc(r.n)) + ' <span class="m">(' + esc(r.t) + (r.st ? ', ' + esc(r.st) : '') + (r.ec ? ', EC decision ' + esc(r.ec) : '') + ')</span>').join('<br>') : 'none found: no EMA referral lists this substance'; };
  const hcLine = (f) => { const h = f.hc; if (!h) return 'could not be read'; return h.total ? h.total + ' product' + (h.total > 1 ? 's' : '') + ' listed; ' + h.marketed + ' of the first ' + h.checked + ' checked currently marketed' + (h.brands.length ? ' (e.g. ' + esc(h.brands.join(', ')) + ')' : '') + ' ' + li('https://health-products.canada.ca/dpd-bdpp/', 'search the database') : 'none found: no product in the Health Canada database lists this ingredient'; };
  const glance = () => {
    const cellFda = (f) => (f.fdaapp ? (f.fdaapp.kind === 'ANDA' ? 'Approved (generics only in the data). Earliest generic ' : 'Approved. First approval ') + esc(ymd(f.fdaapp.date)) : f.fda ? 'Label found. Approval date not found' : 'No FDA record found');
    const cellEma = (f) => { const e = f.ema; if (!e) return 'Could not be read'; const sg = e.meds.filter(_single); const au = sg.filter((x) => /^authorised$/i.test(x.s)); return (au.length ? 'Authorised centrally (' + esc(au.slice(0, 2).map((x) => x.n).join(', ')) + ')' : sg.length ? 'Listed, not currently authorised' : 'Not centrally authorised (may be national)') + (e.refs.length ? '. EMA referral: ' + esc(e.refs[0].t) + (e.refs[0].st ? ' (' + esc(e.refs[0].st) + ')' : '') : ''); };
    const cellHc = (f) => (!f.hc ? 'Could not be read' : f.hc.total ? f.hc.total + ' product' + (f.hc.total > 1 ? 's' : '') + ', ' + f.hc.marketed + ' marketed of ' + f.hc.checked + ' checked' : 'No product found');
    const cellSf = (f) => (f.sfdaapp === null ? 'Could not be read' : f.sfdaapp && f.sfdaapp.length ? 'On the SFDA approved list' : 'Not in the lists stored here');
    const ln = (k, v) => `<div style="display:flex;gap:8px;border-top:1px solid #eef0f5;padding:5px 0"><span class="m" style="min-width:86px;flex:0 0 auto">${k}</span><span style="flex:1">${v}</span></div>`;
    return `<div class="m" style="margin-bottom:6px">Where each drug stands with each regulator, from the sources named below. "Not found" means the source has no record under this name, which is a finding in itself: it does not mean the drug is unsafe or unapproved everywhere. The SFDA line reads only the lists stored in this app.</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px;align-items:start">${facts.map((f) => `<div class="card"><h3 style="margin:0 0 4px">${esc(f.d)}</h3>${ln('US FDA', cellFda(f))}${ln('EMA (EU)', cellEma(f))}${ln('Health Canada', cellHc(f))}${ln('Saudi SFDA', cellSf(f))}${ln('ChEMBL', f.cb && f.cb.found ? esc(f.cb.name) + (f.cb.atcCode ? ', ATC ' + esc(f.cb.atcCode) : '') + (f.cb.phase >= 4 ? ', reached phase 4' : f.cb.phase ? ', phase ' + f.cb.phase : '') : 'No record under this name')}</div>`).join('')}</div>`;
  };
  const unknown = facts.filter((f) => !loading && !f.fda && f.ema && !f.ema.meds.length && !f.ema.refs.length && f.hc && !f.hc.total && !(f.cb && f.cb.found) && f.tot && f.tot.hitCount === 0).map((f) => esc(f.d));
  const noteHtml = notes.map((x) => `<div class="card m" style="background:#eef6ff">${esc(x)}</div>`).join('') + (unknown.length ? `<div class="card m" style="background:#fff4f4"><b>No source recognised ${unknown.join(', ')}.</b> Check the spelling, or try the generic (international non-proprietary) name.</div>` : '');
  const rows = [
    ['Label record read', true, (f) => (prod(f) ? esc(prod(f)) : cbName(f))],
    ['Class', true, (f) => (cls(f, 'epc') ? esc(cls(f, 'epc')) : cbAtc(f))],
    ['Mechanism', true, (f) => (cls(f, 'moa') ? esc(cls(f, 'moa')) : cbMech(f))],
    ['Approved indication', true, (f) => (sec(f.fda, ['indications_and_usage'], 260) ? esc(sec(f.fda, ['indications_and_usage'], 260)) : cbInd(f))],
    ['Dose and route', (f) => cell(pick(f.fda, ['dosage_and_administration'], /\d+\s*(mg|mcg|g|units|ml)\b/i, 220)).replace(/^\(\s*\d+(\.\d+)?\s*\)\s*/, '').replace(/^[•\-]\s*/, '')],
    ['Key contraindications', (f) => sec(f.fda, ['contraindications'], 220)],
    ['Key warnings', (f) => (f.fda && f.fda.boxed_warning ? 'Boxed warning: ' + tidy([].concat(f.fda.boxed_warning)[0], 200) : pick(f.fda, ['warnings_and_cautions', 'warnings'], /:/, 220))],
    ['Common adverse effects', (f) => ae(f)],
    ['Approved when (FDA)', true, (f) => (f.fdaapp ? (f.fdaapp.kind === 'ANDA' ? 'earliest generic (ANDA) approval in Drugs@FDA: ' + ymd(f.fdaapp.date) + ', no original NDA or BLA found, so this is not the first approval (' : 'first approved ' + ymd(f.fdaapp.date) + (f.fdaapp.brand ? ', ' + esc(f.fdaapp.brand) : '') + ' (') + f.fdaapp.app + ') ' + li('https://www.accessdata.fda.gov/scripts/cder/daf/index.cfm?event=overview.process&ApplNo=' + encodeURIComponent(String(f.fdaapp.app).replace(/[^0-9]/g, '')), 'open') : 'none found in Drugs@FDA for this name')],
    ['Other drug databases', true, (f) => (f.cb && f.cb.found ? 'ChEMBL: ' + esc(f.cb.name) + (f.cb.atcCode ? ', ATC ' + esc(f.cb.atcCode) : '') + (f.cb.phase >= 4 ? ', phase 4' : f.cb.phase ? ', phase ' + f.cb.phase : '') + cbLink(f) : 'ChEMBL: no record under this name')],
    ['Approved when (EMA)', true, (f) => emaFirst(f)],
    ['Approved when (Saudi SFDA)', true, (f) => sfdaLine(f)],
    ['EMA: centrally authorised medicines', true, (f) => emaMeds(f)],
    ['EMA: referrals (safety and benefit-risk reviews)', true, (f) => emaRefs(f)],
    ['Health Canada (Drug Product Database)', true, (f) => hcLine(f)],
    ['Position in guidelines (stored here)', true, (f) => glLine(f)]
  ];
  const PLACE = /^(none stored|none found.*|no registration stored.*|not verified here.*|could not be read|not stated.*)$/i;
  const side = rows.map(([label, flag, get]) => {
    const isHtml = flag === true; const fn = isHtml ? get : flag;
    const vals = facts.map((f) => (isHtml ? String(fn(f) || '') : esc(cell(fn(f)))));
    const norm = vals.map((v) => String(v).toLowerCase().replace(/<[^>]*>/g, '').replace(/[^a-z0-9]+/g, ' ').trim());
    const real = norm.filter((v) => v && !PLACE.test(v));
    const differs = real.length > 1 && new Set(real).size > 1;
    return `<div style="border-top:1px solid #eef0f5;padding:8px 0">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:2px"><b>${esc(label)}</b>${differs ? '<span style="font-size:11px;background:#e8f0ff;color:#1d4ed8;border-radius:9px;padding:1px 7px">differs</span>' : (real.length > 1 ? '<span style="font-size:11px;background:#f1f3f7;color:#555;border-radius:9px;padding:1px 7px">same</span>' : '')}</div>
      ${facts.map((f, i) => `<div style="display:flex;gap:8px"><span class="m" style="min-width:104px;flex:0 0 auto">${esc(f.d)}</span><span style="flex:1">${vals[i] ? (PLACE.test(norm[i]) ? '<span class="m">' + (isHtml ? vals[i] : esc(vals[i])) + '</span>' : vals[i]) : '<span class="m">' + (f.fda ? 'not stated on the label record found' : 'no FDA label, so the dose, contraindication, warning and side-effect text is not available from any source here (the drug is not US-approved, or is sold under another name). The rows above use EMA, Health Canada and ChEMBL instead.') + '</span>'}</span></div>`).join('')}
    </div>`;
  }).join('');
  const h2h = pf.map((p) => {
    if (loading) return `<div class="card"><h3 style="margin:0 0 6px">${esc(p.a)} and ${esc(p.b)}</h3><div class="m">Loading...</div></div>`;
    const eh = p.e ? p.e.resultList?.result || [] : null; const ec = p.e ? p.e.hitCount : null; const cs = p.c ? p.c.studies || [] : null; const cc = p.c ? p.c.totalCount : null;
    const eL = eh && eh.length ? '<ul style="margin:6px 0 6px 18px;padding:0">' + eh.map((r) => `<li>${li(r.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + r.pmid + '/' : 'https://pubmed.ncbi.nlm.nih.gov/?term=' + encodeURIComponent(r.title), esc((() => { const t = document.createElement('textarea'); t.innerHTML = String(r.title || 'untitled'); return t.value.replace(/<[^>]+>/g, ''); })()))} <span class="m">(${esc(r.pubYear || '')}${r.journalTitle ? ', ' + esc(r.journalTitle) : ''}${r.pubTypeList && r.pubTypeList.pubType ? ', ' + esc([].concat(r.pubTypeList.pubType).filter((x) => /Randomized|Meta|Systematic/.test(x)).join('/')) : ''})</span></li>`).join('') + '</ul>' : '<div class="m">None found.</div>';
    const cL = cs && cs.length ? '<ul style="margin:6px 0 6px 18px;padding:0">' + cs.map((s) => { const p0 = s.protocolSection; const id = p0.identificationModule; return `<li>${li('https://clinicaltrials.gov/study/' + id.nctId, esc(id.briefTitle || id.nctId))} <span class="m">(${esc(id.nctId)}, ${esc(p0.statusModule?.overallStatus || '')})</span></li>`; }).join('') + '</ul>' : '<div class="m">None found.</div>';
    return `<div class="card"><h3 style="margin:0 0 6px">${esc(p.a)} and ${esc(p.b)}</h3>
      <div class="m">Studies that mention both drugs. <b>Not checked as direct comparisons</b>, so do not present these as head-to-head evidence.</div>
      <div><b>${fmt(ec)}</b> randomised trials, meta-analyses or systematic reviews mention both drugs in title or abstract (PubMed) ${li(_epmcUrl(p.typed), 'open all')}</div>${eL}
      <div><b>${fmt(cc)}</b> registered trials list both drugs as interventions (ClinicalTrials.gov)</div>${cL}</div>`;
  }).join('');
  const direct = pf.map((p) => {
    if (loading) return `<div class="card"><h3 style="margin:0 0 6px">${esc(p.a)} and ${esc(p.b)}</h3><div class="m">Loading...</div></div>`;
    const hits = directComparisons(p);
    const body = hits.length ? hits.map((st) => {
      const ps = st.protocolSection || {}; const id = ps.identificationModule || {}; const dm = ps.designModule || {};
      const phase = (dm.phases || []).map((x) => String(x).replace(/^PHASE/i, 'Phase ')).join(', ') || 'phase not stated';
      const enr = dm.enrollmentInfo && dm.enrollmentInfo.count ? 'N=' + Number(dm.enrollmentInfo.count).toLocaleString('en') : 'size not stated';
      const cond = (ps.conditionsModule && ps.conditionsModule.conditions || []).slice(0, 3).join(', ');
      const po = ((ps.outcomesModule && ps.outcomesModule.primaryOutcomes) || [])[0];
      const arms = [...new Set(((ps.armsInterventionsModule && ps.armsInterventionsModule.armGroups) || []).map((g) => ((g.interventionNames || []).join(' '))).filter(Boolean))].join(' | ');
      return `<li style="margin-bottom:8px">${li('https://clinicaltrials.gov/study/' + id.nctId, esc(id.briefTitle || id.nctId))} <span class="m">(${esc(id.nctId)})</span>
        <div class="m">Design: ${esc(phase)}, ${esc(String((dm.studyType || 'interventional')).toLowerCase())}, ${esc(enr)}${cond ? ', ' + esc(cond) : ''}</div>
        <div class="m">Arms as registered: ${esc(arms)}</div>
        <div class="m">Primary endpoint: ${po && po.measure ? esc(String(po.measure).replace(/\s+/g, ' ').slice(0, 240)) : 'not stated in the registry record'}</div>
        <div class="m">Result: ${st.hasResults ? li('https://clinicaltrials.gov/study/' + id.nctId + '?tab=results', 'results posted on ClinicalTrials.gov') + ' - the values are not summarised here, open the results table.' : 'no results posted on ClinicalTrials.gov; no result claim is made here.'}</div>
      </li>`;
    }).join('') : '<div class="m">None verified. No registered trial was found with both drugs listed as its own study arms.</div>';
    return `<div class="card"><h3 style="margin:0 0 6px">${esc(p.a)} and ${esc(p.b)}</h3>
      <div class="m">Counted as a direct comparison only when both drugs appear among the trial's own arm interventions in the registry record.</div><ul style="margin:8px 0 0 18px;padding:0">${body}</ul></div>`;
  }).join('');
  o.innerHTML = `${noteHtml}<div class="card m" style="background:#fff8e6"><b>Read this first.</b> Rows marked <b>differs</b> are places where the drugs are not the same on the cited source. A difference is not a ranking, and nothing here says one drug is better than another. Study counts further down are research activity, not quality of evidence.</div>
    <h3 style="margin:14px 0 6px">Regulators at a glance</h3>
    ${glance()}
    <h3 style="margin:14px 0 6px">Side by side</h3>
    <p class="m">Every row is read from a named source: the FDA label record for each drug (openFDA, api.fda.gov), Drugs@FDA approval data, the EMA medicines and referral lists (a daily copy of EMA's public files), the Health Canada Drug Product Database, the SFDA lists stored in this app, and the guidelines stored in this app. Label text is cut short where marked; open the label for the full wording. Where a source is missing the row says so instead of guessing.</p>
    <div class="card">${side}
      <div class="m" style="margin-top:6px">Label records: ${facts.map((f) => (f.fda ? esc(f.d) + ' ' + li('https://api.fda.gov/drug/label.json?search=' + encodeURIComponent('set_id:"' + String(f.fda.set_id || f.fda.id || '') + '"'), 'open') : esc(f.d) + ' none found')).join(' · ')}. Class and mechanism are the openFDA pharm_class values recorded for this drug.</div>
    </div>
    <h3 style="margin:16px 0 6px">Research activity</h3>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;align-items:start">${facts.map(card).join('')}</div>
    <h3 style="margin:16px 0 6px">Head-to-head trials (verified direct comparisons)</h3>
    <p class="m">A trial appears here only when the registry record lists each drug in its own separate arm (no combination arm, no umbrella trial with more than five arms). That makes it a candidate head-to-head: open the record or the publication to confirm the comparison was pre-specified and to read the result. Design, population and primary endpoint are read from the registry record, and results are not interpreted here.</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;align-items:start">${direct}</div>
    <h3 style="margin:16px 0 6px">Off-label use</h3>
    <div class="card"><div class="m" style="background:#fff4f4;border:1px solid #f3c9c9;border-radius:8px;padding:8px;margin-bottom:8px"><b>Off-label, not approved, for medical information only.</b> Off-label means a use the approved product label does not cover. It is not a recommendation, and this app shows it only when it can cite the guideline or published study that states it.</div>
      ${facts.map((f) => `<div style="margin:4px 0"><b>${esc(f.d)}</b>: <span class="m">none verified in this app. No stored guideline or study record states an off-label use for this drug, and this app does not infer one from a study title. Check the current label and local guidance before any off-label use.</span></div>`).join('')}
    </div>
    <h3 style="margin:16px 0 6px">Studies that mention both drugs (not head-to-head)</h3>
    <p class="m">Kept for completeness and clearly labelled: these mention both drugs but were not checked as direct comparisons. Do not quote them as head-to-head evidence.</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;align-items:start">${h2h}</div>
    <p class="m">Sources: PubMed (NCBI), ClinicalTrials.gov API v2, openFDA drug label API (api.fda.gov), Drugs@FDA approval data (api.fda.gov/drug/drugsfda), EMA medicines and referrals lists (ema.europa.eu), Health Canada Drug Product Database, RxNorm (name check), SFDA lists collected by this app. Looked up ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.</p>`;
  };
  try {
    const rs = await Promise.all(drugs.map(resolveName));
    notes = rs.filter((x) => x.note).map((x) => x.note);
    drugs = rs.map((x) => x.d).filter((x, i, a) => a.indexOf(x) === i);
    if (drugs.length < 2) { o.innerHTML = '<div class="card m">Those names are the same drug. Type at least two different drugs.</div>'; return; }
    for (let i = 0; i < drugs.length; i++) for (let j = i + 1; j < drugs.length; j++) pairs.push([drugs[i], drugs[j]]);
    if (stale()) return;
    const reg = await Promise.all(drugs.map(regFacts));
    render(reg, pairs.map((p) => ({ a: p[0], b: p[1], e: null, c: null, v: null })), true);
    const [res, pf] = await Promise.all([Promise.all(drugs.map(resFacts)), Promise.all(pairs.map((p) => pairFacts(p[0], p[1])))]);
    render(reg.map((f, i) => Object.assign({}, f, res[i])), pf, false);
  } catch (e) {
    if (stale()) return;
    o.insertAdjacentHTML('afterbegin', '<div class="card m" style="background:#fff4f4"><b>Part of the comparison could not be finished</b> (' + esc(String((e && e.message) || e)) + '). <button id="cmpretry">Try again</button></div>');
    const b = $('cmpretry'); if (b) b.onclick = () => runCompare(m, drugs);
  }
}
const ago = (d) => (d ? new Date(d).toISOString().slice(0, 10) : 'never');


function glanceData(d, list) {
  const dt = (r) => String(r.pub_date || '').slice(0, 10); const byDate = (x, y) => dt(y).localeCompare(dt(x));
  const own = list.filter((r) => r.kind !== 'news'); const drugOnly = (r) => r.rel !== 'area';
  const st = own.filter((r) => r.kind === 'study'); const rct = st.filter((r) => r.grp === 'rct'); const meta = st.filter((r) => r.grp === 'meta');
  const isFormal = (r) => r.kind === 'guideline' && r.study_type !== 'Guideline-related publication';
  const gl = own.filter((r) => r.kind === 'guideline'); const glF = gl.filter(isFormal), glR = gl.filter((r) => !isFormal(r));
  const tr = own.filter((r) => r.kind === 'trial'); const rec = tr.filter((r) => /^recruiting|not_yet/i.test(r.status || ''));
  const reg = own.filter((r) => r.kind === 'regulatory');
  return { counts: [`${st.length} published studies (${rct.length} randomised trials, ${meta.length} meta-analyses or systematic reviews)`, `${glF.length} guidelines (Europe PMC publication type guideline or practice guideline) and ${glR.length} guideline-related publications (title or text mentions guidelines; not classified as guidelines)`, `${tr.length} registered trials (${rec.length} recruiting or not yet recruiting)`, `${reg.length} regulatory items`],
    sections: [['Newest guidelines (Europe PMC publication type)', glF.slice().sort(byDate).slice(0, 3)], ['Regulatory and safety (newest)', reg.slice().sort(byDate).slice(0, 4)], ['Most cited randomised trials and meta-analyses (citations: OpenAlex)', rct.concat(meta).filter((r) => r.cited_by != null).sort((x, y) => y.cited_by - x.cited_by).slice(0, 3)], ['Newest published studies', st.slice().sort(byDate).slice(0, 3)], ['Recruiting trials (most recently updated)', rec.slice().sort(byDate).slice(0, 3)]] };
}
function glance(d, list) {
  const g = glanceData(d, list); const line = (r) => `${r.title} (${esc(String(r.pub_date || 'date n/a').slice(0, 10))}${r.journal ? ', ' + esc(r.journal) : ''}${r.cited_by != null ? ', cited by ' + r.cited_by : ''})`;
  const box = document.createElement('div'); box.className = 'card'; box.id = 'glbox';
  box.innerHTML = `<div class="row" style="justify-content:space-between"><b>Evidence at a glance: ${esc(d.label)}</b><span><button id="glcopy">Copy summary</button> <button id="glx">Close</button></span></div><ul>${g.counts.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` + g.sections.filter(([, r]) => r.length).map(([t, rs]) => `<p><b>${esc(t)}</b></p><ul>${rs.map((r) => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a> <span class="m">(${esc(String(r.pub_date || 'date n/a').slice(0, 10))}${r.journal ? ', ' + esc(r.journal) : ''}${r.cited_by != null ? ', cited by ' + r.cited_by : ''})</span></li>`).join('')}</ul>`).join('') + `<p class="disc">Built only from the records stored in this app, with links to each source. Counts are of stored records (weak matches excluded), not of everything published. No abstract is interpreted or summarised here. Generated ${new Date().toISOString().slice(0, 10)}.</p>`;
  document.getElementById('glbox')?.remove(); const m = $('main') || document.querySelector('main') || document.getElementById('jobbox').parentNode; document.getElementById('jobbox').before(box);
  $('glx').onclick = () => box.remove();
  $('glcopy').onclick = async () => { const t = `Evidence at a glance: ${d.label}\n` + g.counts.map((c) => '- ' + c).join('\n') + '\n' + g.sections.filter(([, r]) => r.length).map(([h, rs]) => `\n${h}\n` + rs.map((r) => `- ${r.title} (${String(r.pub_date || 'date n/a').slice(0, 10)}${r.journal ? ', ' + r.journal : ''}${r.cited_by != null ? ', cited by ' + r.cited_by : ''}) ${r.url}`).join('\n')).join('\n') + `\n\nBuilt only from records stored in Othman Evidence Radar; counts are of stored records, not of all publications. Generated ${new Date().toISOString().slice(0, 10)}.`; try { await navigator.clipboard.writeText(t); $('glcopy').textContent = 'Copied'; } catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); $('glcopy').textContent = 'Copied'; } };
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const AREA = { silodosin: ['benign prostatic', 'bph', 'lower urinary tract', 'luts', 'alpha-blocker', 'alpha blocker', 'tamsulosin', 'alfuzosin', 'doxazosin', 'terazosin', 'dutasteride', 'finasteride', 'tadalafil'], diacerein: ['osteoarthritis', 'osteoarthrosis', 'glucosamine', 'chondroitin'], tiotropium: ['copd', 'chronic obstructive', 'glycopyrron', 'umeclidin', 'aclidinium', 'olodaterol', 'indacaterol', 'vilanterol', 'formoterol', 'salmeterol', 'long-acting muscarinic'] };
async function watchTerms() { const { data } = await sb.from('watchlist').select('drug_key,label,query'); return (data || []).map((w) => ({ key: w.drug_key, label: w.label, names: w.query.split(/\s+OR\s+/i).map((x) => x.replace(/["()]/g, '').trim().toLowerCase()).filter((x) => x.length > 2), area: AREA[w.drug_key] || [] })); }
const hasW = (hay, terms) => terms.some((t) => new RegExp('(^|[^a-z0-9])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test(hay));
const relTo = (text, W) => { const h = (text || '').toLowerCase(); const out = []; for (const w of W) { if (hasW(h, w.names)) out.push({ w, how: 'drug' }); else if (w.area.some((t) => h.includes(t))) out.push({ w, how: 'area' }); } return out; };
async function newsView(m) {
  m.innerHTML = '<div class="top"><h2>News</h2></div><p class="m">Loading news…</p>';
  const { data: wl } = await sb.from('watchlist').select('drug_key,label'); const lab = Object.fromEntries((wl || []).map((x) => [x.drug_key, x.label]));
  const { data } = await sb.from('records').select('id,drug_key,title,pub_date,journal,url,abstract,rel').eq('kind', 'news').neq('rel', 'weak').order('pub_date', { ascending: false, nullsFirst: false }).limit(600);
  const F = window._nf || 'all'; const all = data || []; const rows = all.filter((r) => F === 'all' || r.drug_key === F);
  m.innerHTML = `<div class="top"><h2>News</h2></div><p class="m">News about your watchlist drugs and their therapy areas only. News is not evidence: it comes from public feeds (Google News search per drug and therapy-area term, MHRA, MedPage Today, Pharmaceutical Technology, BioPharma Dive, News-Medical), is checked once a day, and may miss items. Always open the source.</p>
<div class="row"><button data-nf="all" ${F === 'all' ? 'class="p"' : ''}>All (${all.length})</button>${Object.entries(lab).map(([k, l]) => `<button data-nf="${esc(k)}" ${F === k ? 'class="p"' : ''}>${esc(l)} (${all.filter((r) => r.drug_key === k).length})</button>`).join('')}</div>` +
    (rows.length ? rows.slice(0, 150).map((r) => `<div class="card"><div><span class="tag">NEWS, NOT EVIDENCE</span><span class="tag" style="background:#eef6ff;color:#1b5e9e">${r.rel === 'area' ? 'THERAPY AREA' : 'DRUG'}: ${esc(lab[r.drug_key] || r.drug_key)}</span></div><div class="title">${esc(r.title)}</div><div class="m">${esc(r.journal || '')} · ${esc(r.pub_date || 'date not stated')}</div>${r.abstract && r.abstract.length > 20 && !/&nbsp;|^<a /.test(r.abstract) && !r.abstract.toLowerCase().startsWith(r.title.toLowerCase().slice(0, 25)) ? `<p class="m">${esc(r.abstract.slice(0, 220))}</p>` : ''}<div class="row"><a class="btn p" href="${esc(r.url)}" target="_blank" rel="noopener">Open source</a></div></div>`).join('') : '<div class="card m">No news found for your watchlist yet. The daily check looks for new items.</div>');
  m.querySelectorAll('[data-nf]').forEach((b) => (b.onclick = () => { window._nf = b.dataset.nf; render(); }));
}
async function saView(m) {
  const tab = window._sat || 'approved'; const q = (window._saq || '').toLowerCase();
  const { data } = await sb.from('sfda_items').select('*').order('item_date', { ascending: false, nullsFirst: false }).order('first_seen', { ascending: false }).limit(1500);
  const W = await watchTerms(); const showAll = !!window._saAll; const all0 = data || []; const all = showAll ? all0 : all0.filter((x) => relTo([x.trade, x.scientific, x.company].join(' '), W).length); const by = (l) => all.filter((x) => x.list === l);
  const tabs = [['approved', 'Latest registered'], ['under_registration', 'Under registration (applied)'], ['withdrawal', 'Withdrawals (recalls)'], ['news', 'Saudi news'], ['expected', 'Expected to apply']];
  const hit = (x) => !q || [x.trade, x.scientific, x.company, x.form, x.reg_no].join(' ').toLowerCase().includes(q);
  let body = '';
  if (tab === 'expected') body = '<div class="card"><b>Not public.</b><p class="m">SFDA does not publish which companies plan to apply, or when. What is public: drugs already registered, drugs under registration (applied), and SFDA news. This tab follows the first two and tags each new entry the day the radar first sees it. For the pipeline of expected products, the usual route is regulatory intelligence from the originator companies or the SFDA pre-submission meetings.</p></div>';
  else if (tab === 'news') body = by('news').slice(0, 60).map((x) => `<div class="card"><div class="title">${esc(x.trade)}</div><div class="m">First seen ${ago(x.first_seen)}</div><div class="row"><a class="btn p" href="${esc(x.details_url)}" target="_blank" rel="noopener">Open on SFDA</a><button data-sh="${esc(x.details_url)}|${esc(x.trade)}">Share</button></div></div>`).join('') || '<div class="card m">No SFDA news matches your watchlist drugs or therapy areas.</div>';
  else if (tab === 'withdrawal') { const rows = by('withdrawal').filter(hit).slice(0, 200); body = (rows.length ? `<div class="card" style="overflow:auto"><table class="tb"><tr><th>Trade name</th><th>Scientific name</th><th>Registration no.</th><th>Recall level</th><th>Notice date</th><th>First seen</th><th>Matches your watchlist</th></tr>${rows.map((x) => `<tr><td>${esc(x.trade)}</td><td>${esc(x.scientific || 'not stated')}</td><td>${esc(x.reg_no || 'not stated')}</td><td>${esc((x.request_type || '').split('\u00b7').pop().trim() || 'not stated')}</td><td>${esc(x.item_date || 'not stated')}</td><td>${ago(x.first_seen)}</td><td>${relTo([x.trade, x.scientific].join(' '), W).map((h) => esc(h.w.label) + (h.how === 'area' ? ' (therapy area)' : ' (drug)')).join(', ') || 'not matched'}</td></tr>`).join('')}</table></div>` : '<div class="card m">No SFDA withdrawal notices stored yet. The daily check reads the SFDA withdrawal database once a day; only notices matching your watchlist drugs and therapy areas create alerts.</div>'); }
  else { const rows = by('withdrawal').filter(hit).slice(0, 200); body = (rows.length ? `<div class="card" style="overflow:auto"><table class="tb"><tr><th>Trade name</th><th>Scientific name</th><th>Strength</th><th>Form</th>${tab === 'approved' ? '<th>Approval date</th><th>Company</th>' : '<th>Company</th>'}<th>First seen</th><th>Matches your watchlist</th></tr>${rows.map((x) => `<tr><td>${esc(x.trade)}</td><td>${esc(x.scientific)}</td><td>${esc(x.strength)}</td><td>${esc(x.form)}</td>${tab === 'approved' ? `<td>${esc(x.item_date)}</td><td>${x.company ? esc(x.company) : '<span class="m">Not listed by SFDA</span>'}</td>` : `<td>${esc(x.company)}</td>`}<td>${ago(x.first_seen)}</td><td>${relTo([x.trade, x.scientific].join(' '), W).map((h) => esc(h.w.label) + (h.how === 'area' ? ' (therapy area)' : ' (drug)')).join(', ') || 'not matched'}</td></tr>`).join('')}</table></div>` : '<div class="card m">No SFDA entries match your watchlist drugs or therapy areas. Use "Show everything SFDA lists" to see all.</div>'); }
  m.innerHTML = `<div class="top"><h2>Saudi Arabia / SFDA</h2><a class="btn" href="https://sfda.gov.sa/en/drugs-list" target="_blank" rel="noopener">Full SFDA drug list (with prices)</a></div><p class="m">Showing only SFDA items that match your watchlist drugs and their therapy areas (${showAll ? 'all ' + all0.length + ' stored items shown' : all.length + ' of ' + all0.length + ' stored items match'}).</p><div class="row">${tabs.map(([k, l]) => `<button data-t="${k}" ${tab === k ? 'class="p"' : ''}>${l}</button>`).join('')}<button id="saall">${showAll ? 'Show only my watchlist' : 'Show everything SFDA lists'}</button></div>${tab === 'approved' || tab === 'under_registration' ? `<input id="saq" placeholder="Filter by drug, company or form" value="${esc(window._saq || '')}">` : ''}${body}<p class="disc">Source: public SFDA pages (Drug Approvals, Under Studying List, News). Drugs on your watchlist that appear here also create alerts.</p>`;
  m.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => { window._sat = b.dataset.t; render(); })); $('saall').onclick = () => { window._saAll = !window._saAll; render(); };
  const f = $('saq'); if (f) f.oninput = () => { window._saq = f.value; clearTimeout(window._sat2); window._sat2 = setTimeout(() => { render().then(() => { const g = $('saq'); g.focus(); g.setSelectionRange(g.value.length, g.value.length); }); }, 300); };
  m.querySelectorAll('[data-sh]').forEach((b) => (b.onclick = async () => { const [u, t] = b.dataset.sh.split('|'); b.textContent = await shareItem({ url: u, title: t }); }));
}
async function sourcesView(m) {
  const { data } = await sb.from('watched_pages').select('*').order('region').order('name'); const W = await watchTerms(); const rows0 = data || []; const showAll = !!window._rwAll; const hitsOf = (r) => relTo((r.name || '') + ' ' + (r.last_text || ''), W); const rows = showAll ? rows0 : rows0.filter((r) => hitsOf(r).length);
  const lab = { sa: 'Saudi Arabia', eu: 'Europe', eg: 'Egypt', guideline: 'Guideline bodies', us: 'United States' };
  const col = { ok: '#157a3c', blocked: '#b3261e', error: '#9a6200', 'robots-disallowed': '#9a6200' };
  m.innerHTML = `<div class="top"><h2>Regulator and guideline watch</h2></div><p class="m">The radar checks these pages once a day and alerts you when their content changes. It respects each site's robots.txt. Only pages whose text mentions your watchlist drugs or therapy areas are shown (${rows.length} of ${rows0.length} watched pages).</p><div class="row" style="margin-bottom:10px"><button id="rwall">${showAll ? 'Show only my watchlist' : 'Show all watched pages'}</button></div>` + (rows.length ? rows.map((r) => `<div class="card"><div><span class="tag" style="background:#eef1f8;color:${col[r.status] || '#555'}">${esc(r.status || 'new')}</span><b>${esc(r.name)}</b> <span class="m">${esc(lab[r.region] || r.region)}</span></div><div class="m">Last checked ${ago(r.last_checked)} · last change ${ago(r.last_changed)} ${r.status !== 'ok' && r.note ? '· ' + esc(r.note) : ''}</div><div class="row"><a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener">Open page</a></div></div>`).join('') : '<div class="card m">None of the watched regulator pages currently mention your watchlist drugs or therapy areas. Use "Show all watched pages" to see every page checked.</div>'); if ($('rwall')) $('rwall').onclick = () => { window._rwAll = !window._rwAll; render(); };
}
async function loadDocx() { return await import('https://esm.sh/docx@9.5.0'); }
const evidenceCsv = (list) => { const c = (x) => '"' + String(x ?? '').replace(/"/g, '""') + '"'; const rows = [['Study', 'Year', 'Journal', 'Design (as classified)', 'Participants (from abstract)', 'Duration (from abstract)', 'Primary endpoint (from abstract)', 'Cited by (OpenAlex)', 'Journal quartile (SJR)', 'Link']]; list.forEach((r) => { const s = r.snap || {}; rows.push([r.title, String(r.pub_date || '').slice(0, 4), r.journal, GN[r.grp || 'other'], s.n || 'not stated', s.d || 'not stated', s.e || 'not stated', r.cited_by ?? 'n/a', r.q || 'n/a', r.url]); }); dlBlob(new Blob(['\ufeff' + rows.map((x) => x.map(c).join(',')).join('\n')], { type: 'text/csv' }), 'evidence-table.csv'); };
const dlBlob = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
async function loadPptx() { if (window.PptxGenJS) return; await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
async function buildPpt(d, list, all) {
  const chosen = await withAbstracts(all ? list : pick(list, list.filter((r) => sel.has(r.id))));
  await loadPptx(); const { buildPptx } = await import('./export.js?v=20261202142358'); const p = buildPptx(new window.PptxGenJS(), d, chosen); p.writeFile({ fileName: `${d.label}-evidence.pptx` });
}
async function exportSummary(d, list) {
  const chosen = await withAbstracts(pick(list, list.filter((r) => sel.has(r.id)))); const docx = await loadDocx(); const { buildDocx } = await import('./export.js?v=20261202142358');
  dlBlob(await docx.Packer.toBlob(buildDocx(docx, { ...d, total: list.length }, chosen)), `${d.label}-evidence-summary.docx`);
}
function chatView(m) {
  m.innerHTML = `<div class="top"><h2>Ask a question</h2></div><p class="m">Answers use only the studies, trials and guidelines stored in this app for drugs on your list (not the open web). Every sentence links to a stored study; sentences without a valid citation are dropped. Limit: 5 questions per person per day. Not medical advice.</p><div class="chat" id="ch"></div><div class="row"><input id="q" maxlength="500" placeholder="e.g. What do the stored studies say about diacerein and diarrhoea?"><button class="p" id="ask">Ask</button></div><p class="m" id="rem"></p>`;
  const ch = $('ch'); const add = (c) => { const d = document.createElement('div'); d.className = 'bub ' + c; ch.appendChild(d); ch.scrollTop = 1e9; return d; };
  const srcList = (w, srcs, cited) => { if (!srcs?.length) return; const o = document.createElement('div'); o.className = 'm'; o.style.marginTop = '8px'; o.innerHTML = '<b>Stored studies' + (cited ? ' cited' : ' closest to your question') + ':</b><br>' + srcs.filter((x) => !cited || cited.has(x.n)).map((x) => `[${x.n}] <a href="${esc(x.url || '#')}" target="_blank" rel="noopener">${esc(x.title || '')}</a> (${esc(x.journal || '')}, ${esc(x.date || '')})`).join('<br>'); w.appendChild(o); };
  let busy = false;
  const go = async () => { const q = $('q').value.trim(); if (!q || busy) return; busy = true; $('ask').disabled = true; $('q').value = ''; add('me').textContent = q; const w = add('bot'); w.textContent = 'Searching the stored studies…';
    try { const { data: { session } } = await sb.auth.getSession(); const r = await fetch(CFG.CHAT_URL.replace('/chat', '/ask'), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token, apikey: CFG.SUPABASE_ANON }, body: JSON.stringify({ question: q }) }); const j = await r.json();
      w.textContent = '';
      if (j.sentences?.length) { const cited = new Set(); j.sentences.forEach((s) => { const p = document.createElement('p'); p.appendChild(document.createTextNode(s.text + ' ')); s.cites.forEach((n) => { cited.add(n); const a = document.createElement('a'); const src = j.sources.find((x) => x.n === n); a.href = src?.url || '#'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `[${n}]`; p.appendChild(a); p.appendChild(document.createTextNode(' ')); }); w.appendChild(p); }); srcList(w, j.sources, cited); }
      else { const p = document.createElement('p'); p.textContent = j.message || j.error || 'No answer.'; w.appendChild(p); if (!j.limit && !j.error) srcList(w, j.sources, null); }
      if (j.remaining != null) $('rem').textContent = `Questions left today: ${j.remaining} of 5.`; } catch (e) { w.textContent = 'Could not reach the service: ' + e.message; }
    busy = false; $('ask').disabled = false; };
  $('ask').onclick = go; $('q').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
}
function b64(s) { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); }
async function enablePush() {
  const st = $('ps'); try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) { st.textContent = 'This browser does not support push. On iPhone, add the app to the Home Screen first (iOS 16.4 or later).'; return; }
    const perm = await Notification.requestPermission(); if (perm !== 'granted') { st.textContent = 'Notifications were not allowed.'; return; }
    const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CFG.VAPID_PUBLIC) });
    const { error } = await sb.from('push_subs').upsert({ endpoint: sub.endpoint, sub: sub.toJSON() }); st.textContent = error ? error.message : 'Push enabled on this device.';
  } catch (e) { st.textContent = 'Error: ' + e.message; } }
function settingsView(m) {
  m.innerHTML = `<div class="top"><h2>Notifications</h2></div><div class="card"><b>Mobile push notifications</b><p class="m">You get a notification when a new study, trial update, guideline, regulatory item or news story appears for a drug on your own list. Checks run once a day. On iPhone: open this page in Safari, Share, Add to Home Screen, open the app from the Home Screen, then press the button.</p><button class="p" id="pe">Enable push on this device</button><div class="m" id="ps"></div></div>
<div class="card"><b>Account</b><p class="m">${esc(me.email)} · ${esc(me.role)} · ${esc(me.status)}</p></div>`; $('pe').onclick = enablePush;
}
async function adminView(m) {
  const { data: us } = await sb.from('profiles').select('*').order('created_at', { ascending: false }); const { data: lg } = await sb.from('job_log').select('*').order('ran_at', { ascending: false }).limit(3);
  m.innerHTML = `<div class="top"><h2>Admin</h2></div>` + (us || []).map((u) => `<div class="card"><b>${esc(u.name || '')}</b> <span class="m">${esc(u.email)} · ${esc(u.role)} · <b>${esc(u.status)}</b> · ${esc((u.created_at || '').slice(0, 10))}</span><div class="row">${u.status !== 'approved' ? `<button class="p" data-st="approved" data-id="${u.id}">Approve</button>` : ''}${u.status === 'pending' ? `<button data-st="rejected" data-id="${u.id}">Reject</button>` : ''}${u.status === 'approved' && u.role !== 'admin' ? `<button data-st="suspended" data-id="${u.id}">Suspend</button>` : ''}</div></div>`).join('') +
    `<div class="card"><b>Last daily checks</b><pre class="m" style="white-space:pre-wrap">${esc((lg || []).map((l) => l.ran_at + '\n' + l.summary).join('\n---\n') || 'No run yet.')}</pre></div>`;
  m.querySelectorAll('[data-st]').forEach((b) => (b.onclick = async () => { const { error } = await sb.from('profiles').update({ status: b.dataset.st }).eq('id', b.dataset.id); if (error) alert(error.message); loadWl(); adminView(m); }));
}
sb.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') show('auth'); });
boot().catch(() => { try { show('auth'); } catch (e) { /* nothing else to show */ } });
setTimeout(() => { if (!String(document.body.innerText || '').trim()) { try { $('main').innerHTML = '<div class="card m">Loading...</div>'; show('main'); } catch (e) { /* ignore */ } } }, 4000);
