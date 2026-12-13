-- Othman Evidence Radar schema
create table if not exists public.profiles(
  id uuid primary key references auth.users on delete cascade,
  email text, name text,
  role text not null default 'user' check (role in ('user','admin')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  created_at timestamptz default now());
create or replace function public.is_admin() returns boolean language sql security definer set search_path=public stable as
 $$ select exists(select 1 from profiles where id=auth.uid() and role='admin' and status='approved') $$;
create or replace function public.is_approved() returns boolean language sql security definer set search_path=public stable as
 $$ select exists(select 1 from profiles where id=auth.uid() and status='approved') $$;
create table if not exists public.admin_emails(email text primary key);
alter table public.admin_emails enable row level security;
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into profiles(id,email,name,role,status) values(new.id,new.email,coalesce(new.raw_user_meta_data->>'name',split_part(new.email,'@',1)),
   case when exists(select 1 from admin_emails a where lower(a.email)=lower(new.email)) then 'admin' else 'user' end,
   case when exists(select 1 from admin_emails a where lower(a.email)=lower(new.email)) then 'approved' else 'pending' end);
  return new; end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create table if not exists public.watchlist(
  user_id uuid references auth.users on delete cascade default auth.uid(),
  drug_key text not null, label text not null, query text not null, kind text not null default 'drug',
  created_at timestamptz default now(), primary key(user_id,drug_key));
create table if not exists public.records(
  id bigint generated always as identity primary key,
  uid text unique not null, drug_key text not null, kind text not null,
  title text, pub_date date, study_type text, journal text, is_oa boolean default false,
  pmid text, pmcid text, doi text, url text, pdf_url text, abstract text, status text,
  fts tsvector generated always as (to_tsvector('english', coalesce(title,'')||' '||coalesce(abstract,''))) stored,
  created_at timestamptz default now());
create index if not exists records_fts on public.records using gin(fts);
create index if not exists records_drug on public.records(drug_key, pub_date desc);
create table if not exists public.alerts(
  id bigint generated always as identity primary key,
  user_id uuid references auth.users on delete cascade, record_id bigint references public.records on delete cascade,
  created_at timestamptz default now(), read boolean default false, unique(user_id,record_id));
create table if not exists public.saved(
  user_id uuid references auth.users on delete cascade default auth.uid(), record_id bigint references public.records on delete cascade,
  note text, created_at timestamptz default now(), primary key(user_id,record_id));
create table if not exists public.push_subs(
  endpoint text primary key, user_id uuid references auth.users on delete cascade default auth.uid(), sub jsonb not null, created_at timestamptz default now());
create table if not exists public.job_log(id bigint generated always as identity primary key, ran_at timestamptz default now(), summary text);

alter table profiles enable row level security; alter table watchlist enable row level security; alter table records enable row level security;
alter table alerts enable row level security; alter table saved enable row level security; alter table push_subs enable row level security; alter table job_log enable row level security;
drop policy if exists p_sel on profiles; create policy p_sel on profiles for select using (id=auth.uid() or is_admin());
drop policy if exists p_upd on profiles; create policy p_upd on profiles for update using (is_admin()) with check (is_admin());
drop policy if exists w_all on watchlist; create policy w_all on watchlist for all using (user_id=auth.uid() and is_approved()) with check (user_id=auth.uid() and is_approved());
drop policy if exists r_sel on records; create policy r_sel on records for select using (is_approved() and exists(select 1 from watchlist w where w.user_id=auth.uid() and w.drug_key=records.drug_key));
drop policy if exists a_all on alerts; create policy a_all on alerts for all using (user_id=auth.uid() and is_approved()) with check (user_id=auth.uid());
drop policy if exists s_all on saved; create policy s_all on saved for all using (user_id=auth.uid() and is_approved()) with check (user_id=auth.uid());
drop policy if exists ps_all on push_subs; create policy ps_all on push_subs for all using (user_id=auth.uid() and is_approved()) with check (user_id=auth.uid());
drop policy if exists j_sel on job_log; create policy j_sel on job_log for select using (is_admin());
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

create table if not exists public.watched_pages(
  id text primary key, name text not null, url text not null, region text default 'global',
  last_hash text, last_text text, last_checked timestamptz, last_changed timestamptz,
  status text default 'new', note text);
alter table public.watched_pages enable row level security;
drop policy if exists wp_read on public.watched_pages;
create policy wp_read on public.watched_pages for select to authenticated using (true);
create table if not exists public.sfda_items(
  uid text primary key, list text not null, trade text, scientific text, strength text, form text, company text,
  item_date date, request_type text, details_url text, first_seen timestamptz default now());
alter table public.sfda_items enable row level security;
drop policy if exists sfda_read on public.sfda_items;
create policy sfda_read on public.sfda_items for select to authenticated using (public.is_approved());
grant select on public.sfda_items to authenticated;
grant select on public.watched_pages to authenticated;
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- SFDA withdrawals (separate database from the approvals lists) and the registered-drug index
alter table public.sfda_items add column if not exists reg_no text;
alter table public.sfda_items add column if not exists batch text;
alter table public.sfda_items add column if not exists reason text;
create table if not exists public.sfda_reg(
  reg_no text primary key, trade text, scientific text, strength text, form text, first_seen timestamptz default now());
alter table public.sfda_reg enable row level security;
drop policy if exists sfda_reg_read on public.sfda_reg;
create policy sfda_reg_read on public.sfda_reg for select to authenticated using (public.is_approved());
grant select on public.sfda_reg to authenticated;
