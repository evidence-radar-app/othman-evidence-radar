import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const hasPush = !!process.env.VAPID_PRIVATE;
if (hasPush) webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
const log = [];
const j = async (u) => { const r = await fetch(u, { headers: { 'user-agent': 'OthmanEvidenceRadar/1.0' } }); if (!r.ok) throw new Error(r.status + ' ' + u); return r; };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const shortErr = (m) => String(m && m.message ? m.message : m).replace(/https?:\/\/\S+/g, '<url>').slice(0, 140);
const RETRY_MS = [2000, 6000, 15000];
async function retryJson(u) {
  let last;
  for (let attempt = 0; attempt <= RETRY_MS.length; attempt++) {
    try { return await (await j(u)).json(); } catch (e) {
      last = e;
      const s = String(e && e.message ? e.message : e);
      const retriable = /^(429|5\d\d)\b/.test(s) || /timeout|timed out|fetch failed|ECONN|ETIMEDOUT|socket/i.test(s);
      if (!retriable || attempt === RETRY_MS.length) break;
      log.push('epmc retry ' + (attempt + 1) + ' in ' + RETRY_MS[attempt] / 1000 + 's (' + s.split(' ')[0] + ')');
      await sleep(RETRY_MS[attempt]);
    }
  }
  throw last;
}
const clean = (s) => (s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/<[^>]+>/g, '').trim();

const ta = (w) => '(' + w.query.split(/\s+OR\s+/i).map((t) => `TITLE_ABS:${t.trim()}`).join(' OR ') + ')';
const mapEpmc = (r) => {
    const types = r.pubTypeList?.pubType || [];
    const isG = types.some((t) => /guideline/i.test(t));
    const st = isG ? 'Guideline' : types.find((t) => /randomi|meta-analysis|systematic|review|clinical trial|case report/i.test(t)) || types[0] || 'Article';
    return { uid: `epmc:${r.source}:${r.id}`, kind: isG ? 'guideline' : 'study', title: clean(r.title), pub_date: r.firstPublicationDate || null, study_type: st, journal: r.journalTitle || r.journalInfo?.journal?.title || null,
      is_oa: r.isOpenAccess === 'Y', authors: (r.authorList?.author || []).slice(0, 40).map((a) => ({ n: a.fullName || [a.firstName, a.lastName].filter(Boolean).join(' '), a: a.authorAffiliationDetailsList?.authorAffiliation?.[0]?.affiliation || '', o: a.authorId?.type === 'ORCID' ? a.authorId.value : '' })), pmid: r.pmid || null, pmcid: r.pmcid || null, doi: r.doi || null,
      url: r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : r.doi ? `https://doi.org/${r.doi}` : `https://europepmc.org/article/${r.source}/${r.id}`,
      pdf_url: r.isOpenAccess === 'Y' && r.pmcid ? `https://europepmc.org/articles/${r.pmcid}?pdf=render` : null, abstract: clean(r.abstractText) };
};
const MAXN = 5000;
async function pagedEpmc(q, max) {
  let cursor = '*', out = [];
  while (out.length < max) {
    const u = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q + ' NOT SRC:PAT')}&format=json&pageSize=1000&resultType=core&cursorMark=${encodeURIComponent(cursor)}&sort=P_PDATE_D%20desc`;
    const d = await retryJson(u); const rs = d.resultList?.result || []; out = out.concat(rs.map(mapEpmc));
    if (!rs.length || !d.nextCursorMark || d.nextCursorMark === cursor) break; cursor = d.nextCursorMark;
  }
  return out;
}
async function epmc(w) { return pagedEpmc(`${ta(w)}${w.since ? ` AND (FIRST_PDATE:[${w.since} TO 3000-01-01])` : ''}`, MAXN); }
const termsOf = (w) => w.query.split(/\s+OR\s+/i).map((x) => x.replace(/["()]/g, '').trim()).filter((x) => x.length > 2);
const GL_TITLE = ['guideline', 'guidelines', 'recommendations', 'recommendation', 'consensus', 'position statement', 'guidance', 'clinical practice', 'standards of care', 'expert opinion', 'algorithm'].map((x) => `TITLE:"${x}"`).join(' OR ');
const GL_NOT = /statistical|reporting of|methodolog|quality assessment|appraisal|critique|adherence to|uptake|consistent treatments|awareness/i;
async function guidelinesEpmc(w) {
  const terms = termsOf(w); const tq = '(' + terms.map((t) => `"${t}"`).join(' OR ') + ')';
  const q = `${tq} AND (${GL_TITLE} OR PUB_TYPE:"practice guideline" OR PUB_TYPE:"guideline" OR PUB_TYPE:"consensus development conference")${w.since ? ` AND (FIRST_PDATE:[${w.since} TO 3000-01-01])` : ''}`;
  const cand = (await pagedEpmc(q, 300)).filter((r) => !GL_NOT.test(r.title));
  const out = []; const low = terms.map((t) => t.toLowerCase());
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const check = (r) => {
    const t = `${r.title} ${r.abstract || ''}`.toLowerCase(); const hit = low.find((x) => t.includes(x));
    const where = hit ? 'title/abstract' : 'full text (Europe PMC full-text index)'; const term = hit || terms[0];
    let sn = ''; if (hit) { const i = t.indexOf(hit); sn = ` Context: …${`${r.title} ${r.abstract || ''}`.slice(Math.max(0, i - 160), i + 240).replace(/\s+/g, ' ').trim()}…`; }
    out.push({ ...r, kind: 'guideline', study_type: r.study_type === 'Guideline' ? 'Guideline (Europe PMC publication type)' : 'Guideline-related publication', abstract: `[Verified: "${term}" matched in the ${where}.${sn}]\n` + (r.abstract || '') });
  };
  cand.forEach(check);
  if (cand.length > 60) { const keep = out.filter((r) => /matched in the title\/abstract/.test(r.abstract.slice(0, 80))); out.length = 0; out.push(...keep); }
  return out;
}
async function trials(w) {
  let tok = '', out = [];
  do {
    const u = `https://clinicaltrials.gov/api/v2/studies?query.term=${encodeURIComponent(w.query)}&sort=LastUpdatePostDate:desc&pageSize=${w.since ? 100 : 20}${tok ? '&pageToken=' + tok : ''}`;
    const d = await (await j(u)).json();
    out = out.concat((d.studies || []).map((s) => { const p = s.protocolSection || {}; const id = p.identificationModule?.nctId; const upd = p.statusModule?.lastUpdatePostDateStruct?.date;
      return { uid: `ctgov:${id}:${upd}`, kind: 'trial', title: `${p.identificationModule?.briefTitle} (${id})`, pub_date: upd || null, study_type: 'Clinical trial', journal: 'ClinicalTrials.gov', is_oa: false, url: `https://clinicaltrials.gov/study/${id}`,
        status: p.statusModule?.overallStatus, abstract: clean(p.descriptionModule?.briefSummary), authors: (p.contactsLocationsModule?.overallOfficials || []).map((o) => ({ n: o.name, a: o.affiliation || '', role: o.role, nct: id })) }; }));
    tok = d.nextPageToken || '';
  } while (tok && out.length < 1500 && !w.incremental);
  return out;
}
const SFDA_ING = { silodosin: ['tadalafil', 'finasteride', 'dutasteride', 'tamsulosin', 'alfuzosin', 'doxazosin', 'terazosin'], diacerein: ['glucosamine', 'chondroitin'], tiotropium: ['glycopyrron', 'umeclidin', 'aclidinium', 'olodaterol', 'indacaterol', 'vilanterol', 'formoterol', 'salmeterol'] }; // active ingredients of each watch-list therapy area; matched on the scientific name of approved SFDA rows only
async function sfdaMatch(w) {
  const terms = w.query.split(/\s+OR\s+/i).map((x) => x.replace(/["()]/g, '').trim()).filter((x) => x.length > 3);
  if (!terms.length) return [];
  const out = [];
  for (const t of terms.concat((SFDA_ING[w.key] || []).filter((x) => !terms.some((y) => y.toLowerCase() === x))).slice(0, 16)) {
    const e = t.replace(/[%,]/g, ' ');
    const isIng = (SFDA_ING[w.key] || []).includes(t); const qb = sb.from('sfda_items').select('*');
    const { data } = await (isIng ? qb.eq('list', 'approved').ilike('scientific', `%${e}%`) : qb.or(`scientific.ilike.%${e}%,trade.ilike.%${e}%`).neq('list', 'news')).limit(40);
    for (const r of data || []) out.push({ uid: `sfda:${r.uid}`, kind: 'regulatory', title: `SFDA ${r.list === 'under_registration' ? 'under registration' : 'approval'}: ${r.trade || ''} (${r.scientific || ''}) ${r.strength || ''} ${r.form || ''}`.replace(/\s+/g, ' ').trim(), pub_date: r.item_date || String(r.first_seen).slice(0, 10), study_type: r.list === 'under_registration' ? 'SFDA under registration' : 'SFDA approval', journal: 'SFDA', is_oa: false, url: r.details_url || 'https://sfda.gov.sa/en/new-sfda-drug-approvals', status: r.list, abstract: `${r.request_type || ''} ${r.company ? '| Company: ' + r.company : ''}`.trim() });
  }
  const seenU = new Set(); return out.filter((x) => !seenU.has(x.uid) && seenU.add(x.uid));
}
// SFDA withdrawals (safety): the withdrawal database is separate from the approvals lists, so this
// reads the stored notices and keeps only those that belong to this watchlist drug or its therapy area.
async function sfdaWithdrawal(w) {
  const terms = w.query.split(/\s+OR\s+/i).map((x) => x.replace(/["()]/g, '').trim()).filter((x) => x.length > 3).map((x) => x.toLowerCase());
  const want = [...new Set(terms.concat((SFDA_ING[w.key] || []).map((x) => x.toLowerCase())))];
  if (!want.length) return [];
  const regs = new Set();
  for (const t of want.slice(0, 12)) {
    const e = t.replace(/[%,]/g, ' ');
    try {
      const { data } = await sb.from('sfda_reg').select('reg_no').or(`scientific.ilike.%${e}%,trade.ilike.%${e}%`).limit(200);
      for (const r of data || []) regs.add(String(r.reg_no));
    } catch (err) { /* the index builds over the first days; name matching still applies */ }
  }
  let items = [];
  try { const { data } = await sb.from('sfda_items').select('*').eq('list', 'withdrawal').limit(500); items = data || []; } catch (err) { return []; }
  const hit = (r) => { const hay = `${r.trade || ''} ${r.scientific || ''}`.toLowerCase(); return want.some((t) => hay.includes(t)) || (r.reg_no && regs.has(String(r.reg_no))); };
  return items.filter(hit).map((r) => {
    const lvl = (r.request_type || '').split('\u00b7').pop().trim();
    const reg = r.reg_no ? ' - registration ' + r.reg_no : '';
    return { uid: `sfdawd:${String(r.uid).split(':').pop()}`, kind: 'regulatory', title: `Safety: SFDA withdrawal${lvl ? ' (' + lvl + ')' : ''}: ${r.trade || ''} (${r.scientific || ''})${reg}`.replace(/\s+/g, ' ').trim(), pub_date: r.item_date || String(r.first_seen).slice(0, 10), study_type: 'Safety: SFDA withdrawal', journal: 'SFDA', is_oa: false, url: r.details_url || 'https://www.sfda.gov.sa/ar/drugs_circulars_withdrawal', status: r.request_type, abstract: [r.request_type ? 'Action: ' + r.request_type : '', r.reg_no ? 'Registration number: ' + r.reg_no : '', r.batch ? 'Affected batches: ' + r.batch : '', r.company ? 'Manufacturer: ' + r.company : '', r.reason ? 'Reason: ' + r.reason : ''].filter(Boolean).join('. ') };
  });
}

const dmy = (d) => { const m = (d || '').match(/(\d\d)\/(\d\d)\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const wordIn = (hay, terms) => terms.some((t) => new RegExp('(^|[^a-z0-9])' + t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test((hay || '').toLowerCase()));
async function emaData(w) {
  const terms = termsOf(w); const out = [];
  const ref = await (await j('https://www.ema.europa.eu/en/documents/report/referrals-output-json-report_en.json')).json();
  for (const r of ref.data || []) if (wordIn(`${r.referral_name} ${r.international_non_proprietary_name_inn_common_name} ${r.associated_names_centrally_authorised_medicines} ${r.associated_names_non_centrally_authorised_medicines}`, terms))
    out.push({ uid: `emaref:${r.reference_number}`, kind: 'regulatory', title: `EMA referral: ${r.referral_name} (${r.referral_type}, ${r.current_status})`, pub_date: dmy(r.last_updated_date) || dmy(r.first_published_date), study_type: 'EMA referral', journal: 'EMA', is_oa: false, url: r.referral_url, status: r.current_status,
      abstract: `Reference ${r.reference_number}. Started ${r.procedure_start_date || 'n/a'}. Recommendation: ${r.prac_recommendation || 'n/a'} (${r.prac_recommendation_date || ''}). EC decision: ${r.european_commission_decision_date || 'n/a'}. Products: ${r.associated_names_non_centrally_authorised_medicines || r.associated_names_centrally_authorised_medicines || 'n/a'}.` });
  const med = await (await j('https://www.ema.europa.eu/en/documents/report/medicines-output-medicines_json-report_en.json')).json();
  for (const r of med.data || []) if (r.category === 'Human' && wordIn(`${r.active_substance} ${r.international_non_proprietary_name_common_name} ${r.name_of_medicine}`, terms))
    out.push({ uid: `emamed:${r.ema_product_number}`, kind: 'regulatory', title: `EMA medicine: ${r.name_of_medicine} (${r.medicine_status})`, pub_date: dmy(r.last_updated_date) || dmy(r.marketing_authorisation_date), study_type: 'EMA medicine', journal: 'EMA', is_oa: false, url: r.medicine_url, status: r.medicine_status,
      abstract: `Active substance: ${r.active_substance}. MA holder: ${r.marketing_authorisation_developer_applicant_holder || 'n/a'}. Authorised: ${r.marketing_authorisation_date || 'n/a'}. Indication: ${(r.therapeutic_indication || '').slice(0, 500)}` });
  return out;
}
async function openfda(w) {
  const out = [];
  for (const t of termsOf(w).slice(0, 4)) {
    try {
      const r = await fetch(`https://api.fda.gov/drug/drugsfda.json?search=openfda.generic_name:%22${encodeURIComponent(t)}%22&limit=20`); if (!r.ok) continue; const d = await r.json();
      for (const x of d.results || []) { const sub = (x.submissions || []).filter((s) => s.submission_status_date).sort((a, b) => b.submission_status_date.localeCompare(a.submission_status_date))[0];
        out.push({ uid: `fda:${x.application_number}`, kind: 'regulatory', title: `FDA ${x.application_number}: ${(x.products?.[0]?.brand_name) || t} (${x.sponsor_name})`, pub_date: sub ? sub.submission_status_date.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') : null, study_type: 'FDA application', journal: 'FDA (Drugs@FDA)', is_oa: false, url: `https://www.accessdata.fda.gov/scripts/cder/daf/index.cfm?event=overview.process&ApplNo=${x.application_number.replace(/\D/g, '')}`, status: sub?.submission_status, abstract: `Sponsor: ${x.sponsor_name}. Latest submission: ${sub ? sub.submission_type + ' ' + sub.submission_status : 'n/a'}.` }); }
    } catch (e) { /* none */ }
  }
  return out;
}
async function fdaSafety(w) {
  const out = [];
  for (const t of termsOf(w).slice(0, 4)) {
    try {
      const r = await fetch(`https://api.fda.gov/drug/enforcement.json?search=openfda.generic_name:%22${encodeURIComponent(t)}%22&limit=50`); if (!r.ok) continue; const d = await r.json();
      for (const x of d.results || []) { const dt = x.report_date ? x.report_date.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') : null;
        out.push({ uid: `fdaenf:${x.recall_number}`, kind: 'regulatory', title: `Safety: FDA recall (${x.classification || 'n/a'}) ${(x.product_description || t).slice(0, 110)}`, pub_date: dt, study_type: 'Safety: FDA recall', journal: 'FDA (Enforcement)', is_oa: false, url: `https://open.fda.gov/apis/drug/enforcement/`, status: x.status, abstract: `Reason: ${x.reason_for_recall || 'n/a'}. Firm: ${x.recalling_firm || 'n/a'}. Status: ${x.status}. Class: ${x.classification}. Distribution: ${(x.distribution_pattern || '').slice(0, 150)}.` }); }
    } catch (e) { /* none */ }
  }
  return out;
}
async function ema(w) {
  const t = await (await j('https://www.ema.europa.eu/en/news.xml')).text();
  const terms = w.query.toLowerCase().split(/\s+or\s+|\s+/).map((x) => x.replace(/["()]/g, '')).filter((x) => x.length > 4 && x !== 'and');
  const out = [];
  for (const m of t.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1]; const title = clean((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1]); const link = clean((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1]); const desc = clean((it.match(/<description>([\s\S]*?)<\/description>/) || [])[1]);
    const dt = (it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1];
    if (terms.some((x) => (title + ' ' + desc).toLowerCase().includes(x))) out.push({ uid: `ema:${link}`, kind: 'regulatory', title, pub_date: dt ? new Date(dt).toISOString().slice(0, 10) : null, study_type: 'EMA news', journal: 'EMA', is_oa: false, url: link, abstract: desc });
  }
  return out;
}

const AREA = { silodosin: ['benign prostatic hyperplasia', 'benign prostatic enlargement', 'BPH', 'lower urinary tract symptoms', 'LUTS', 'alpha-blocker'], diacerein: ['osteoarthritis'], tiotropium: ['COPD', 'chronic obstructive pulmonary disease', 'long-acting muscarinic antagonist'] };
const areaOf = (w) => AREA[w.key] || [];
async function areaGuidelines(w) { const a = areaOf(w); if (!a.length) return []; const r = await guidelinesEpmc({ ...w, since: null, query: a.map((x) => `"${x}"`).join(' OR ') }); const AT = a.map((z) => z.toLowerCase()); return r.filter((x) => x.kind === 'guideline' && AT.some((z) => x.title.toLowerCase().includes(z)) && /guideline|recommendation|consensus|position statement|guidance|standards? of care/i.test(x.title) && !/^reply|letter to the editor|\bcohort\b|disparities|sex differences|survey|a review of/i.test(x.title)).map((x) => ({ ...x, abstract: x.abstract.replace(/^\[Verified:/, '[Area-verified:') })).slice(0, 150); }
const FEEDS = [['MHRA drug and device alerts', 'https://www.gov.uk/drug-device-alerts.atom'], ['MHRA news', 'https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=medicines-and-healthcare-products-regulatory-agency'], ['MedPage Today', 'https://www.medpagetoday.com/rss/headlines.xml'], ['Pharmaceutical Technology', 'https://www.pharmaceutical-technology.com/feed/'], ['BioPharma Dive', 'https://www.biopharmadive.com/feeds/news/'], ['News-Medical', 'https://www.news-medical.net/syndication.axd?format=rss']];
const feedCache = new Map();
const parseFeed = (xml, src) => { const out = []; for (const m of xml.matchAll(/<(item|entry)[ >]([\s\S]*?)<\/\1>/g)) { const it = m[2]; const g = (t) => (it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || '';
  const strip = (x) => clean(x.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;[^&]*?&gt;/g, ' ')).replace(/&amp;nbsp;|&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const link = (it.match(/<link[^>]*href="([^"]+)"/) || [])[1] || strip(g('link')); const dt = g('pubDate') || g('updated') || g('published'); let d = null; try { d = dt ? new Date(dt.trim()).toISOString().slice(0, 10) : null; } catch (e) { /* none */ }
  const srcTag = strip(g('source')); out.push({ title: strip(g('title')), link, desc: strip(g('description') || g('summary') || g('content')).slice(0, 600), date: d, src: srcTag || src }); } return out; };
async function getFeed(name, url) { if (!feedCache.has(url)) feedCache.set(url, (async () => { try { const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 OthmanEvidenceRadar/1.0' } }); if (!r.ok) throw new Error(r.status); return parseFeed(await r.text(), name); } catch (e) { log.push(`news feed ${name}: ERROR ${e.message}`); return []; } })()); return feedCache.get(url); }
const NEWS_BLOCK = /Spokesman|UCHealth|Breast Cancer\.org|Mayo Clinic|OSF HealthCare|Odessa American|Bệnh viện|Indian Practitioner|TimesLIVE|UKNow|SupplySide|WESA|Penn Medicine|screening package|introduces|offers treatment option|launches clinic|Behind the Blue|Laughter therapy|fucoidan|PricePro|\bsavings\b|coupon|discount|pharmacy offers|press release distribution|markets\.business|prnewswire|globenewswire|TradingView|Kalkine|MarketScreener|Investing\.com|Seeking Alpha|Simply Wall|Yahoo Finance|stock price|share price|price target|earnings|\bNASDAQ\b|\bASX\b|\bSEK\b|Bioengineer|SciTechDaily|Nature\b|Springer|ScienceDirect|MDPI|Frontiers|Wiley|Cureus|PubMed|PMC\b|ResearchGate|medRxiv|bioRxiv|Elsevier|BMC\b|Oxford Academic|Taylor & Francis|SAGE|arXiv|BPH Energy/i;
const RESEARCHY = /market size|forecast, 20|machine learning|deep learning|vision transformer|neural network|algorithm|in vitro|\bmice\b|\brats?\b|nanoparticle|spectroscop|bioinformatic|transcriptom|single-cell|\bmodel predicts|\bAI model/i;
const SIGNAL = /approv|\bFDA\b|\bEMA\b|MHRA|\bNICE\b|CHMP|launch|phase [123I]|trial|guideline|recall|safety|warning|\blabel|submission|pipeline|\bdrug|inhaler|therapy|treatment|market authori/i;
async function news(w) {
  const terms0 = termsOf(w); const terms = terms0.concat(areaOf(w)); const cutoff = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10); let items = [];
  for (const [n, u] of FEEDS) items = items.concat(await getFeed(n, u));
  for (const t of terms.slice(0, 10)) items = items.concat(await getFeed('Google News', `https://news.google.com/rss/search?q=${encodeURIComponent('"' + t + '"')}&hl=en-US&gl=US&ceid=US:en`));
  const out = [], seen = new Set();
  for (const x of items) { if (!x.title || !x.link || (x.date && x.date < cutoff)) continue;
    if (!wordIn(x.title + ' ' + x.desc, terms)) continue;
    const hay = x.title + ' ' + x.src; if (NEWS_BLOCK.test(hay) || RESEARCHY.test(x.title)) continue;
    if (!wordIn(x.title + ' ' + x.desc, terms0) && !SIGNAL.test(x.title + ' ' + x.desc)) continue;
    const nk = x.title.toLowerCase().replace(/ - [^-]{2,40}$/, '').replace(/[^a-z0-9]+/g, ' ').trim(); if (seen.has(nk)) continue; seen.add(nk);
    out.push({ uid: 'news:' + nk.slice(0, 120), kind: 'news', title: x.title, pub_date: x.date, study_type: 'News', journal: x.src, is_oa: false, url: x.link, abstract: x.desc }); }
  return out;
}

let wlq = sb.from('watchlist').select('user_id,drug_key,label,query'); if (process.env.ONLY_KEY) wlq = wlq.eq('drug_key', process.env.ONLY_KEY);
const { data: wl, error } = await wlq;
if (error) throw error;
const ONLY = process.env.ONLY_KEY || '';
const drugs = new Map(); for (const r of wl) { if (!drugs.has(r.drug_key)) drugs.set(r.drug_key, { key: r.drug_key, label: r.label, query: r.query, users: [] }); drugs.get(r.drug_key).users.push(r.user_id); }
const perUser = new Map();
for (const d of drugs.values()) {
  const { data: jb } = await sb.from('fetch_jobs').select('status').eq('drug_key', d.key).maybeSingle();
  const first = jb?.status !== 'done';
  const setJob = (status, message, count) => sb.from('fetch_jobs').upsert({ drug_key: d.key, status, message, count: count ?? 0, checked: d.checked || null, updated_at: new Date().toISOString() });
  await setJob('running', first ? 'Fetching the full backlog: studies, trials, guidelines, EMA, SFDA…' : 'Checking for new items…');
  d.since = first ? null : new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10); d.incremental = !first;
  let recs = [];
  for (const [name, fn] of [['guideline', guidelinesEpmc], ['area-guidelines', areaGuidelines], ['epmc', epmc], ['trials', trials], ['ema-news', ema], ['ema-data', emaData], ['fda', openfda], ['fda-safety', fdaSafety], ['sfda', sfdaMatch], ['sfda-withdrawal', sfdaWithdrawal], ['news', news]]) {
    try { const r = await fn(d); recs = recs.concat(r); log.push(`${d.key}/${name}: ${r.length}`); } catch (e) { log.push(`${d.key}/${name}: ERROR ${shortErr(e)}`); }
  }
  d.checked = log.filter((l) => l.startsWith(d.key + '/')).map((l) => l.slice(d.key.length + 1)).join('; ');
  const seen = new Set(); recs = recs.filter((r) => !seen.has(r.uid) && seen.add(r.uid)).map((r) => ({ ...r, drug_key: d.key }));
  if (!recs.length) { await setJob('done', 'Finished. Nothing found for this term.', 0); continue; }
  const DK = d.key; const have = new Set(); for (let i = 0; i < recs.length; i += 100) { const { data: ex } = await sb.from('records').select('uid').eq('drug_key', DK).in('uid', recs.slice(i, i + 100).map((r) => r.uid)); (ex || []).forEach((x) => have.add(x.uid)); }
  for (const g of recs.filter((r) => r.kind === 'guideline' && have.has(r.uid) && !/^\[Area-verified/.test(r.abstract || ''))) await sb.from('records').update({ kind: 'guideline', study_type: g.study_type, abstract: g.abstract }).eq('uid', g.uid).eq('drug_key', DK);
  const fresh = first ? recs : recs.filter((r) => !have.has(r.uid));
  if (!fresh.length) { await setJob('done', 'Up to date.', recs.length); continue; }
  let ins = [], e2 = null;
  const BATCH = 60;
  for (let i = 0; i < fresh.length; i += BATCH) {
    const chunk = fresh.slice(i, i + BATCH); let r = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      r = await sb.from('records').upsert(chunk, { onConflict: 'drug_key,uid', ignoreDuplicates: !first }).select('id,kind,title,drug_key,rel,uid,pub_date');
      if (!r.error) break;
      log.push(`insert retry ${attempt + 1}: ${r.error.message}`);
      await new Promise((ok) => setTimeout(ok, 1500 * (attempt + 1)));
    }
    if (r.error) { e2 = r.error; break; }
    ins = ins.concat(r.data);
    await setJob('running', `Stored ${ins.length} of ${fresh.length}…`, ins.length);
    await new Promise((ok) => setTimeout(ok, 120));
  }
  if (e2) { log.push('insert error ' + e2.message); await setJob('error', `Stored ${ins.length} of ${fresh.length}, then the database was too busy. Press Refresh to try again; the next daily check also retries.`, ins.length); continue; }
  ins = ins.filter((r) => r.rel !== 'weak');
  const oldSfda = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10); // old SFDA approvals stored by a backfill are kept but do not raise alerts
  const alertIns = ins.filter((r) => !(/^(sfda:|sfdawd:)/.test(String(r.uid || '')) && r.pub_date && String(r.pub_date).slice(0, 10) < oldSfda));
  log.push(`${d.key}: ${ins.length} new (first run: ${first})`);
  if (first || process.env.NO_ALERTS) { await setJob('done', `Done. ${ins.length} items stored (full backlog). Alerts start from now.`, ins.length); continue; } // backfill, no alerts
  await setJob('done', `Done. ${ins.length} new items.`, ins.length);
  for (const u of d.users) { const rows = alertIns.map((r) => ({ user_id: u, record_id: r.id })); await sb.from('alerts').upsert(rows, { onConflict: 'user_id,record_id', ignoreDuplicates: true });
    const p = perUser.get(u) || {}; for (const r of alertIns) { (p[d.label] ||= []).push(r); } perUser.set(u, p); }
}
let sent = 0, failed = 0;
if (hasPush) for (const [u, p] of perUser) {
  const { data: subs } = await sb.from('push_subs').select('endpoint,sub').eq('user_id', u);
  const parts = Object.entries(p).map(([lab, rs]) => { const g = rs.filter((r) => r.kind === 'guideline').length, s = rs.filter((r) => r.kind === 'study').length, t = rs.filter((r) => r.kind === 'trial').length, g2 = rs.filter((r) => r.kind === 'regulatory').length, nw = rs.filter((r) => r.kind === 'news').length;
    return `${lab}: ` + [g && `${g} guideline${g > 1 ? 's' : ''}`, s && `${s} new stud${s > 1 ? 'ies' : 'y'}`, t && `${t} trial update${t > 1 ? 's' : ''}`, g2 && `${g2} regulatory`, nw && `${nw} news`].filter(Boolean).join(', '); });
  const hasG = Object.values(p).flat().some((r) => r.kind === 'guideline');
  const payload = JSON.stringify({ title: hasG ? 'Guideline update' : 'New evidence', body: parts.join(' | '), url: './' });
  for (const s of subs || []) { try { await webpush.sendNotification(s.sub, payload); sent++; } catch (e) { failed++; if ([404, 410].includes(e.statusCode)) await sb.from('push_subs').delete().eq('endpoint', s.endpoint); } }
}
log.push(`push sent ${sent}, failed ${failed}`);
await sb.from('job_log').insert({ summary: log.join('\n').slice(0, 4000) });
console.log(log.join('\n'));
