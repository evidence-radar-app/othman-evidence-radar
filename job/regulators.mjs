// Daily copy of EMA public medicine and referral lists, cut down to the fields Compare shows.
// The EMA files cannot be read from a browser (no CORS), so the app reads this same-site copy.
import fs from 'fs';
const UA = 'Mozilla/5.0 (compatible; OthmanEvidenceRadar/1.0; once a day)';
const get = async (u) => { const r = await fetch(u, { headers: { 'user-agent': UA } }); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
const iso = (s) => { const m = String(s || '').match(/^(\d\d)\/(\d\d)\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const base = 'https://www.ema.europa.eu/en/documents/report/';
const [med, ref] = await Promise.all([get(base + 'medicines-output-medicines_json-report_en.json'), get(base + 'referrals-output-json-report_en.json')]);
const medicines = (med.data || []).filter((r) => r.category === 'Human').map((r) => ({
  n: r.name_of_medicine, s: r.medicine_status, sub: r.active_substance || '', inn: r.international_non_proprietary_name_common_name || '', atc: r.atc_human_code || r.atc_code_human || '',
  d: iso(r.marketing_authorisation_date), u: r.medicine_url || '', g: r.generic === 'Yes' ? 1 : 0, o: r.orphan_medicine === 'Yes' ? 1 : 0, b: r.biosimilar === 'Yes' ? 1 : 0 }));
const referrals = (ref.data || []).filter((r) => r.category === 'Human').map((r) => ({
  n: r.referral_name, inn: r.international_non_proprietary_name_inn_common_name || '', st: r.current_status || '', t: r.referral_type || '', rec: r.prac_recommendation || '',
  start: iso(r.procedure_start_date), ec: iso(r.european_commission_decision_date), u: r.referral_url || '', c: r.associated_names_centrally_authorised_medicines || '', nc: r.associated_names_non_centrally_authorised_medicines || '', safety: r.safety_referral === 'Yes' ? 1 : 0 }));
if (medicines.length < 500 || referrals.length < 50) throw new Error('EMA lists look too small, keeping the old copy');
fs.mkdirSync('../docs/data', { recursive: true });
fs.writeFileSync('../docs/data/ema.json', JSON.stringify({ updated: new Date().toISOString().slice(0, 10), medicines, referrals }));
console.log('ema', medicines.length, 'medicines', referrals.length, 'referrals');
