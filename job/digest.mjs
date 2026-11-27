import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
if (!process.env.VAPID_PRIVATE) { console.log('no VAPID key, skip'); process.exit(0); }
webpush.setVapidDetails('mailto:admin@example.com', process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
const { data: wl } = await sb.from('watchlist').select('user_id,drug_key,label');
const by = new Map(); for (const w of wl || []) (by.get(w.user_id) || by.set(w.user_id, []).get(w.user_id)).push(w);
let sent = 0;
for (const [u, ws] of by) {
  const parts = [];
  for (const w of ws) { const { data } = await sb.from('records').select('kind').eq('drug_key', w.drug_key).neq('rel', 'weak').gte('pub_date', since).limit(1000); const l = data || []; const c = (k) => l.filter((r) => r.kind === k).length; parts.push(`${w.label}: ${l.length} new (${c('study')} studies, ${c('guideline')} guidelines, ${c('trial')} trials, ${c('regulatory')} regulatory)`); }
  const { data: subs } = await sb.from('push_subs').select('endpoint,sub').eq('user_id', u);
  for (const s of subs || []) { try { await webpush.sendNotification(s.sub, JSON.stringify({ title: 'Weekly digest', body: parts.join(' | ').slice(0, 300), url: './' })); sent++; } catch (e) { if ([404, 410].includes(e.statusCode)) await sb.from('push_subs').delete().eq('endpoint', s.endpoint); } }
}
console.log('digest push sent', sent);
